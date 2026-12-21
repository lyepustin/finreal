-- Bank filter migration, step 1 of 2.
-- Safe to run on production: this does not drop or replace the live functions.
-- The currently deployed app keeps using the original RPC names.
--
-- After this file succeeds, run the checks at the bottom.
-- Only run add_bank_filter_2_cutover.sql if those checks look correct.
--
-- The _v2 functions are revoked from PUBLIC/anon/authenticated so PostgREST
-- does not expose them. Test them from the SQL editor.

CREATE OR REPLACE FUNCTION get_filtered_transactions_count_v2(
    date_from DATE DEFAULT NULL,
    date_to DATE DEFAULT NULL,
    type_filter TEXT DEFAULT 'all',
    category_ids INTEGER[] DEFAULT NULL,
    is_negative BOOLEAN DEFAULT FALSE,
    search_term TEXT DEFAULT NULL,
    bank_ids INTEGER[] DEFAULT NULL
)
RETURNS BIGINT AS $$
DECLARE
    count_result BIGINT;
BEGIN
    SELECT COUNT(DISTINCT t.id)
    INTO count_result
    FROM transactions t
    INNER JOIN transaction_categories tc ON tc.transaction_id = t.id
    INNER JOIN accounts a ON a.id = t.account_id
    WHERE
        (date_from IS NULL OR t.operation_date >= date_from) AND
        (date_to IS NULL OR t.operation_date <= date_to) AND
        (category_ids IS NULL OR
            CASE
                WHEN is_negative THEN NOT (tc.category_id = ANY(category_ids))
                ELSE tc.category_id = ANY(category_ids)
            END
        ) AND
        (
            type_filter = 'all' OR
            (type_filter = 'income' AND tc.amount > 0) OR
            (type_filter = 'expense' AND tc.amount < 0)
        ) AND
        (
            search_term IS NULL OR
            LOWER(t.description) ILIKE LOWER('%' || search_term || '%') OR
            LOWER(COALESCE(t.user_description, '')) ILIKE LOWER('%' || search_term || '%')
        ) AND
        (bank_ids IS NULL OR a.bank_id = ANY(bank_ids));

    RETURN count_result;
END;
$$ LANGUAGE plpgsql;


