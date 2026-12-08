import type { NomineeShareChannel, NomineeShareItem } from '#/lib/nominee-activity'
import { logNomineeShareFn } from '#/server/nominee-portal'

/** Tells the server a nominee shared something (for the activity log). Never blocks or fails the share. */
export function reportShare(item: NomineeShareItem, channel: NomineeShareChannel | string, detail?: string): void {
  void logNomineeShareFn({ data: { item, channel, detail } } as any).catch(() => {})
}
