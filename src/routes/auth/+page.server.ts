import { redirect, fail } from '@sveltejs/kit'

import type { Actions } from './$types'
import { safeRedirectPath } from '$lib/utils/redirect'

export const actions: Actions = {
  signup: async ({ request, locals: { supabase } }) => {
    const formData = await request.formData()
    const email = formData.get('email') as string
    const password = formData.get('password') as string

    const { error } = await supabase.auth.signUp({ email, password })
    if (error) {
      return fail(400, {
        error: error.message,
        email
      })
    }

    return {
      success: true,
      message: 'Please check your email for a confirmation link.'
    }
  },
  login: async ({ request, url, locals: { supabase } }) => {
    const formData = await request.formData()
    const email = formData.get('email') as string
    const password = formData.get('password') as string
    const redirectTo = safeRedirectPath(
      (formData.get('redirectTo') as string) || url.searchParams.get('redirectTo')
    )

    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      return fail(400, {
        error: error.message,
        email
      })
    }

    throw redirect(303, redirectTo)
  },
}