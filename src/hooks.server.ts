import { createServerClient } from '@supabase/ssr'
import { type Cookies, type Handle, redirect } from '@sveltejs/kit'
import { sequence } from '@sveltejs/kit/hooks'

import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY } from '$env/static/public'
import { safeRedirectPath } from '$lib/utils/redirect'

function clearSupabaseCookies(cookies: Cookies) {
  cookies.getAll().forEach((cookie) => {
    if (cookie.name.startsWith('sb-')) {
      cookies.delete(cookie.name, { path: '/' })
    }
  })
}

const supabase: Handle = async ({ event, resolve }) => {
  /**
   * Creates a Supabase client specific to this server request.
   *
   * The Supabase client gets the Auth token from the request cookies.
   */
  event.locals.supabase = createServerClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => event.cookies.getAll(),
      /**
       * SvelteKit's cookies API requires `path` to be explicitly set in
       * the cookie options. Setting `path` to `/` replicates previous/
       * standard behavior.
       */
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value, options }) => {
          // Deleting is represented as empty value; keep deletes reliable.
          if (!value) {
            event.cookies.delete(name, { path: '/' })
            return
          }
          event.cookies.set(name, value, {
            ...options,
            path: '/',
            // Always secure behind HTTPS reverse proxy in production.
            secure: process.env.NODE_ENV === 'production',
            sameSite: options.sameSite ?? 'lax',
          })
        })
      },
    },
  })

  /**
   * Unlike `supabase.auth.getSession()`, which returns the session _without_
   * validating the JWT, this function also calls `getUser()` to validate the
   * JWT before returning the session.
   */
  event.locals.safeGetSession = async () => {
    const {
      data: { session },
    } = await event.locals.supabase.auth.getSession()

    // If we're signing out, clear all auth cookies
    if (event.url.pathname === '/auth/signout' && event.request.method === 'POST') {
      clearSupabaseCookies(event.cookies)
      return { session: null, user: null }
    }

    if (!session) {
      return { session: null, user: null }
    }

    const {
      data: { user },
      error,
    } = await event.locals.supabase.auth.getUser()
    if (error) {
      // Expired/invalid refresh tokens leave stale sb-* cookies that keep
      // growing Set-Cookie headers on subsequent requests. Clear them so the
      // next navigation is a clean redirect to /auth instead of a 502.
      clearSupabaseCookies(event.cookies)
      return { session: null, user: null }
    }

    return { session, user }
  }

  return resolve(event, {
    filterSerializedResponseHeaders(name) {
      /**
       * Supabase libraries use the `content-range` and `x-supabase-api-version`
       * headers, so we need to tell SvelteKit to pass it through.
       */
      return name === 'content-range' || name === 'x-supabase-api-version'
    },
    // Avoid dozens of modulepreload Link headers. Combined with Supabase
    // Set-Cookie on token refresh they previously overflowed nginx's default
    // proxy header buffer and caused intermittent 502s after idle sessions.
    preload: ({ type }) => type === 'css',
  })
}

const authGuard: Handle = async ({ event, resolve }) => {
  const { session, user } = await event.locals.safeGetSession()
  event.locals.session = session
  event.locals.user = user

  const isApiRoute = event.url.pathname.startsWith('/api/')
  const isAuthRoute = event.url.pathname.startsWith('/auth/') || event.url.pathname === '/auth'
  const isSignOutRoute = event.url.pathname === '/auth/signout'
  const isCronPushRoute = event.url.pathname === '/api/push/daily-uncategorized'
  const isStaticAsset = event.url.pathname.startsWith('/og-image.png') || 
                       event.url.pathname.startsWith('/favicon') ||
                       event.url.pathname.startsWith('/apple-touch-icon') ||
                       event.url.pathname.startsWith('/android-chrome') ||
                       event.url.pathname.startsWith('/site.webmanifest') ||
                       event.url.pathname.startsWith('/safari-pinned-tab.svg') ||
                       event.url.pathname === '/service-worker.js'

  // Allow sign-out requests to proceed
  if (isSignOutRoute && event.request.method === 'POST') {
    return resolve(event)
  }

  // Allow access to static assets
  if (isStaticAsset) {
    return resolve(event)
  }

  // The daily reminder job authenticates with its own cron secret.
  if (isCronPushRoute) {
    return resolve(event)
  }

  // Handle unauthenticated requests
  if (!event.locals.session && !isAuthRoute) {
    if (isApiRoute) {
      // Return 401 for API routes
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: {
          'Content-Type': 'application/json'
        }
      })
    }
    // Preserve the original destination so a notification tap still lands
    // on the filtered transactions view after login.
    const redirectTo = `${event.url.pathname}${event.url.search}`
    throw redirect(303, `/auth?redirectTo=${encodeURIComponent(redirectTo)}`)
  }

  // Redirect authenticated users away from auth page, but allow confirmation
  if (event.locals.session && isAuthRoute && !event.url.pathname.includes('/auth/confirm')) {
    throw redirect(303, safeRedirectPath(event.url.searchParams.get('redirectTo')))
  }

  return resolve(event)
}

export const handle: Handle = sequence(supabase, authGuard)