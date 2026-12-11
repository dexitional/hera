import type { ActivityCategory } from '#/lib/activity'

// Which admin server functions are written to the activity log, and how each
// call reads as a sentence. Pure (no database), so it can be unit tested; the
// recorder in activity-log.ts looks up names and writes the rows.
//
// Only fields picked here are logged. Never add passwords, tokens, codes or
// uploaded files to a summary or `meta`.

export type TargetType =
  | 'event' | 'category' | 'nominee' | 'transaction' | 'withdrawal'
  | 'election' | 'position' | 'candidate' | 'voter'
  | 'user' | 'post' | 'platform'

type Ctx = {
  data: any
  result: any
  /** ` "Name"` (leading space) when the target's name is known, else ''. */
  t: string
}

export type ServerFnActivity = {
  action: string
  category: ActivityCategory
  target?: TargetType
  /** The target's id from the call's input (default: the id the input carries). */
  id?: (data: any) => unknown
  /** New rows: the target's id is in the function's result. */
  created?: boolean
  text: (c: Ctx) => string
  meta?: (data: any, result: any) => Record<string, unknown> | undefined
}

/** Reads a field from FormData or a plain object. */
export function field(data: any, key: string): unknown {
  if (data == null) return undefined
  if (typeof FormData !== 'undefined' && data instanceof FormData) {
    const v = data.get(key)
    return typeof v === 'string' ? v : undefined // skip uploaded files
  }
  return typeof data === 'object' ? data[key] : undefined
}

/** Default target id: the input itself (when it is just an id), or its `id`. */
export function defaultTargetId(data: any): unknown {
  return typeof data === 'string' || typeof data === 'number' ? data : field(data, 'id')
}

/** First row of a result that may be `[row]` (insert ... returning) or `row`. */
export const firstRow = (result: any) => (Array.isArray(result) ? result[0] : result)

