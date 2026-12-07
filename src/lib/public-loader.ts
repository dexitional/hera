import { notFound } from '@tanstack/react-router'
import type { QueryClient } from '@tanstack/react-query'

// The "nothing here" messages thrown by the public event, category and
// nominee server functions (src/server/tenant-events.ts). They stay plain
// Errors there because the header's nominee-code search shows them as-is;
// page loaders turn them into a router notFound() so a removed or ended
// event's old link answers 404 (with the not-found page) instead of a 500.
const MISSING = /isn't available right now|^we couldn't find an active nominee/i

/** ensureQueryData for a public detail page: missing records become a 404. */
export async function ensurePublicData<T>(
  queryClient: QueryClient,
  options: { queryKey: readonly unknown[]; queryFn: () => Promise<T> },
): Promise<T> {
  try {
    return await queryClient.ensureQueryData(options as any)
  } catch (error) {
    if (MISSING.test(String((error as any)?.message ?? ''))) throw notFound()
    throw error
  }
}
