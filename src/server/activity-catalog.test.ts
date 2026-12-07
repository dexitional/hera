import { describe, expect, it } from 'vitest'
import { describeCall, labelFromCall, SERVER_FN_ACTIVITIES, targetIdFor } from './activity-catalog'

const entry = (name: string) => SERVER_FN_ACTIVITIES[name]

describe('activity catalog', () => {
  it('reads ids from a bare id, an object or FormData, and from the result for new rows', () => {
    expect(targetIdFor(entry('deleteEventFn'), 'e1')).toBe('e1')
    expect(targetIdFor(entry('updateEventActiveStateFn'), { eventId: 'e2', isActive: true })).toBe('e2')
    const fd = new FormData()
    fd.set('id', 'e3')
    fd.set('title', 'Miss Ghana')
    expect(targetIdFor(entry('updateEventFn'), fd)).toBe('e3')
    expect(targetIdFor(entry('createCategoryFn'), { eventId: 'e1', name: 'Best Dancer' }, [{ id: 'c9' }])).toBe('c9')
    expect(targetIdFor(entry('createEventFn'), new FormData(), { id: 'e4' })).toBe('e4')
  })

  it('takes the name from the call: the new title, or the created row', () => {
    const fd = new FormData()
    fd.set('title', '  Miss Ghana  ')
    fd.set('image', new Blob(['x']), 'a.png')
    expect(labelFromCall(fd, undefined)).toBe('Miss Ghana')
    expect(labelFromCall({ name: 'Ama' }, undefined)).toBe('Ama')
    expect(labelFromCall('id-only', [{ id: 'x', name: 'From result' }])).toBe('From result')
    expect(labelFromCall('id-only', undefined)).toBeUndefined()
  })

  it('writes readable sentences', () => {
    expect(describeCall(entry('updateEventFn'), null, null, 'Miss Ghana')).toBe('Updated event "Miss Ghana"')
    expect(describeCall(entry('deleteEventTransactionFn'), 't1', null, undefined)).toBe('Deleted a vote transaction')
    expect(describeCall(entry('updateEventActiveStateFn'), { isActive: false }, null, 'X')).toBe('Deactivated event "X"')
    expect(describeCall(entry('resetEventFn'), { parts: { transactions: true, nominees: true, categories: false } }, null, 'X'))
      .toBe('Reset event "X" (removed transactions, nominees)')
    expect(describeCall(entry('recordWithdrawalFn'), { amount: 1250 }, null, 'X')).toBe('Recorded a payout of GH₵1,250.00 for event "X"')
    expect(describeCall(entry('setUserPasswordFn'), { signOutEverywhere: false }, null, 'Ama (a@x.com)')).toBe('Set a new password for "Ama (a@x.com)"')
    expect(describeCall(entry('exportActivityLogFn'), {}, null, undefined)).toBe('Exported the platform activity log')
  })

  it('never puts secrets from the input into a sentence', () => {
    const fd = new FormData()
    fd.set('id', 'el1')
    fd.set('title', 'SRC 2026')
    fd.set('placeholderPassword', 'hunter2')
    for (const e of Object.values(SERVER_FN_ACTIVITIES)) {
      const text = describeCall(e, fd, null, 'SRC 2026') + JSON.stringify(e.meta?.(fd, null) ?? {})
      expect(text).not.toContain('hunter2')
    }
  })

  it('does not log reads or noise', () => {
    for (const name of ['previewNomineeImportFn', 'adminListPostsFn', 'uploadBlogImageFn', 'getEventsFn']) expect(entry(name)).toBeUndefined()
  })
})

describe('transfers and roles', () => {
  it('describes an event transfer and keeps both owners for their timelines', () => {
    const e = SERVER_FN_ACTIVITIES.transferEventFn
    const result = { from: { id: 'u1', label: 'Ama (a@x.com)' }, to: { id: 'u2', label: 'Kofi (k@x.com)' }, payoutCleared: true }
    expect(describeCall(e, { eventId: 'e1', toUserId: 'u2' }, result, 'Miss Ghana'))
      .toBe('Transferred event "Miss Ghana" from "Ama (a@x.com)" to "Kofi (k@x.com)" and cleared its payout account')
    expect(e.meta?.({}, result)).toEqual({ fromUserId: 'u1', toUserId: 'u2' })
    expect(targetIdFor(e, { eventId: 'e1', toUserId: 'u2' }, result)).toBe('e1')
  })
  it('describes role changes', () => {
    const e = SERVER_FN_ACTIVITIES.setUserRoleFn
    expect(describeCall(e, { role: 'super' }, { changed: true }, 'Kofi (k@x.com)')).toBe('Made "Kofi (k@x.com)" a super admin')
    expect(describeCall(e, { role: 'user' }, { changed: true, signedOut: true }, 'Kofi (k@x.com)'))
      .toBe('Removed super admin from "Kofi (k@x.com)" (now a tenant admin, signed out everywhere)')
  })
})
