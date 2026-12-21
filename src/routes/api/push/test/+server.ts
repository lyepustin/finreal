import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { sendTestPushToUser } from '$lib/server/push';

export const POST: RequestHandler = async ({ locals: { user } }) => {
	if (!user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	try {
		const result = await sendTestPushToUser(user.id);
		return json({ success: true, ...result });
	} catch (error) {
		console.error('Error sending test push', error);
		return json({ error: 'Failed to send test notification' }, { status: 500 });
	}
};
