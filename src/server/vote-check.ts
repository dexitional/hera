import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware'
import { getClientIp } from './voter-auth'
import { allowLookup, cleanReference, verifyVoteByReference } from './vote-verify'

// Public: a voter checks a vote by its payment reference (see vote-verify.ts).

export const verifyVoteReferenceFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data }: any) => {
    const reference = cleanReference(data?.reference)
    if (!reference) throw new Error('Enter the payment reference from your receipt, e.g. T123456789012345 or hv_abc123.')
    const request = getRequest()
    if (!(await allowLookup(getClientIp(request)))) throw new Error('Too many lookups from this connection. Please wait 10 minutes and try again.')
    return verifyVoteByReference(reference, request?.headers)
  })
