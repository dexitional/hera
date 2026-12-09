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
    expect(describeCall(entry('updateEventActiveStateFn'), { isActive: false }, null, 'X')).toBe('Closed voting for event "X"')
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
  it('describes AI flyer studio actions', () => {
    expect(describeCall(entry('generateFlyerFn'), { eventId: 'e1', kind: 'nominee', format: 'post' }, { id: 'f1', kind: 'nominee', nomineeName: 'Ama Owusu', engine: 'gemini' }, 'Campus Awards'))
      .toBe('Generated a nominee flyer for "Ama Owusu" for event "Campus Awards"')
    expect(describeCall(entry('generateFlyerFn'), { eventId: 'e1' }, { id: 'f2', kind: 'countdown', countdownLabel: '5 DAYS TO GO' }, 'Campus Awards'))
      .toBe('Generated a countdown flyer ("5 DAYS TO GO") for event "Campus Awards"')
    expect(targetIdFor(entry('generateFlyerFn'), { eventId: 'e1' }, { id: 'f1' })).toBe('e1')
    expect(entry('generateFlyerFn').meta!({ format: 'story' }, { id: 'f1', engine: 'openai' })).toEqual({ flyerId: 'f1', engine: 'openai', format: 'story' })
    const fd = new FormData()
    fd.set('eventId', 'e1')
    fd.set('title', 'Gold night')
    fd.set('library', 'true')
    expect(describeCall(entry('addFlyerInspirationFn'), fd, {}, undefined)).toBe('Added flyer inspiration "Gold night" to the shared library')
    expect(describeCall(entry('setNomineeFlyerFn'), { id: 'f1' }, { nomineeName: 'Kofi' }, undefined)).toBe('Set an AI flyer as the campaign flyer of nominee "Kofi"')
    expect(describeCall(entry('generateFlyerFn'), { eventId: 'e1', kind: 'template' }, { id: 'f3', kind: 'template' }, 'Campus Awards')).toBe('Generated a flyer template for event "Campus Awards"')
    expect(describeCall(entry('lockFlyerTemplateFn'), { id: 'f3' }, { eventTitle: 'Campus Awards' }, undefined)).toBe('Approved and locked the flyer template of event "Campus Awards"')
    expect(describeCall(entry('unlockFlyerTemplateFn'), { eventId: 'e1' }, { ok: true }, 'Campus Awards')).toBe('Unlocked the flyer template of event "Campus Awards"')
    expect(describeCall(entry('deleteFlyerFn'), { id: 'f1' }, { eventTitle: 'Campus Awards' }, undefined)).toBe('Deleted an AI flyer of event "Campus Awards"')
  })

  it('describes bulk SMS actions', () => {
    expect(describeCall(entry('sendEventSmsFn'), { eventId: 'e1', message: 'secret?' }, { id: 'b1', recipients: 1240, credits: 2480, groupNames: ['Event voters', 'Campus reps'] }, 'Campus Awards'))
      .toBe('Sent an SMS to 1,240 phones (Event voters, Campus reps) in event "Campus Awards", using 2,480 SMS credits')
    expect(describeCall(entry('requestSmsBundleFn'), { eventId: 'e1', bundleId: 'x' }, { bundleName: 'Starter', credits: 500 }, 'Campus Awards'))
      .toBe('Asked to buy the "Starter" SMS bundle (500 SMS credits) from event "Campus Awards"')
    expect(describeCall(entry('creditSmsFn'), { requestId: 'r1' }, { credits: 500, holderName: 'Ama', fromRequest: true }, undefined))
      .toBe('Credited 500 SMS credits to Ama (bundle request)')
    expect(describeCall(entry('creditSmsFn'), { userId: 'u1', credits: -20 }, { credits: -20, holderName: 'Kofi' }, undefined)).toBe('Took back 20 SMS credits from Kofi')
    expect(describeCall(entry('addSmsContactsFn'), new FormData(), { groupName: 'Campus reps', added: 1 }, undefined)).toBe('Added 1 number to SMS contact group "Campus reps"')
    expect(describeCall(entry('setSmsGroupNomineeAccessFn'), { id: 'g1', allowed: true }, { groupName: 'Event voters', allowed: true }, undefined))
      .toBe('Let nominees text SMS contact group "Event voters"')
    expect(describeCall(entry('saveSmsBundleFn'), { name: 'Pro' }, { name: 'Pro', credits: 2000, price: 70 }, undefined)).toBe('Created SMS bundle "Pro" (2,000 credits for GH₵70.00)')
    // The group name is not the event's name.
    expect(labelFromCall({ eventId: 'e1', groupName: 'Campus reps' }, { id: 'g1', groupName: 'Campus reps' })).toBeUndefined()
  })
})
