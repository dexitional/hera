// src/server/middleware.ts
import { createMiddleware } from '@tanstack/react-start'

export const authMiddleware = createMiddleware({
  type: 'function' // Required field
})
.client(async ({ next }) => {
  // Client bundle only sees this light layer
  return next()
})
.server(async ({ next, method, serverFnMeta, data }) => {
  // Vite strips everything inside .server() out of the client build!
  // Secure server-only environment imports go here
  const { auth } = await import('../lib/auth')
  const request = await import('@tanstack/react-start/server').then(m => m.getRequest())

  const session = await auth.api.getSession({ headers: request.headers })

  if (!session) {
    throw new Error('Unauthorized')
  }

  // Admin changes (POST functions listed in activity-catalog.ts) go to the
  // activity log once they succeed. Reads aren't logged.
  const { beginServerFnActivity } = await import('../server/activity-log')
  const finish = method === 'POST' ? await beginServerFnActivity(serverFnMeta?.name, data) : null

  const out = await next({
    context: session
  })
  if (finish) await finish(session.user as any, (out as any).result, request.headers, (session.session as any)?.impersonatedBy)
  return out
})
