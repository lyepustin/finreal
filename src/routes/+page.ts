import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, data }) => {
	const { session } = await parent();

	if (!session) {
		throw redirect(303, '/auth');
	}

	// Universal load replaces server data unless we forward it.
	// Without this, data.home from +page.server.ts is dropped and home SSR 500s.
	return {
		...data,
		session
	};
};
