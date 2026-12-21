import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals: { supabase, user } }) => {
	if (!user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	try {
		const body = await request.json();
		const endpoint = body?.endpoint;
		const p256dh = body?.keys?.p256dh;
		const auth = body?.keys?.auth;

		if (!endpoint || !p256dh || !auth) {
			return json({ error: 'Invalid subscription' }, { status: 400 });
		}

		const { error } = await supabase.from('push_subscriptions').upsert(
			{
				user_id: user.id,
				endpoint,
				p256dh,
				auth,
				last_used_at: new Date().toISOString()
			},
			{ onConflict: 'endpoint' }
		);

		if (error) {
			console.error('Failed to save push subscription', error);
			return json({ error: 'Failed to save subscription' }, { status: 500 });
		}

		return json({ success: true });
	} catch (error) {
		console.error('Error in push subscribe', error);
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async ({ request, locals: { supabase, user } }) => {
	if (!user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	try {
		const body = await request.json().catch(() => ({}));
		const endpoint = body?.endpoint;
		if (!endpoint) {
			return json({ error: 'endpoint is required' }, { status: 400 });
		}

		const { error } = await supabase
			.from('push_subscriptions')
			.delete()
			.eq('user_id', user.id)
			.eq('endpoint', endpoint);

		if (error) {
			console.error('Failed to delete push subscription', error);
			return json({ error: 'Failed to delete subscription' }, { status: 500 });
		}

		return json({ success: true });
	} catch (error) {
		console.error('Error in push unsubscribe', error);
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