CREATE OR REPLACE FUNCTION get_filtered_transactions_data_v2(
    date_from DATE DEFAULT NULL,
    date_to DATE DEFAULT NULL,
    type_filter TEXT DEFAULT 'all',
    category_ids INTEGER[] DEFAULT NULL,
    is_negative BOOLEAN DEFAULT FALSE,
    sort_column TEXT DEFAULT 'date',
    sort_direction TEXT DEFAULT 'desc',
    page_number INTEGER DEFAULT 1,
    page_size INTEGER DEFAULT 30,
    search_term TEXT DEFAULT NULL,
    bank_ids INTEGER[] DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    offset_val INTEGER;
    result_data JSONB;
BEGIN
    offset_val := (page_number - 1) * page_size;

    WITH transaction_amounts AS (
        SELECT
            t.id,
            t.operation_date,
            COALESCE(t.user_description, t.description) as display_description,
            SUM(tc.amount) as total_amount
        FROM transactions t
        INNER JOIN transaction_categories tc ON tc.transaction_id = t.id
        INNER JOIN accounts a ON a.id = t.account_id
        WHERE
            (date_from IS NULL OR t.operation_date >= date_from) AND
            (date_to IS NULL OR t.operation_date <= date_to) AND
            (category_ids IS NULL OR
                CASE
                    WHEN is_negative THEN NOT (tc.category_id = ANY(category_ids))
                    ELSE tc.category_id = ANY(category_ids)
                END
            ) AND
            (
                type_filter = 'all' OR
                (type_filter = 'income' AND tc.amount > 0) OR
                (type_filter = 'expense' AND tc.amount < 0)
            ) AND
            (
                search_term IS NULL OR
                LOWER(t.description) ILIKE LOWER('%' || search_term || '%') OR
                LOWER(COALESCE(t.user_description, '')) ILIKE LOWER('%' || search_term || '%')
            ) AND
            (bank_ids IS NULL OR a.bank_id = ANY(bank_ids))
        GROUP BY t.id, t.operation_date, display_description
    ),
    sorted_transactions AS (
        SELECT
            ta.id
        FROM transaction_amounts ta
        ORDER BY
            CASE WHEN sort_column = 'date' AND sort_direction = 'asc' THEN ta.operation_date END ASC,
            CASE WHEN sort_column = 'date' AND sort_direction = 'desc' THEN ta.operation_date END DESC,
            CASE WHEN sort_column = 'amount' AND sort_direction = 'asc' THEN ABS(ta.total_amount) END ASC,
            CASE WHEN sort_column = 'amount' AND sort_direction = 'desc' THEN ABS(ta.total_amount) END DESC,
            CASE WHEN sort_column = 'description' AND sort_direction = 'asc' THEN ta.display_description END ASC,
            CASE WHEN sort_column = 'description' AND sort_direction = 'desc' THEN ta.display_description END DESC,
            ta.operation_date DESC
        LIMIT page_size
        OFFSET offset_val
    )
    SELECT
        JSONB_AGG(
            JSONB_BUILD_OBJECT(
                'id', t.id,
                'uuid', t.uuid,
                'operation_date', t.operation_date,
                'value_date', t.value_date,
                'description', t.description,
                'user_description', t.user_description,
                'inserted_at', t.inserted_at,
                'account_id', t.account_id,
                'categories', (
                    SELECT JSONB_AGG(
                        JSONB_BUILD_OBJECT(
                            'id', tc.id,
                            'transaction_id', tc.transaction_id,
                            'category_id', tc.category_id,
                            'subcategory_id', tc.subcategory_id,
                            'amount', tc.amount,
                            'category', JSONB_BUILD_OBJECT(
                                'id', c.id,
                                'name', c.name
                            ),
                            'subcategory', CASE
                                WHEN s.id IS NOT NULL THEN
                                    JSONB_BUILD_OBJECT(
                                        'id', s.id,
                                        'name', s.name
                                    )
                                ELSE NULL
                            END
                        )
                    )
                    FROM transaction_categories tc
                    INNER JOIN categories c ON c.id = tc.category_id
                    LEFT JOIN subcategories s ON s.id = tc.subcategory_id
                    WHERE tc.transaction_id = t.id
                ),
                'account', JSONB_BUILD_OBJECT(
                    'id', a.id,
                    'bank_id', a.bank_id,
                    'account_type', a.account_type,
                    'account_number', a.account_number,
                    'bank', JSONB_BUILD_OBJECT(
                        'id', b.id,
                        'name', b.name
                    )
                )
            )
        )
    INTO result_data
    FROM sorted_transactions st
    JOIN transactions t ON t.id = st.id
    JOIN accounts a ON a.id = t.account_id
    JOIN banks b ON b.id = a.bank_id;

    RETURN COALESCE(result_data, '[]'::JSONB);
END;
$$ LANGUAGE plpgsql;


CREATE OR REPLACE FUNCTION get_filtered_transactions_v2(
    date_from DATE DEFAULT NULL,
    date_to DATE DEFAULT NULL,
    type_filter TEXT DEFAULT 'all',
    category_ids INTEGER[] DEFAULT NULL,
    is_negative BOOLEAN DEFAULT FALSE,
    sort_column TEXT DEFAULT 'date',
    sort_direction TEXT DEFAULT 'desc',
    page_number INTEGER DEFAULT 1,
    page_size INTEGER DEFAULT 30,
    search_term TEXT DEFAULT NULL,
    bank_ids INTEGER[] DEFAULT NULL
)
RETURNS TABLE (
    total_count BIGINT,
    transactions JSONB
) AS $$
DECLARE
    count_val BIGINT;
    trans_data JSONB;
BEGIN
    count_val := get_filtered_transactions_count_v2(
        date_from, date_to, type_filter, category_ids,
        is_negative, search_term, bank_ids
    );

    trans_data := get_filtered_transactions_data_v2(
        date_from, date_to, type_filter, category_ids,
        is_negative, sort_column, sort_direction,
        page_number, page_size, search_term, bank_ids
    );

    RETURN QUERY SELECT count_val, trans_data;
END;
$$ LANGUAGE plpgsql;


CREATE OR REPLACE FUNCTION get_transactions_totals_v2(
    date_from DATE DEFAULT NULL,
    date_to DATE DEFAULT NULL,
    type_filter TEXT DEFAULT 'all',
    category_ids INTEGER[] DEFAULT NULL,
    is_negative BOOLEAN DEFAULT FALSE,
    search_term TEXT DEFAULT NULL,
    bank_ids INTEGER[] DEFAULT NULL
)
RETURNS TABLE (
    total_income NUMERIC,
    total_expenses NUMERIC,
    net_amount NUMERIC
) AS $$
BEGIN
    RETURN QUERY
    WITH base_transactions AS (
        SELECT
            t.id,
            t.description,
            t.user_description,
            t.operation_date
        FROM transactions t
        INNER JOIN accounts a ON a.id = t.account_id
        WHERE
            (date_from IS NULL OR t.operation_date >= date_from) AND
            (date_to IS NULL OR t.operation_date <= date_to) AND
            (
                search_term IS NULL OR
                LOWER(t.description) ILIKE LOWER('%' || search_term || '%') OR
                LOWER(COALESCE(t.user_description, '')) ILIKE LOWER('%' || search_term || '%')
            ) AND
            (bank_ids IS NULL OR a.bank_id = ANY(bank_ids))
    ),
    filtered_transactions AS (
        SELECT
            tc.amount
        FROM base_transactions t
        INNER JOIN transaction_categories tc ON tc.transaction_id = t.id
        WHERE
            (
                category_ids IS NULL OR
                CASE
                    WHEN is_negative THEN NOT (tc.category_id = ANY(category_ids))
                    ELSE tc.category_id = ANY(category_ids)
                END
            ) AND
            (
                type_filter = 'all' OR
                (type_filter = 'income' AND tc.amount > 0) OR
                (type_filter = 'expense' AND tc.amount < 0)
            )
    )
    SELECT
        COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0)::NUMERIC(20,2) as total_income,
        COALESCE(ABS(SUM(CASE WHEN amount < 0 THEN amount ELSE 0 END)), 0)::NUMERIC(20,2) as total_expenses,
        COALESCE(SUM(amount), 0)::NUMERIC(20,2) as net_amount
    FROM filtered_transactions;
