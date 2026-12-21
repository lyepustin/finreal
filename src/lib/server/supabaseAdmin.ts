import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '$env/dynamic/private';
import { PUBLIC_SUPABASE_URL } from '$env/static/public';

let adminClient: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
	const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
	if (!serviceRoleKey) {
		throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured');
	}

	if (!adminClient) {
		adminClient = createClient(PUBLIC_SUPABASE_URL, serviceRoleKey, {
			auth: {
				persistSession: false,
				autoRefreshToken: false
			}
		});
	}

	return adminClient;
}
