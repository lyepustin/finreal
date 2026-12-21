import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals: { supabase } }) => {
	const [bankResult, financialResult] = await Promise.all([
		supabase.rpc('get_bank_balances'),
		supabase.rpc('get_financial_summary', {
			period_type: 'month',
			num_periods: 5,
			period_offset: 0
		})
	]);

	const banks =
		bankResult.data?.map((bank: {
			bank_id: number;
			bank_name: string;
			balance: number;
			account_count: number;
		}) => ({
			id: bank.bank_id,
			name: bank.bank_name,
			balance: bank.balance,
			accountCounts: {
				bank_account: bank.account_count
			}
		})) ?? [];

	const totalBalance = banks.reduce(
		(sum: number, bank: { balance: number }) => sum + bank.balance,
		0
	);

	const chartData =
		financialResult.data?.map((item: { categories?: unknown }) => ({
			...item,
			categories: Array.isArray(item.categories) ? item.categories : []
		})) ?? [];

	return {
		home: {
			banks,
			totalBalance,
			bankError: bankResult.error?.message ?? null,
			chartData,
			financialError: financialResult.error?.message ?? null
		}
	};
};