END;
$$ LANGUAGE plpgsql;


CREATE OR REPLACE FUNCTION get_category_totals_v2(
    date_from DATE DEFAULT NULL,
    date_to DATE DEFAULT NULL,
    type_filter TEXT DEFAULT 'all',
    search_term TEXT DEFAULT NULL,
    bank_ids INTEGER[] DEFAULT NULL
)
RETURNS TABLE (
    category_id INTEGER,
    category_name TEXT,
    total_amount NUMERIC,
    subcategories JSONB
) AS $$
BEGIN
    RETURN QUERY
    WITH base_transactions AS (
        SELECT
            t.id,
            t.description,
            t.user_description,
            t.operation_date
        FROM transactions t
        INNER JOIN accounts a ON a.id = t.account_id
        WHERE
            (date_from IS NULL OR t.operation_date >= date_from) AND
            (date_to IS NULL OR t.operation_date <= date_to) AND
            (
                search_term IS NULL OR
                LOWER(t.description) ILIKE LOWER('%' || search_term || '%') OR
                LOWER(COALESCE(t.user_description, '')) ILIKE LOWER('%' || search_term || '%')
            ) AND
            (bank_ids IS NULL OR a.bank_id = ANY(bank_ids))
    ),
    filtered_transactions AS (
        SELECT
            t.id as transaction_id,
            tc.amount,
            tc.category_id,
            tc.subcategory_id,
            c.name as category_name,
            s.name as subcategory_name
        FROM base_transactions t
        INNER JOIN transaction_categories tc ON tc.transaction_id = t.id
        INNER JOIN categories c ON c.id = tc.category_id
        LEFT JOIN subcategories s ON s.id = tc.subcategory_id
        WHERE
            (
                type_filter = 'all' OR
                (type_filter = 'income' AND tc.amount > 0) OR
                (type_filter = 'expense' AND tc.amount < 0)
            )
    ),
    category_totals AS (
        SELECT
            ft.category_id,
            MAX(ft.category_name) as category_name,
            SUM(ft.amount) as total_amount
        FROM filtered_transactions ft
        GROUP BY ft.category_id
        HAVING SUM(ft.amount) != 0
    ),
    subcategory_totals AS (
        SELECT
            ft.category_id,
            ft.subcategory_id,
            ft.subcategory_name,
            COUNT(DISTINCT ft.transaction_id) as transaction_count,
            SUM(ft.amount) as total_amount
        FROM filtered_transactions ft
        WHERE ft.subcategory_id IS NOT NULL
        GROUP BY ft.category_id, ft.subcategory_id, ft.subcategory_name
    )
    SELECT
        ct.category_id,
        ct.category_name,
        ct.total_amount::NUMERIC(20,2) as total_amount,
        COALESCE(
            JSONB_AGG(
                JSONB_BUILD_OBJECT(
                    'id', st.subcategory_id,
                    'name', st.subcategory_name,
                    'amount', st.total_amount::NUMERIC(20,2),
                    'transactionCount', st.transaction_count
                )
            ) FILTER (WHERE st.subcategory_id IS NOT NULL),
            '[]'::JSONB
        ) as subcategories
    FROM category_totals ct
    LEFT JOIN subcategory_totals st ON ct.category_id = st.category_id
    GROUP BY ct.category_id, ct.category_name, ct.total_amount
    ORDER BY ABS(ct.total_amount) DESC;
