import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';

export const GET: RequestHandler = async ({ locals: { supabase } }) => {
    try {
        const { data: banks, error } = await supabase
            .from('banks')
            .select('id, name')
            .order('name');

        if (error) {
            console.error('Error fetching banks:', error);
            return json({
                success: false,
                error: 'Failed to fetch banks'
            }, { status: 500 });
        }

        return json({
            success: true,
            banks: banks || []
        });
    } catch (error) {
        console.error('Error in banks endpoint:', error);
        return json({
            success: false,
            error: 'Internal server error'
        }, { status: 500 });
    }
};
