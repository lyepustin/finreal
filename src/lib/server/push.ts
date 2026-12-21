import * as webpush from 'web-push';
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
	currentMonthRangeMadrid,
	isCatchAllCategoryName,
	uncategorizedMonthUrl,
	uncategorizedSummaryBody
} from '$lib/utils/push';
import { getSupabaseAdmin } from '$lib/server/supabaseAdmin';

type PushSubscriptionRow = {
	id: number;
	user_id: string;
	endpoint: string;
	p256dh: string;
	auth: string;
};

type CategoryRow = {
	id: number;
	name: string;
	user_id: string;
};

let vapidConfigured = false;

function configureVapid() {
	if (vapidConfigured) return;

	const publicKey = publicEnv.PUBLIC_VAPID_PUBLIC_KEY;
	const privateKey = env.VAPID_PRIVATE_KEY;
	const subject = env.VAPID_SUBJECT || 'mailto:finreal@localhost';

	if (!publicKey || !privateKey) {
		throw new Error('VAPID keys are not configured');
	}

	webpush.setVapidDetails(subject, publicKey, privateKey);
	vapidConfigured = true;
}

function toWebPushSubscription(row: PushSubscriptionRow) {
	return {
		endpoint: row.endpoint,
		keys: {
			p256dh: row.p256dh,
			auth: row.auth
		}
	};
}

export async function sendPushToSubscription(
	admin: SupabaseClient,
	row: PushSubscriptionRow,
	payload: { title: string; body: string; url: string }
): Promise<'sent' | 'gone' | 'failed'> {
	configureVapid();

	try {
		await webpush.sendNotification(toWebPushSubscription(row), JSON.stringify(payload), {
			TTL: 60 * 60 * 12,
			urgency: 'normal'
		});
		await admin
			.from('push_subscriptions')
			.update({ last_used_at: new Date().toISOString() })
			.eq('id', row.id);
		return 'sent';
	} catch (error) {
		const statusCode = (error as { statusCode?: number }).statusCode;
		if (statusCode === 404 || statusCode === 410) {
			await admin.from('push_subscriptions').delete().eq('id', row.id);
			return 'gone';
		}
		console.error('Failed to send web push', statusCode, error);
		return 'failed';
	}
}

async function getUserAccountIds(admin: SupabaseClient, userId: string): Promise<number[]> {
	const { data: banks, error: banksError } = await admin
		.from('banks')
		.select('id')
		.eq('user_id', userId);

	if (banksError) throw banksError;
	const bankIds = (banks ?? []).map((bank) => bank.id);
	if (bankIds.length === 0) return [];

	const { data: accounts, error: accountsError } = await admin
		.from('accounts')
		.select('id')
		.in('bank_id', bankIds);

	if (accountsError) throw accountsError;
	return (accounts ?? []).map((account) => account.id);
}

export async function findCatchAllCategory(
	admin: SupabaseClient,
	userId: string
): Promise<CategoryRow | null> {
	const { data, error } = await admin
		.from('categories')
		.select('id, name, user_id')
		.eq('user_id', userId);

	if (error) throw error;
	return (data ?? []).find((category) => isCatchAllCategoryName(category.name)) ?? null;
}

export async function countUncategorizedTransactions(
	admin: SupabaseClient,
	userId: string,
	categoryId: number,
	from: string,
	to: string
): Promise<number> {
	const accountIds = await getUserAccountIds(admin, userId);
	if (accountIds.length === 0) return 0;

	const { data: transactions, error: transactionsError } = await admin
		.from('transactions')
		.select('id')
		.in('account_id', accountIds)
		.gte('operation_date', from)
		.lte('operation_date', to);

	if (transactionsError) throw transactionsError;
	const transactionIds = (transactions ?? []).map((transaction) => transaction.id);
	if (transactionIds.length === 0) return 0;

	const uncategorizedIds = new Set<number>();
	const chunkSize = 200;

	for (let index = 0; index < transactionIds.length; index += chunkSize) {
		const chunk = transactionIds.slice(index, index + chunkSize);
		const { data, error } = await admin
			.from('transaction_categories')
			.select('transaction_id')
			.eq('category_id', categoryId)
			.in('transaction_id', chunk);

		if (error) throw error;
		for (const row of data ?? []) {
			uncategorizedIds.add(row.transaction_id);
		}
	}

	return uncategorizedIds.size;
}

export async function sendDailyUncategorizedReminders() {
	const admin = getSupabaseAdmin();
	const range = currentMonthRangeMadrid();

	const { data: subscriptions, error } = await admin
		.from('push_subscriptions')
		.select('id, user_id, endpoint, p256dh, auth');

	if (error) throw error;

	const byUser = new Map<string, PushSubscriptionRow[]>();
	for (const row of (subscriptions ?? []) as PushSubscriptionRow[]) {
		const list = byUser.get(row.user_id) ?? [];
		list.push(row);
		byUser.set(row.user_id, list);
	}

	const results = {
		users: byUser.size,
		sent: 0,
		skipped: 0,
		gone: 0,
		failed: 0
	};

	for (const [userId, userSubscriptions] of byUser) {
		const category = await findCatchAllCategory(admin, userId);
		if (!category) {
			results.skipped += 1;
			continue;
		}

		const count = await countUncategorizedTransactions(
			admin,
			userId,
			category.id,
			range.from,
			range.to
		);

		if (count === 0) {
			results.skipped += 1;
			continue;
		}

		const payload = {
			title: 'Finreal',
			body: uncategorizedSummaryBody(count, range.monthName),
			url: uncategorizedMonthUrl(category.id, category.name)
		};

		for (const subscription of userSubscriptions) {
			const outcome = await sendPushToSubscription(admin, subscription, payload);
			results[outcome] += 1;
		}
	}

	return { range, ...results };
}

export async function sendTestPushToUser(userId: string) {
	const admin = getSupabaseAdmin();
	const category = await findCatchAllCategory(admin, userId);
	const range = currentMonthRangeMadrid();
	const count = category
		? await countUncategorizedTransactions(admin, userId, category.id, range.from, range.to)
		: 0;

	const { data: subscriptions, error } = await admin
		.from('push_subscriptions')
		.select('id, user_id, endpoint, p256dh, auth')
		.eq('user_id', userId);

	if (error) throw error;

	const payload = {
		title: 'Finreal',
		body:
			count > 0
				? uncategorizedSummaryBody(count, range.monthName)
				: `No hay movimientos sin categorizar en ${range.monthName}`,
		url: category ? uncategorizedMonthUrl(category.id, category.name) : '/transactions'
	};

	const results = { sent: 0, gone: 0, failed: 0 };
	for (const subscription of (subscriptions ?? []) as PushSubscriptionRow[]) {
		const outcome = await sendPushToSubscription(admin, subscription, payload);
		results[outcome] += 1;
	}

	return { count, ...results };
}
