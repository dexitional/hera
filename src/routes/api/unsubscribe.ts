import { createFileRoute } from '@tanstack/react-router'

// One-click unsubscribe for mail apps (the List-Unsubscribe-Post header on
// campaign emails): Gmail / Yahoo POST here with the signed token in the URL.
// People clicking the link in the email land on /unsubscribe instead, which
// asks them to confirm (so link scanners can't unsubscribe anyone).
export const Route = createFileRoute('/api/unsubscribe')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { readOptOutToken, optOut } = await import('../../server/campaigns/opt-out')
        const t = readOptOutToken(new URL(request.url).searchParams.get('t'))
        if (!t) return new Response('Invalid unsubscribe link', { status: 400 })
        await optOut(t.channel, t.address)
        return new Response('Unsubscribed', { status: 200 })
      },
      GET: async ({ request }) => {
        const url = new URL(request.url)
        return Response.redirect(`${url.origin}/unsubscribe${url.search}`, 303)
      },
    },
  },
})