const by = (key: string) => (data: any) => field(data, key)
/** "1 phone", "1,240 phones". */
const plural = (n: unknown, word: string) => {
  const v = Number(n) || 0
  return `${v.toLocaleString('en-GH')} ${word}${v === 1 ? '' : 's'}`
}
/** " (500 credits)" or ''. */
const smsCount = (n: unknown) => (n == null || !Number.isFinite(Number(n)) ? '' : ` (${plural(n, 'SMS credit')})`)
const on = (v: unknown) => v === true || v === 'true' || v === 'on' || v === '1'
const money = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? `GH₵${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''
}

/** "nominee flyer for "Ama"", "countdown flyer ("5 DAYS TO GO")" or "flyer template". */
const flyerWhat = (r: any) =>
  r?.kind === 'template' ? 'flyer template'
  : r?.kind === 'countdown' ? `countdown flyer${r?.countdownLabel ? ` ("${r.countdownLabel}")` : ''}`
  : `nominee flyer${r?.nomineeName ? ` for "${r.nomineeName}"` : ''}`

const CHAT_ACTIONS: Record<string, string> = {
  delete: 'Deleted a nominee chat message',
  pin: 'Pinned a nominee chat message',
  unpin: 'Unpinned a nominee chat message',
  mute: 'Muted a nominee in the chat',
  unmute: 'Unmuted a nominee in the chat',
}

export const SERVER_FN_ACTIVITIES: Record<string, ServerFnActivity> = {
  // ---- Events
  createEventFn: { action: 'event.create', category: 'events', target: 'event', created: true, text: ({ t }) => `Created event${t}` },
  updateEventFn: { action: 'event.update', category: 'events', target: 'event', text: ({ t }) => `Updated event${t}` },
  updateEventActiveStateFn: {
    action: 'event.active', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, data }) => `${on(field(data, 'isActive')) ? 'Opened voting for' : 'Closed voting for'} event${t}`,
  },
  updateEventVisibilityFn: {
    action: 'event.visibility', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, data }) => `${on(field(data, 'isPublic')) ? 'Made' : 'Hid'} event${t}${on(field(data, 'isPublic')) ? ' public' : ' from the public site'}`,
  },
  transferEventFn: {
    action: 'event.transfer', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, result }) =>
      `Transferred event${t}${result?.from ? ` from "${result.from.label}"` : ''} to "${result?.to?.label ?? '?'}"${result?.payoutCleared ? ' and cleared its payout account' : ''}`,
    meta: (_d, r) => ({ fromUserId: r?.from?.id, toUserId: r?.to?.id }),
  },
  deleteEventFn: { action: 'event.delete', category: 'events', target: 'event', text: ({ t }) => `Deleted event${t}` },
  resetEventFn: {
    action: 'event.reset', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, data }) => {
      const parts = Object.entries(field(data, 'parts') ?? {}).filter(([, v]) => v).map(([k]) => k)
      return `Reset event${t}${parts.length ? ` (removed ${parts.join(', ')})` : ''}`
    },
  },
  // AI Flyer Studio
  saveFlyerKitFn: { action: 'flyer.kit_save', category: 'events', target: 'event', id: by('eventId'), text: ({ t }) => `Updated the flyer brand kit of event${t}` },
  addFlyerInspirationFn: {
    action: 'flyer.inspiration_add', category: 'events', target: 'event', id: by('eventId'),
    text: ({ data }) => `Added flyer inspiration "${String(field(data, 'title') ?? '').slice(0, 80)}"${on(field(data, 'library')) ? ' to the shared library' : ''}`,
  },
  deleteFlyerInspirationFn: { action: 'flyer.inspiration_delete', category: 'events', text: ({ result }) => `Deleted flyer inspiration${result?.title ? ` "${result.title}"` : ''}` },
  generateFlyerFn: {
    action: 'flyer.generate', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, result }) => `Generated a ${flyerWhat(result)} for event${t}`,
    meta: (d, r) => ({ flyerId: r?.id, engine: r?.engine, format: field(d, 'format') }),
  },
  regenerateFlyerFn: {
    action: 'flyer.generate', category: 'events',
    text: ({ result }) => `Regenerated a ${flyerWhat(result)}`,
    meta: (_d, r) => ({ flyerId: r?.id, engine: r?.engine }),
  },
  lockFlyerTemplateFn: { action: 'flyer.template_lock', category: 'events', text: ({ result }) => `Approved and locked the flyer template${result?.eventTitle ? ` of event "${result.eventTitle}"` : ''}` },
  unlockFlyerTemplateFn: { action: 'flyer.template_unlock', category: 'events', target: 'event', id: by('eventId'), text: ({ t }) => `Unlocked the flyer template of event${t}` },
  deleteFlyerFn: { action: 'flyer.delete', category: 'events', text: ({ result }) => `Deleted an AI flyer${result?.eventTitle ? ` of event "${result.eventTitle}"` : ''}` },
  setNomineeFlyerFn: {
    action: 'nominee.set_flyer', category: 'events',
    text: ({ result }) => `Set an AI flyer as the campaign flyer of nominee${result?.nomineeName ? ` "${result.nomineeName}"` : ''}`,
    meta: (_d, r) => (r?.contestantId ? { contestantId: r.contestantId } : undefined),
  },

  // ---- Bulk SMS (organisers)
  requestSmsBundleFn: {
    action: 'sms.request', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, result }) => `Asked to buy the "${result?.bundleName ?? 'SMS'}" SMS bundle${smsCount(result?.credits)} from event${t}`,
  },
  cancelSmsRequestFn: { action: 'sms.request_cancel', category: 'events', text: ({ result }) => `Cancelled a request for the "${result?.bundleName ?? 'SMS'}" SMS bundle` },
  createSmsGroupFn: {
    action: 'sms.group_create', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, data }) => `Created SMS contact group "${String(field(data, 'groupName') ?? '').slice(0, 60)}" in event${t}`,
  },
  renameSmsGroupFn: { action: 'sms.group_rename', category: 'events', text: ({ result }) => `Renamed SMS contact group "${result?.previous ?? ''}" to "${result?.groupName ?? ''}"` },
  deleteSmsGroupFn: { action: 'sms.group_delete', category: 'events', text: ({ result }) => `Deleted SMS contact group "${result?.groupName ?? ''}"` },
  setSmsGroupNomineeAccessFn: {
    action: 'sms.group_nominee_access', category: 'events',
    text: ({ result }) => (result?.allowed ? `Let nominees text SMS contact group "${result?.groupName ?? ''}"` : `Stopped nominees texting SMS contact group "${result?.groupName ?? ''}"`),
  },
  addSmsContactsFn: {
    action: 'sms.contacts_add', category: 'events',
    text: ({ result }) => `Added ${plural(result?.added, 'number')} to SMS contact group "${result?.groupName ?? ''}"`,
    meta: (_d, r) => ({ groupId: r?.groupId, alreadyInGroup: r?.alreadyInGroup, invalid: r?.invalid }),
  },
  removeSmsContactFn: { action: 'sms.contacts_remove', category: 'events', text: ({ result }) => `Removed ${plural(result?.removed, 'number')} from SMS contact group "${result?.groupName ?? ''}"` },
  sendEventSmsFn: {
    action: 'sms.send', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, result }) => `Sent an SMS to ${plural(result?.recipients, 'phone')} (${(result?.groupNames ?? []).join(', ')}) in event${t}, using ${plural(result?.credits, 'SMS credit')}`,
    meta: (_d, r) => ({ broadcastId: r?.id, credits: r?.credits }),
  },

  // ---- Marketing campaigns (super admin)
  sendCampaignFn: {
    action: 'campaign.send', category: 'settings', target: 'platform',
    text: ({ result }) => {
      const parts = [result?.sms ? plural(result.sms, 'phone') : null, result?.email ? plural(result.email, 'email') : null].filter(Boolean)
      const scope = [result?.elections ? plural(result.elections, 'election') : null, result?.events ? plural(result.events, 'event') : null, result?.contactGroups ? plural(result.contactGroups, 'contact group') : null, result?.portions ? `part of ${plural(result.portions, 'audience')}` : null].filter(Boolean)
      return `Started the campaign "${result?.name ?? ''}" to ${parts.join(' and ') || 'nobody'}${scope.length ? ` (narrowed to ${scope.join(' and ')})` : ''}`
    },
    meta: (_d, r) => ({ campaignId: r?.id, sms: r?.sms, email: r?.email, smsPages: r?.smsPages, elections: r?.elections, events: r?.events, contactGroups: r?.contactGroups }),
  },
  importContactsFn: {
    action: 'campaign.contacts_import', category: 'settings', target: 'platform',
    text: ({ result }) => `${result?.created ? 'Created the contact group' : 'Added to the contact group'} "${result?.groupName ?? ''}": ${plural(result?.added, 'contact')}`,
    meta: (_d, r) => ({ groupId: r?.groupId, added: r?.added, alreadyInGroup: r?.alreadyInGroup, duplicates: r?.duplicates, invalid: r?.invalid }),
  },
  renameContactGroupFn: { action: 'campaign.contacts_rename', category: 'settings', target: 'platform', text: ({ result }) => `Renamed a contact group to "${result?.groupName ?? ''}"`, meta: (_d, r) => ({ groupId: r?.groupId }) },
  deleteContactGroupFn: { action: 'campaign.contacts_delete', category: 'settings', target: 'platform', text: ({ result }) => `Deleted the contact group "${result?.groupName ?? ''}" (${plural(result?.contacts, 'contact')})`, meta: (_d, r) => ({ groupId: r?.groupId }) },
  removeGroupContactFn: { action: 'campaign.contacts_remove', category: 'settings', target: 'platform', text: ({ result }) => `Removed a contact from the contact group "${result?.groupName ?? ''}"`, meta: (_d, r) => ({ groupId: r?.groupId }) },
  resendCampaignFn: {
    action: 'campaign.resend', category: 'settings', target: 'platform',
    text: ({ result }) => {
      const parts = [result?.sms ? plural(result.sms, 'phone') : null, result?.email ? plural(result.email, 'email') : null].filter(Boolean)
      return `Resent the campaign "${result?.resentFrom ?? ''}" as "${result?.name ?? ''}" to ${parts.join(' and ') || 'nobody'}`
    },
    meta: (_d, r) => ({ campaignId: r?.id, sms: r?.sms, email: r?.email }),
  },
  saveCampaignDraftFn: { action: 'campaign.draft_save', category: 'settings', target: 'platform', text: ({ result }) => `${result?.created ? 'Saved' : 'Updated'} the campaign draft "${result?.name ?? ''}"`, meta: (_d, r) => ({ campaignId: r?.id }) },
  deleteCampaignDraftFn: { action: 'campaign.draft_delete', category: 'settings', target: 'platform', text: ({ result }) => `Deleted the campaign draft "${result?.name ?? ''}"`, meta: (_d, r) => ({ campaignId: r?.id }) },
  cancelCampaignFn: { action: 'campaign.cancel', category: 'settings', target: 'platform', text: () => 'Stopped a campaign', meta: (_d, r) => ({ campaignId: r?.campaignId }) },
  sendCampaignTestFn: { action: 'campaign.test', category: 'settings', target: 'platform', text: ({ result }) => `Sent a test campaign to ${(result?.sentTo ?? []).join(' and ')}` },

  // ---- Bulk SMS (super admin)
  saveSmsBundleFn: {
    action: 'sms.bundle_save', category: 'settings', target: 'platform',
    text: ({ data, result }) => `${field(data, 'id') ? 'Updated' : 'Created'} SMS bundle "${result?.name ?? ''}" (${plural(result?.credits, 'credit')} for ${money(result?.price)})`,
  },
  deleteSmsBundleFn: { action: 'sms.bundle_delete', category: 'settings', target: 'platform', text: ({ result }) => `Deleted SMS bundle "${result?.name ?? ''}"` },
  saveSmsBillingFn: { action: 'sms.billing_save', category: 'settings', target: 'platform', text: () => 'Updated the SMS bundle payment instructions' },
  creditSmsFn: {
    action: 'sms.credit', category: 'finance',
    text: ({ result }) => {
      const n = Number(result?.credits) || 0
      return n >= 0
        ? `Credited ${plural(n, 'SMS credit')} to ${result?.holderName ?? 'an account'}${result?.fromRequest ? ' (bundle request)' : ''}`
        : `Took back ${plural(-n, 'SMS credit')} from ${result?.holderName ?? 'an account'}`
    },
    meta: (d, r) => ({ accountId: r?.accountId, requestId: field(d, 'requestId'), balance: r?.balance }),
  },
  declineSmsRequestFn: { action: 'sms.request_decline', category: 'finance', text: ({ result }) => `Declined a request for the "${result?.bundleName ?? 'SMS'}" SMS bundle` },

  createCategoryFn: { action: 'category.create', category: 'events', target: 'category', created: true, text: ({ t }) => `Created category${t}`, meta: (d) => ({ eventId: field(d, 'eventId') }) },
  updateCategoryFn: { action: 'category.update', category: 'events', target: 'category', text: ({ t }) => `Updated category${t}` },
  updateCategoryEnabledFn: {
    action: 'category.enabled', category: 'events', target: 'category', id: by('categoryId'),
    text: ({ t, data }) => `${on(field(data, 'isEnabled')) ? 'Turned on' : 'Turned off'} category${t}`,
  },
  deleteCategoryFn: { action: 'category.delete', category: 'events', target: 'category', text: ({ t }) => `Deleted category${t}` },
  createContestantFn: { action: 'nominee.create', category: 'events', target: 'nominee', created: true, text: ({ t }) => `Added nominee${t}` },
  updateContestantFn: { action: 'nominee.update', category: 'events', target: 'nominee', text: ({ t }) => `Updated nominee${t}` },
  deleteContestantFn: { action: 'nominee.delete', category: 'events', target: 'nominee', text: ({ t }) => `Deleted nominee${t}` },
  commitNomineeImportFn: {
    action: 'nominee.import', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, data }) => {
      const rows = field(data, 'rows')
      const n = Array.isArray(rows) ? rows.length : 0
      return `Imported ${n} nominee${n === 1 ? '' : 's'} into event${t}`
    },
  },
  nomineeInviteFn: {
    action: 'nominee.invite', category: 'events', target: 'nominee', id: by('contestantId'),
    text: ({ t, data }) => {
      const a = field(data, 'action')
      return a === 'sms' ? `Sent a portal invite by SMS to nominee${t}`
        : a === 'reset' ? `Reset the portal access code of nominee${t}`
        : `Opened the portal invite of nominee${t}`
    },
  },
  setNomineeResultsViewFn: {
    action: 'event.nominee_results', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, data }) => `Set what nominees see of the results for event${t} to "${String(field(data, 'view') ?? '')}"`,
  },
  postAdminNomineeChatFn: { action: 'chat.post', category: 'events', target: 'event', id: by('eventId'), text: ({ t }) => `Posted in the nominee chat of event${t}` },
  moderateNomineeChatFn: {
    action: 'chat.moderate', category: 'events', target: 'event', id: by('eventId'),
    text: ({ t, data }) => `${CHAT_ACTIONS[String(field(data, 'action'))] ?? 'Moderated the nominee chat'} of event${t}`,
  },

  // ---- Payments and payouts
  exportEventTransactionsFn: { action: 'transaction.export', category: 'finance', target: 'event', id: by('eventId'), text: ({ t }) => `Exported the vote transactions of event${t}` },
  createEventTransactionFn: {
    action: 'transaction.create', category: 'finance', target: 'transaction', created: true,
    text: ({ data }) => `Recorded a vote transaction by hand (${Number(field(data, 'votes')) || 0} votes${field(data, 'payAmount') != null ? `, ${money(field(data, 'payAmount'))}` : ''})`,
  },
  updateEventTransactionFn: { action: 'transaction.update', category: 'finance', target: 'transaction', text: () => 'Edited a vote transaction' },
  deleteEventTransactionFn: { action: 'transaction.delete', category: 'finance', target: 'transaction', text: () => 'Deleted a vote transaction' },
  setEventFeePercentFn: {
    action: 'event.fee', category: 'finance', target: 'event', id: by('eventId'),
    text: ({ t, data }) => `Set the platform fee of event${t} to ${Number(field(data, 'feePercent'))}%`,
  },
  recordWithdrawalFn: {
    action: 'payout.record', category: 'finance', target: 'event', id: by('eventId'),
    text: ({ t, data }) => `Recorded a payout of ${money(field(data, 'amount'))} for event${t}`,
  },
  voidWithdrawalFn: { action: 'payout.void', category: 'finance', target: 'withdrawal', id: by('withdrawalId'), text: () => 'Voided a payout' },

  // ---- Elections
  createElectionFn: { action: 'election.create', category: 'elections', target: 'election', created: true, text: ({ t }) => `Created election${t}` },
  updateElectionFn: { action: 'election.update', category: 'elections', target: 'election', text: ({ t }) => `Updated election${t}` },
  updateElectionStatusFn: {
    action: 'election.status', category: 'elections', target: 'election', id: by('electionId'),
    text: ({ t, data }) => `Changed the status of election${t} to ${String(field(data, 'status') ?? '')}`,
  },
  updateElectionPublicStateFn: {
    action: 'election.public', category: 'elections', target: 'election', id: by('electionId'),
    text: ({ t, data }) => `Made election${t} ${on(field(data, 'makePublic')) ? 'public' : 'private'}`,
  },
  resetElectionFn: { action: 'election.reset', category: 'elections', target: 'election', id: by('electionId'), text: ({ t }) => `Reset election${t}` },
  extendElectionEndTimeFn: {
    action: 'election.extend', category: 'elections', target: 'election', id: by('electionId'),
    text: ({ t, data }) => `Extended election${t} by ${Number(field(data, 'hours'))} hours`,
  },
  deleteElectionFn: { action: 'election.delete', category: 'elections', target: 'election', text: ({ t }) => `Deleted election${t}` },
  createPositionFn: { action: 'position.create', category: 'elections', target: 'position', created: true, text: ({ t }) => `Created position${t}` },
  updatePositionFn: { action: 'position.update', category: 'elections', target: 'position', text: ({ t }) => `Updated position${t}` },
  deletePositionFn: { action: 'position.delete', category: 'elections', target: 'position', text: ({ t }) => `Deleted position${t}` },
  createCandidateFn: { action: 'candidate.create', category: 'elections', target: 'candidate', created: true, text: ({ t }) => `Added candidate${t}` },
  updateCandidateFn: { action: 'candidate.update', category: 'elections', target: 'candidate', text: ({ t }) => `Updated candidate${t}` },
  deleteCandidateFn: { action: 'candidate.delete', category: 'elections', target: 'candidate', text: ({ t }) => `Deleted candidate${t}` },
  createVoterFn: { action: 'voter.create', category: 'elections', target: 'voter', created: true, text: ({ t }) => `Added voter${t}` },
  updateVoterFn: { action: 'voter.update', category: 'elections', target: 'voter', text: ({ t }) => `Updated voter${t}` },
  deleteVoterFn: { action: 'voter.delete', category: 'elections', target: 'voter', text: ({ t }) => `Deleted voter${t}` },
  uploadVotersFn: {
    action: 'voter.upload', category: 'elections', target: 'election', id: (d) => (Array.isArray(d) ? d[0]?.electionId : undefined),
    text: ({ t, data }) => `Uploaded ${Array.isArray(data) ? data.length : 0} voters to election${t}`,
  },
  inviteVoterFn: { action: 'voter.invite', category: 'elections', target: 'voter', text: ({ t }) => `Sent a voting invite to voter${t}` },
  inviteVotersFn: { action: 'voter.invite_all', category: 'elections', target: 'election', text: ({ t }) => `Sent voting invites to the voters of election${t}` },

  // ---- User management (super admins)
  setUserEmailVerifiedFn: {
    action: 'user.email_verified', category: 'users', target: 'user', id: by('userId'),
    text: ({ t, data }) => `Marked${t} as ${on(field(data, 'emailVerified')) ? 'verified' : 'unverified'}`,
  },
  resendVerificationEmailFn: { action: 'user.resend_verification', category: 'users', target: 'user', id: by('userId'), text: ({ t }) => `Resent the verification email to${t}` },
  setUserPasswordFn: {
    action: 'user.set_password', category: 'users', target: 'user', id: by('userId'),
    text: ({ t, data }) => `Set a new password for${t}${field(data, 'signOutEverywhere') === false ? '' : ' and signed them out everywhere'}`,
  },
  setUserRoleFn: {
    action: 'user.set_role', category: 'users', target: 'user', id: by('userId'),
    text: ({ t, data, result }) =>
      result?.changed === false ? `Left the role of${t} unchanged`
      : field(data, 'role') === 'super' ? `Made${t} a super admin`
      : `Removed super admin from${t} (now a tenant admin${result?.signedOut ? ', signed out everywhere' : ''})`,
  },
  sendPasswordResetLinkFn: { action: 'user.reset_link', category: 'users', target: 'user', id: by('userId'), text: ({ t }) => `Emailed a password reset link to${t}` },
  updateElectionAdminSettingsFn: {
    action: 'election.billing', category: 'elections', target: 'election', id: by('electionId'),
    text: ({ t, data }) => {
      const changes = [
        field(data, 'billAmount') !== undefined ? `bill ${field(data, 'billAmount') === null ? 'cleared' : money(field(data, 'billAmount'))}` : null,
        field(data, 'billPaid') !== undefined ? (on(field(data, 'billPaid')) ? 'marked paid' : 'marked unpaid') : null,
        field(data, 'isActive') !== undefined ? (on(field(data, 'isActive')) ? 'enabled' : 'disabled') : null,
      ].filter(Boolean)
      return `Changed the billing of election${t}${changes.length ? ` (${changes.join(', ')})` : ''}`
    },
  },
  exportActivityLogFn: {
    action: 'activity.export', category: 'users', target: 'user', id: by('userId'),
    text: ({ t }) => (t ? `Exported the activity log of${t}` : 'Exported the platform activity log'),
  },

  // ---- Content and settings
  saveBlogPostFn: {
    action: 'post.save', category: 'content', target: 'post', created: true,
    text: ({ t, data }) => `${field(data, 'id') ? 'Updated' : 'Created'} blog post${t}${field(data, 'status') === 'published' ? ' (published)' : ' (draft)'}`,
  },
  deleteBlogPostFn: { action: 'post.delete', category: 'content', target: 'post', text: ({ t }) => `Deleted blog post${t}` },
  setSmsGatewayFn: { action: 'settings.sms_gateway', category: 'settings', target: 'platform', text: ({ data }) => `Changed the SMS gateway to ${String(field(data, 'provider') ?? '')}` },
  sendTestSmsFn: { action: 'settings.test_sms', category: 'settings', target: 'platform', text: ({ data }) => `Sent a test SMS through ${String(field(data, 'provider') ?? 'the gateway')}` },
}

/** The target's display name carried by the call itself (new title or name). */
export function labelFromCall(data: any, result: any): string | undefined {
  const row = firstRow(result)
  const v = field(data, 'title') ?? field(data, 'name') ?? row?.title ?? row?.name
  const s = typeof v === 'string' ? v.trim() : ''
  return s ? s.slice(0, 120) : undefined
}

/** The target id for a call, from its input or (for new rows) its result. */
export function targetIdFor(entry: ServerFnActivity, data: any, result?: any): string | undefined {
  const fromInput = (entry.id ?? defaultTargetId)(data)
  const fromResult = entry.created ? firstRow(result)?.id : undefined
  const v = fromInput ?? fromResult
  return v == null || v === '' ? undefined : String(v).slice(0, 64)
}

/** The sentence for a call, e.g. 'Updated event "Miss Ghana"'. */
export function describeCall(entry: ServerFnActivity, data: any, result: any, label: string | undefined): string {
  return entry.text({ data, result, t: label ? ` "${label}"` : '' }).replace(/\s+/g, ' ').trim()
}
