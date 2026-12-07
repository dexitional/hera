import { createMiddleware } from '@tanstack/react-start'
import { ajPage } from '#/lib/arcjet'

// Request middleware (registered in src/start.ts) that screens page loads.
//
// Without it, a blocked bot still got a full SSR render: the page's server
// functions (gated by arcjetMiddleware) threw "Bot Traffic Detected" during
// the render, which either 500'd the page (loaders that rethrow, e.g.
// /events and the event/category/nominee pages) or rendered a broken shell
// (useSuspenseQuery rethrowing a failed query), and logged an
// "Error in renderToReadableStream" every time. Answering those requests
// with a 403 up front skips the render and the log noise.
//
// Only page navigations are screened: server functions and API routes keep
// their own per-function protection, and static files are left alone.
const SKIP = /^\/(?:_serverFn|_server|api)\/|\.[a-z0-9]+$/i

export const pageShieldMiddleware = createMiddleware().server(async ({ request, next }) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return next()
  if (SKIP.test(new URL(request.url).pathname)) return next()

  let decision: any
  try {
    decision = await ajPage.protect(request as any)
  } catch {
    return next() // Arcjet unreachable: fail open, as its SDK does on errors.
  }

  if (decision.isDenied()) {
    return new Response('This request was blocked. If you think this is a mistake, contact support@heravote.com.', {
      status: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
  return next()
})
