import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = async ({ locals: { session }, cookies }) => {
  // Auth already validated once in hooks (authGuard). Reusing locals avoids a
  // second Supabase getUser() round-trip on every navigation/data request.
  return {
    session,
    cookies: cookies.getAll(),
  }
}