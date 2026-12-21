import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { env } from '$env/dynamic/private';
import { sendDailyUncategorizedReminders } from '$lib/server/push';

function isAuthorized(request: Request): boolean {
	const secret = env.PUSH_CRON_SECRET;
	if (!secret) return false;

	const header = request.headers.get('authorization') || '';
	const bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
	const cronHeader = request.headers.get('x-cron-secret') || '';
	return bearer === secret || cronHeader === secret;
}

export const POST: RequestHandler = async ({ request }) => {
	if (!isAuthorized(request)) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	try {
		const result = await sendDailyUncategorizedReminders();
		return json({ success: true, ...result });
	} catch (error) {
		console.error('Daily uncategorized reminder failed', error);
		return json({ error: 'Failed to send daily reminders' }, { status: 500 });
	}
};