END;
$$ LANGUAGE plpgsql;

REVOKE ALL ON FUNCTION get_filtered_transactions_count_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, INTEGER[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_filtered_transactions_data_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, TEXT, INTEGER, INTEGER, TEXT, INTEGER[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_filtered_transactions_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, TEXT, INTEGER, INTEGER, TEXT, INTEGER[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_transactions_totals_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, INTEGER[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_category_totals_v2(DATE, DATE, TEXT, TEXT, INTEGER[]) FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION get_filtered_transactions_count_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, INTEGER[]) FROM anon;
        REVOKE ALL ON FUNCTION get_filtered_transactions_data_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, TEXT, INTEGER, INTEGER, TEXT, INTEGER[]) FROM anon;
        REVOKE ALL ON FUNCTION get_filtered_transactions_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, TEXT, INTEGER, INTEGER, TEXT, INTEGER[]) FROM anon;
        REVOKE ALL ON FUNCTION get_transactions_totals_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, INTEGER[]) FROM anon;
        REVOKE ALL ON FUNCTION get_category_totals_v2(DATE, DATE, TEXT, TEXT, INTEGER[]) FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION get_filtered_transactions_count_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, INTEGER[]) FROM authenticated;
        REVOKE ALL ON FUNCTION get_filtered_transactions_data_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, TEXT, INTEGER, INTEGER, TEXT, INTEGER[]) FROM authenticated;
        REVOKE ALL ON FUNCTION get_filtered_transactions_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, TEXT, INTEGER, INTEGER, TEXT, INTEGER[]) FROM authenticated;
        REVOKE ALL ON FUNCTION get_transactions_totals_v2(DATE, DATE, TEXT, INTEGER[], BOOLEAN, TEXT, INTEGER[]) FROM authenticated;
        REVOKE ALL ON FUNCTION get_category_totals_v2(DATE, DATE, TEXT, TEXT, INTEGER[]) FROM authenticated;
    END IF;
END;
$$;

-- Checks. Run these after the CREATE statements above.
-- 1) New count without bank filter must match the live count.
--    Expected on 2026-12-21: both values = 9480
SELECT
    get_filtered_transactions_count(
        '2020-01-01', '2026-12-31', 'all', NULL, FALSE, NULL
    ) AS live_count,
    get_filtered_transactions_count_v2(
        '2020-01-01', '2026-12-31', 'all', NULL, FALSE, NULL, NULL
    ) AS v2_count;

-- 2) New totals without bank filter must match the live totals.
--    Expected on 2026-12-21:
--    total_income = 699560.53, total_expenses = 672706.94, net_amount = 26853.59
SELECT 'live' AS source, *
FROM get_transactions_totals('2020-01-01', '2026-12-31', 'all', NULL, FALSE, NULL)
UNION ALL
SELECT 'v2' AS source, *
FROM get_transactions_totals_v2('2020-01-01', '2026-12-31', 'all', NULL, FALSE, NULL, NULL);

-- 3) Bank filter smoke test. BBVA bank ids are 1 and 26.
--    Expected on 2026-12-21: 1599
SELECT get_filtered_transactions_count_v2(
    '2020-01-01', '2026-12-31', 'all', NULL, FALSE, NULL, ARRAY[1, 26]
) AS bbva_count;
