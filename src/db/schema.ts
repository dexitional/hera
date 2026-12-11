import { relations, sql } from 'drizzle-orm';
import { pgTable, uuid, text, integer, timestamp, varchar, boolean, doublePrecision, numeric, unique, index, uniqueIndex, jsonb, check, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { uuidv7 } from '../lib/uuid';
import type { FlyerProof } from '../lib/flyers';

// ==========================================
// BETTER AUTH REQUIRED CORE TABLES
// ==========================================
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull(),
  // Set when a super admin marks the account unverified. While set, Google
  // sign-in won't re-verify the email from Google's claim; the user can still
  // verify by clicking an emailed link (which clears it). See src/lib/auth.ts.
  emailVerificationRevoked: boolean("email_verification_revoked").default(false).notNull(),
  image: text("image"),
  role: text("role").notNull().default("user"),
  phone: text("phone"),
  organization: text("organization"),
  jobTitle: text("job_title"),
  address: text("address"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  impersonatedBy: text('impersonated_by'),
  userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }).notNull(),
}, (t) => ({
  userIdx: index('session_user_id_idx').on(t.userId),
}));

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }).notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
}, (t) => ({
  userIdx: index('account_user_id_idx').on(t.userId),
}));

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
});

// ==========================================
//  EVENTS APP TABLES 
// ==========================================
export const events = pgTable('events', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  title: text('title').notNull(),
  description: text('description').notNull(),
  imageUrl: text('image_url'),
  startAt: timestamp('start_at', { mode: 'date', withTimezone: true }),
  endAt: timestamp('end_at', { mode: 'date', withTimezone: true }),
  unitPrice: doublePrecision('unit_price'),
  paymentAmount: doublePrecision('payment_amount'),
  // Legacy absolute fee amount, never set by any screen; superseded by
  // platformFeePercent below. Kept so existing data isn't lost.
  paymentDeduction: doublePrecision('payment_deduction'),
  // Platform's cut of the event's vote revenue, as a percentage (0-100),
  // set by a super admin. Organiser's share = gross - gross * pct / 100.
  platformFeePercent: numeric('platform_fee_percent', { precision: 5, scale: 2, mode: 'number' }).default(0).notNull(),
  // Voting switch: true = voting open, false = voting closed. A closed event
  // stays on the public site (showing "Voting closed") while isPublic is true.
  isActive: boolean('is_active').default(false).notNull(),
  // Whether the event is listed and reachable on the public site at all.
  isPublic: boolean('is_public').default(true).notNull(),
  // dinner (Event -> Categories -> Nominees), pageant or reality_show (Event ->
  // Nominees; one hidden default category holds them). See lib/event-types.ts.
  eventType: text('event_type').default('dinner').notNull(),
  // Reality shows only: none | weekly | monthly. Vote counts restart each
  // cycle, counted from startAt (or createdAt). Transactions are never removed.
  votingCycle: text('voting_cycle').default('none').notNull(),
  // What nominees see on their portal dashboard, set by the event's admin:
  //   hidden    -> no vote figures at all
  //   own       -> their own votes, trend and rank in the category
  //   standings -> the above plus every nominee's votes in their category
  nomineeResultsView: text('nominee_results_view').default('own').notNull(),
  // Nominee group chat: when locked, only the event's admins can post.
  nomineeChatLocked: boolean('nominee_chat_locked').default(false).notNull(),
  // Where the organiser's share is paid out (see lib/settlement.ts):
  //   momo -> provider = network (MTN / Telecel / AirtelTigo), number = wallet
  //   bank -> provider = bank name, branch, number = account number
  settlementType: text('settlement_type'),
  settlementProvider: text('settlement_provider'),
  settlementBranch: text('settlement_branch'),
  settlementAccountNumber: text('settlement_account_number'),
  settlementAccountName: text('settlement_account_name'),
  adminId: text('admin_id').references(() => user.id, { onDelete: 'cascade' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  adminIdx: index('events_admin_id_idx').on(t.adminId),
  feePercentRange: check('events_platform_fee_percent_range', sql`${t.platformFeePercent} >= 0 and ${t.platformFeePercent} <= 100`),
  nomineeResultsViewValues: check('events_nominee_results_view_values', sql`${t.nomineeResultsView} in ('hidden', 'own', 'standings')`),
  settlementTypeValues: check('events_settlement_type_values', sql`${t.settlementType} is null or ${t.settlementType} in ('momo', 'bank')`),
  eventTypeValues: check('events_event_type_values', sql`${t.eventType} in ('dinner', 'pageant', 'reality_show')`),
  votingCycleValues: check('events_voting_cycle_values', sql`${t.votingCycle} in ('none', 'weekly', 'monthly')`),
}));

export const categories = pgTable('categories', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  eventId: uuid('event_id').references(() => events.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  code: text('code').notNull(), 
  // The hidden category holding every nominee of an event without categories
  // (pageants, reality shows). Never shown to voters or organisers.
  isDefault: boolean('is_default').default(false).notNull(),
  // Turned off by the organiser: the category and its nominees are left off
  // the public pages and can't be voted for (late payments are held).
  isEnabled: boolean('is_enabled').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  eventCodeUniq: unique().on(t.eventId, t.code),
  // At most one hidden category per event.
  defaultPerEvent: uniqueIndex('categories_one_default_per_event').on(t.eventId).where(sql`${t.isDefault}`),
}));

export const contestants = pgTable('contestants', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  tagline: text('tagline').notNull(),
  order: integer('order'),
  imageUrl: text('image_url'),
  code: text('code').notNull().unique(),
  // The nominee's own phone (normalised, e.g. 0241234567): where their invite
  // is sent and, with their access code, how they sign in to the portal.
  phone: text('phone'),
  // Optional campaign media, shown on the public nominee page: a flyer image
  // (our storage) and an intro video, either a link to YouTube / Facebook /
  // Instagram / TikTok / Vimeo or a video file uploaded to our storage.
  flyerUrl: text('flyer_url'),
  introVideoUrl: text('intro_video_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  categoryIdx: index('contestants_category_id_idx').on(t.categoryId),
}));

// A nominee's portal access, created when an admin first invites them. The
// access code is permanent (until an admin resets it) and stored like voter
// tokens: an HMAC for lookups and AES-GCM so admins can re-share it, never
// plaintext (see server/voter-token.ts).
export const nomineeAccess = pgTable('nominee_access', {
  contestantId: uuid('contestant_id').primaryKey().references(() => contestants.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  codeEnc: text('code_enc').notNull(),
  invitedAt: timestamp('invited_at', { withTimezone: true }).defaultNow().notNull(),
  invitedBy: text('invited_by').references(() => user.id, { onDelete: 'set null' }),
  inviteCount: integer('invite_count').default(1).notNull(),
  // Set when the nominee completes their profile for the first time.
  activatedAt: timestamp('activated_at', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  // Set by an admin to stop this nominee posting in the event's group chat.
  chatMutedAt: timestamp('chat_muted_at', { withTimezone: true }),
}, (t) => ({
  codeHashUniq: uniqueIndex('nominee_access_code_hash_uniq').on(t.codeHash),
}));

// The nominee group chat of an event: its nominees and its admins.
// Moderation is soft: a deleted message keeps its row (body cleared) so
// every client can drop it on its next poll. updated_at (millisecond
// precision, set by the app) is the polling cursor: any new, edited,
// pinned or deleted message gets a fresh one.
export const nomineeChatMessages = pgTable('nominee_chat_messages', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  eventId: uuid('event_id').references(() => events.id, { onDelete: 'cascade' }).notNull(),
  // Exactly one author: a nominee, or an admin (null once that account is deleted).
  contestantId: uuid('contestant_id').references(() => contestants.id, { onDelete: 'cascade' }),
  adminId: text('admin_id').references(() => user.id, { onDelete: 'set null' }),
  authorType: text('author_type').notNull(),
  body: text('body'),
  // A photo attached from the device (our storage); links in the body are embedded by the client.
  imageUrl: text('image_url'),
  pinned: boolean('pinned').default(false).notNull(),
  deletedAt: timestamp('deleted_at', { precision: 3, withTimezone: true }),
  deletedBy: text('deleted_by'),
  createdAt: timestamp('created_at', { precision: 3, withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { precision: 3, withTimezone: true }).notNull(),
}, (t) => ({
  eventUpdatedIdx: index('nominee_chat_event_updated_idx').on(t.eventId, t.updatedAt),
  eventCreatedIdx: index('nominee_chat_event_created_idx').on(t.eventId, t.createdAt),
  authorTypeValues: check('nominee_chat_author_type_values', sql`${t.authorType} in ('nominee', 'admin')`),
}));

export const eventTransactions = pgTable('event_transactions', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  contestantId: uuid('contestant_id').references(() => contestants.id, { onDelete: 'cascade' }).notNull(),
  payAmount: doublePrecision('pay_amount'),
  payStatus: boolean('pay_status').default(false).notNull(), 
  payRef: text('pay_ref'), 
  payPhone: text('pay_phone').notNull(),
  transRef: text('trans_ref'), 
  votes: integer('votes').default(0).notNull(),
  channel: text('channel').notNull(), 
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  // Set when Paystack reports the payment refunded or a chargeback lost
  // (webhook). The row also gets pay_status = false, so its votes and
  // revenue stop counting; these record when and why for the admin.
  refundedAt: timestamp('refunded_at', { withTimezone: true }),
  refundReason: text('refund_reason'),
  // Set when the money arrived but the votes weren't counted (voting had
  // closed, or the amount didn't match): pay_status stays false and the row
  // waits for an admin to count it or refund it. See lib/transaction-state.ts.
  heldReason: text('held_reason'),
}, (t) => ({
  // A refunded or held payment is never counted (see lib/transaction-state.ts).
  refundedNotPaid: check('event_transactions_refunded_not_paid', sql`not (${t.payStatus} and ${t.refundedAt} is not null)`),
  heldNotPaid: check('event_transactions_held_not_paid', sql`not (${t.payStatus} and ${t.heldReason} is not null)`),
  heldReasonValues: check('event_transactions_held_reason_values', sql`${t.heldReason} is null or ${t.heldReason} in ('event_closed', 'amount_mismatch', 'category_off')`),
  voterPhoneIdx: index('trans_voter_phone_idx').on(t.payPhone),
  contestantVotesIdx: index('event_contestant_idx').on(t.contestantId),
  // Enforces idempotency at the DB level: a given Paystack reference can only ever
  // be credited once, even under concurrent requests (e.g. the client's verify call
  // and the webhook firing for the same charge at nearly the same time). Partial
  // (WHERE pay_ref IS NOT NULL) so manually-entered admin transactions without a
  // payRef are unaffected.
  payRefUniqueIdx: uniqueIndex('event_transactions_pay_ref_uniq_idx').on(t.payRef).where(sql`${t.payRef} is not null`),
}));

// Platform-wide settings changed by super admins at runtime (no redeploy),
// e.g. key 'sms' -> { provider: 'arkesel' | 'mnotify', failover: boolean }.
export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
});

// Audit trail of what platform accounts do: sign-ins, account changes and
// every admin change (written by authMiddleware and the better-auth hooks, see
// src/server/activity-log.ts). `userId` is who did it (null when nobody was
// signed in, e.g. a failed sign-in); `target*` is what it was done to. Names
// are copied in so a row still reads correctly after the thing is deleted.
export const activityLogs = pgTable('activity_logs', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  actorName: text('actor_name'),
  actorEmail: text('actor_email'),
  action: text('action').notNull(),     // e.g. auth.sign_in, event.update
  category: text('category').notNull(), // see ACTIVITY_CATEGORIES in src/lib/activity.ts
  summary: text('summary').notNull(),   // human sentence, e.g. 'Updated event "Miss Ghana"'
  targetType: text('target_type'),
  targetId: text('target_id'),
  targetLabel: text('target_label'),
  meta: jsonb('meta'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  userCreatedIdx: index('activity_logs_user_created_idx').on(t.userId, t.createdAt),
  targetIdx: index('activity_logs_target_idx').on(t.targetType, t.targetId, t.createdAt),
  createdIdx: index('activity_logs_created_idx').on(t.createdAt),
}));

// ==========================================
//  AI FLYER STUDIO (see src/server/flyer-ai/)
// ==========================================

// Designs the AI copies the look of. ownerId null = the platform library
// (added by super admins, offered to every admin); otherwise the admin's own.
export const flyerInspirations = pgTable('flyer_inspirations', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  ownerId: text('owner_id').references(() => user.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  // Which flyers it suits: nominee | countdown | any
  kind: text('kind').default('any').notNull(),
  imageUrl: text('image_url').notNull(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  ownerIdx: index('flyer_inspirations_owner_idx').on(t.ownerId, t.createdAt),
  kindValues: check('flyer_inspirations_kind_values', sql`${t.kind} in ('nominee', 'countdown', 'any')`),
}));

// One AI-generated flyer or template candidate. Generation runs on a queue
// (src/server/jobs/flyer-generate.ts): queued -> designing (Claude writes the
// brief) -> rendering (the image model) -> done | failed.
export const eventFlyers = pgTable('event_flyers', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  eventId: uuid('event_id').references(() => events.id, { onDelete: 'cascade' }).notNull(),
  kind: text('kind').notNull(), // template | nominee | countdown
  // The locked template a nominee/countdown flyer was made from.
  templateId: uuid('template_id').references((): AnyPgColumn => eventFlyers.id, { onDelete: 'set null' }),
  contestantId: uuid('contestant_id').references(() => contestants.id, { onDelete: 'set null' }),
  inspirationId: uuid('inspiration_id').references(() => flyerInspirations.id, { onDelete: 'set null' }),
  format: text('format').notNull(), // post | story | square
  engine: text('engine').notNull(), // openai | gemini | higgsfield
  model: text('model'),
  // Countdown flyers: what is counted down to, and the big line ("5 DAYS TO GO").
  countdownTarget: timestamp('countdown_target', { withTimezone: true }),
  countdownLabel: text('countdown_label'),
  // Code, USSD and link stamped on by us (exact) rather than drawn by the AI.
  exactStrip: boolean('exact_strip').default(true).notNull(),
  notes: text('notes'),
  prompt: text('prompt'),
  status: text('status').default('queued').notNull(),
  error: text('error'),
  imageUrl: text('image_url'),
  // Claude's read-back of the finished flyer: { ok, checks: [{ text, found, seen }], issues: [] }
  proof: jsonb('proof').$type<FlyerProof>(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, (t) => ({
  eventIdx: index('event_flyers_event_idx').on(t.eventId, t.createdAt),
  kindValues: check('event_flyers_kind_values', sql`${t.kind} in ('template', 'nominee', 'countdown')`),
  formatValues: check('event_flyers_format_values', sql`${t.format} in ('post', 'story', 'square')`),
  engineValues: check('event_flyers_engine_values', sql`${t.engine} in ('openai', 'gemini', 'higgsfield')`),
  statusValues: check('event_flyers_status_values', sql`${t.status} in ('queued', 'designing', 'rendering', 'done', 'failed')`),
}));

// An event's brand kit for flyers: logo, theme line, colours, and the
// sponsors and organisers shown on countdown flyers ([{ name, logoUrl }]).
// Also holds the event's approved, locked template: every nominee and
// countdown flyer is made from it, so the event's flyers look like a series.
export const eventFlyerKits = pgTable('event_flyer_kits', {
  eventId: uuid('event_id').primaryKey().references(() => events.id, { onDelete: 'cascade' }),
  logoUrl: text('logo_url'),
  theme: text('theme'),
  colors: text('colors'),
  sponsors: jsonb('sponsors').$type<{ name: string; logoUrl?: string | null }[]>().default([]).notNull(),
  organizers: jsonb('organizers').$type<{ name: string; logoUrl?: string | null }[]>().default([]).notNull(),
  templateFlyerId: uuid('template_flyer_id').references((): AnyPgColumn => eventFlyers.id, { onDelete: 'set null' }),
  templateLockedAt: timestamp('template_locked_at', { withTimezone: true }),
  templateLockedBy: text('template_locked_by').references(() => user.id, { onDelete: 'set null' }),
  updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// ==========================================
//  BULK SMS (see src/server/bulk-sms/)
// ==========================================
// Organisers and nominees buy SMS bundles from the platform (they pay the
// super admin, who credits their account), then text an event's contact
// groups. 1 credit = one SMS page (160 characters, or 70 with emoji or
// non-Latin letters) to one phone.

// Bundles the super admin sells, e.g. "Starter: 500 SMS for GH₵20".
export const smsBundles = pgTable('sms_bundles', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  name: text('name').notNull(),
  credits: integer('credits').notNull(),
  price: doublePrecision('price').notNull(),
  active: boolean('active').default(true).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  creditsPositive: check('sms_bundles_credits_positive', sql`${t.credits} > 0`),
  priceNotNegative: check('sms_bundles_price_not_negative', sql`${t.price} >= 0`),
}));

// An SMS credit account: an organiser's (userId) or a nominee's (contestantId).
export const smsAccounts = pgTable('sms_accounts', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
  contestantId: uuid('contestant_id').references(() => contestants.id, { onDelete: 'cascade' }),
  balance: integer('balance').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  userUniq: uniqueIndex('sms_accounts_user_uniq').on(t.userId),
  contestantUniq: uniqueIndex('sms_accounts_contestant_uniq').on(t.contestantId),
  oneOwner: check('sms_accounts_one_owner', sql`(${t.userId} is null) <> (${t.contestantId} is null)`),
  balanceNotNegative: check('sms_accounts_balance_not_negative', sql`${t.balance} >= 0`),
}));

// A request to buy a bundle. The buyer pays as the instructions say; the
// super admin then credits it (or declines it).
export const smsCreditRequests = pgTable('sms_credit_requests', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  accountId: uuid('account_id').references(() => smsAccounts.id, { onDelete: 'cascade' }).notNull(),
  // For the super admin's list: the event the request was made from.
  eventId: uuid('event_id').references(() => events.id, { onDelete: 'set null' }),
  bundleId: uuid('bundle_id').references(() => smsBundles.id, { onDelete: 'set null' }),
  bundleName: text('bundle_name').notNull(),
  credits: integer('credits').notNull(),
  price: doublePrecision('price').notNull(),
  // The buyer's note, e.g. their MoMo payment reference.
  note: text('note'),
  status: text('status').default('pending').notNull(),
  requestedBy: text('requested_by').references(() => user.id, { onDelete: 'set null' }),
  handledBy: text('handled_by').references(() => user.id, { onDelete: 'set null' }),
  handledAt: timestamp('handled_at', { withTimezone: true }),
  adminNote: text('admin_note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  statusIdx: index('sms_credit_requests_status_idx').on(t.status, t.createdAt),
  accountIdx: index('sms_credit_requests_account_idx').on(t.accountId, t.createdAt),
  statusValues: check('sms_credit_requests_status_values', sql`${t.status} in ('pending', 'credited', 'declined', 'cancelled')`),
}));

// An event's contact groups. source: list (numbers the organiser added),
// voters (phones that paid for votes in the event) or nominees (the event's
// nominees); the last two are worked out when a message is sent.
// nomineesCanSend: the organiser lets the event's nominees text this group
// (they see its name and size, never the numbers).
export const smsContactGroups = pgTable('sms_contact_groups', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  eventId: uuid('event_id').references(() => events.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  source: text('source').default('list').notNull(),
  nomineesCanSend: boolean('nominees_can_send').default(false).notNull(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  eventIdx: index('sms_contact_groups_event_idx').on(t.eventId, t.createdAt),
  // One automatic group of each kind per event.
  autoUniq: uniqueIndex('sms_contact_groups_auto_uniq').on(t.eventId, t.source).where(sql`${t.source} <> 'list'`),
  sourceValues: check('sms_contact_groups_source_values', sql`${t.source} in ('list', 'voters', 'nominees')`),
}));

export const smsContacts = pgTable('sms_contacts', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  groupId: uuid('group_id').references(() => smsContactGroups.id, { onDelete: 'cascade' }).notNull(),
  phone: text('phone').notNull(), // normalised, e.g. 0241234567
  name: text('name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  groupPhoneUniq: uniqueIndex('sms_contacts_group_phone_uniq').on(t.groupId, t.phone),
}));

// One message sent to one or more groups. Credits are taken when it is
// queued; those for messages the gateway refused are refunded at the end.
export const smsBroadcasts = pgTable('sms_broadcasts', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  eventId: uuid('event_id').references(() => events.id, { onDelete: 'cascade' }).notNull(),
  accountId: uuid('account_id').references(() => smsAccounts.id, { onDelete: 'set null' }),
  senderType: text('sender_type').notNull(), // organiser | nominee
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  contestantId: uuid('contestant_id').references(() => contestants.id, { onDelete: 'set null' }),
  groupNames: jsonb('group_names').$type<string[]>().default([]).notNull(),
  // Part of a group only (lib/campaigns.ts portions), by group id:
  // { kind: 'batches' | 'percent', ..., total, name }. Missing = the whole group.
  portions: jsonb('portions').$type<Record<string, any>>().default({}).notNull(),
  message: text('message').notNull(),
  segments: integer('segments').notNull(),
  recipients: integer('recipients').notNull(),
  creditsCharged: integer('credits_charged').notNull(),
  creditsRefunded: integer('credits_refunded').default(0).notNull(),
  status: text('status').default('sending').notNull(),
  sent: integer('sent').default(0).notNull(),
  failed: integer('failed').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, (t) => ({
  eventIdx: index('sms_broadcasts_event_idx').on(t.eventId, t.createdAt),
  contestantIdx: index('sms_broadcasts_contestant_idx').on(t.contestantId, t.createdAt),
  senderValues: check('sms_broadcasts_sender_values', sql`${t.senderType} in ('organiser', 'nominee')`),
  statusValues: check('sms_broadcasts_status_values', sql`${t.status} in ('sending', 'done', 'failed')`),
}));

export const smsBroadcastRecipients = pgTable('sms_broadcast_recipients', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  broadcastId: uuid('broadcast_id').references(() => smsBroadcasts.id, { onDelete: 'cascade' }).notNull(),
  phone: text('phone').notNull(),
  status: text('status').default('pending').notNull(),
  error: text('error'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
}, (t) => ({
  broadcastPhoneUniq: uniqueIndex('sms_broadcast_recipients_uniq').on(t.broadcastId, t.phone),
  statusIdx: index('sms_broadcast_recipients_status_idx').on(t.broadcastId, t.status),
  statusValues: check('sms_broadcast_recipients_status_values', sql`${t.status} in ('pending', 'sending', 'sent', 'failed')`),
}));

// Marketing campaigns a super admin sends to signed-up users, election
// voters, event voters and nominees, by SMS and/or email (see
// server/campaigns.ts). Each recipient row is one address on one channel.
export const campaigns = pgTable('campaigns', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  name: text('name').notNull(),
  channels: jsonb('channels').$type<string[]>().default([]).notNull(), // sms | email
  audiences: jsonb('audiences').$type<string[]>().default([]).notNull(), // users | election_voters | event_voters | nominees
  // Narrowing (empty = all): election voters only from these elections;
  // event voters and nominees only from these events.
  electionIds: jsonb('election_ids').$type<string[]>().default([]).notNull(),
  eventIds: jsonb('event_ids').$type<string[]>().default([]).notNull(),
  // Contact groups (empty = all groups) when the audience includes "contacts".
  contactGroupIds: jsonb('contact_group_ids').$type<string[]>().default([]).notNull(),
  // Part of an audience only (see lib/campaigns.ts portions): audience ->
  // { kind: 'batches', batches } or { kind: 'percent', from, to }, plus the
  // audience's size when sent. A missing audience means everyone in it.
  portions: jsonb('portions').$type<Record<string, any>>().default({}).notNull(),
  // Sent campaigns: exactly what went out (SMS with its opt-out line, cleaned
  // email HTML). Drafts: email_body is the editor's message, sms_message the
  // separate SMS if one was written (null = the SMS follows the message).
  smsMessage: text('sms_message'),
  emailSubject: text('email_subject'),
  emailBody: text('email_body'),
  status: text('status').default('sending').notNull(),
  recipients: integer('recipients').default(0).notNull(),
  sent: integer('sent').default(0).notNull(),
  failed: integer('failed').default(0).notNull(),
  skipped: integer('skipped').default(0).notNull(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, (t) => ({
  createdIdx: index('campaigns_created_idx').on(t.createdAt),
  // draft: saved, not sent (no recipients yet; see campaigns.ts for how its fields are used).
  statusValues: check('campaigns_status_values', sql`${t.status} in ('draft', 'sending', 'done', 'failed', 'cancelled')`),
}));

export const campaignRecipients = pgTable('campaign_recipients', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  campaignId: uuid('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }).notNull(),
  channel: text('channel').notNull(), // sms | email
  // Phone (normalised, 0241234567) or email (lower-case).
  address: text('address').notNull(),
  status: text('status').default('pending').notNull(),
  error: text('error'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
}, (t) => ({
  addressUniq: uniqueIndex('campaign_recipients_uniq').on(t.campaignId, t.channel, t.address),
  statusIdx: index('campaign_recipients_status_idx').on(t.campaignId, t.status),
  channelValues: check('campaign_recipients_channel_values', sql`${t.channel} in ('sms', 'email')`),
  statusValues: check('campaign_recipients_status_values', sql`${t.status} in ('pending', 'sending', 'sent', 'failed', 'skipped')`),
}));

// Campaign contact groups: lists a super admin uploads from Excel (people who
// aren't Heravote users or voters). Platform-wide, not tied to an event;
// unlike sms_contact_groups they hold emails as well as phones.
export const campaignContactGroups = pgTable('campaign_contact_groups', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  name: text('name').notNull(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const campaignContacts = pgTable('campaign_contacts', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  groupId: uuid('group_id').references(() => campaignContactGroups.id, { onDelete: 'cascade' }).notNull(),
  name: text('name'),
  phone: text('phone'), // normalised, e.g. 0241234567
  email: text('email'), // lower-case
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  // Each phone and each email once per group (NULLs don't clash).
  groupPhoneUniq: uniqueIndex('campaign_contacts_group_phone_uniq').on(t.groupId, t.phone),
  groupEmailUniq: uniqueIndex('campaign_contacts_group_email_uniq').on(t.groupId, t.email),
  hasAddress: check('campaign_contacts_has_address', sql`${t.phone} is not null or ${t.email} is not null`),
}));

// People who asked not to get marketing campaigns on a channel. Never used
// for transactional messages (OTPs, receipts, invites).
export const marketingOptOuts = pgTable('marketing_opt_outs', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  channel: text('channel').notNull(), // sms | email
  address: text('address').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  addressUniq: uniqueIndex('marketing_opt_outs_uniq').on(t.channel, t.address),
  channelValues: check('marketing_opt_outs_channel_values', sql`${t.channel} in ('sms', 'email')`),
}));

// Every change to an SMS account's balance, newest last.
export const smsCreditLedger = pgTable('sms_credit_ledger', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  accountId: uuid('account_id').references(() => smsAccounts.id, { onDelete: 'cascade' }).notNull(),
  change: integer('change').notNull(),
  balanceAfter: integer('balance_after').notNull(),
  kind: text('kind').notNull(), // purchase | adjustment | send | refund
  requestId: uuid('request_id').references(() => smsCreditRequests.id, { onDelete: 'set null' }),
  bundleId: uuid('bundle_id').references(() => smsBundles.id, { onDelete: 'set null' }),
  broadcastId: uuid('broadcast_id').references(() => smsBroadcasts.id, { onDelete: 'set null' }),
  amountPaid: doublePrecision('amount_paid'),
  note: text('note'),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  accountIdx: index('sms_credit_ledger_account_idx').on(t.accountId, t.createdAt),
  createdIdx: index('sms_credit_ledger_created_idx').on(t.createdAt),
  kindValues: check('sms_credit_ledger_kind_values', sql`${t.kind} in ('purchase', 'adjustment', 'send', 'refund')`),
}));

// Public blog posts at /blog, written by super admins (Content in the admin).
// `content` is Markdown, rendered with HTML escaped (src/lib/markdown.ts).
export const blogPosts = pgTable('blog_posts', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  slug: text('slug').notNull(),
  title: text('title').notNull(),
  excerpt: text('excerpt'),
  content: text('content').notNull().default(''),
  coverImageUrl: text('cover_image_url'),
  status: text('status').notNull().default('draft'), // draft | published
  // Set the first time the post is published; kept when it's edited later.
  publishedAt: timestamp('published_at', { mode: 'date', withTimezone: true }),
  authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  slugUniq: uniqueIndex('blog_posts_slug_uniq').on(t.slug),
  publishedIdx: index('blog_posts_published_idx').on(t.status, t.publishedAt),
  statusValid: check('blog_posts_status_valid', sql`${t.status} in ('draft', 'published')`),
}));

// Money paid out of an event's revenue to the organiser (recorded by a super
// admin; the payout itself happens outside the app). Never deleted: mistakes
// are voided with a reason so the ledger stays a complete audit trail.
export const eventWithdrawals = pgTable('event_withdrawals', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  // restrict: an event with recorded payouts can't be deleted out from
  // under its financial history.
  eventId: uuid('event_id').references(() => events.id, { onDelete: 'restrict' }).notNull(),
  amount: numeric('amount', { precision: 12, scale: 2, mode: 'number' }).notNull(),
  method: text('method').notNull(), // bank_transfer | mobile_money | cash | cheque | other
  recipient: text('recipient'),     // account name / number / MoMo number
  reference: text('reference'),     // bank or MoMo transaction reference
  note: text('note'),
  paidAt: timestamp('paid_at', { mode: 'date', withTimezone: true }).notNull(),
  recordedBy: text('recorded_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  voidedAt: timestamp('voided_at', { mode: 'date', withTimezone: true }),
  voidedBy: text('voided_by').references(() => user.id, { onDelete: 'set null' }),
  voidReason: text('void_reason'),
}, (t) => ({
  eventIdx: index('event_withdrawals_event_idx').on(t.eventId, t.paidAt),
  amountPositive: check('event_withdrawals_amount_positive', sql`${t.amount} > 0`),
}));

// ==========================================
// ELECTION APP TABLES 
// ==========================================
export const elections = pgTable('elections', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  adminId: text('admin_id').references(() => user.id, { onDelete: 'cascade' }).notNull(),
  tag: text('tag').notNull(),
  // Custom domain/subdomain that an admin has pointed at this election
  // (e.g. via a CNAME) so voters can reach it without the default
  // /vote/election?page= path. SMS/email broadcasts link here when set.
  aliasUrl: text('alias_url'),
  title: text('title').notNull(),
  description: text('description').notNull(),
  startAt: timestamp('start_at', { mode: 'date', withTimezone: true }),
  endAt: timestamp('end_at', { mode: 'date', withTimezone: true }),
  imageUrl: text('image_url'),
  billVoters: integer('bill_voters'),
  billAmount: doublePrecision('bill_amount'),
  billPaid: boolean('bill_paid').default(false).notNull(),
  // Organization/customer name to print on invoices and receipts -- distinct
  // from the admin's own account name, since the paying entity is often not
  // the person who set the election up.
  billTo: text('bill_to'),
  authMode: text('auth_mode'), 
  status: text('status').default('staged').notNull(), 
  autoStop: boolean('auto_stop').default(false).notNull(),
  autoSync: boolean('auto_sync').default(false).notNull(),
  makePublic: boolean('make_public').default(false).notNull(),
  publicToken: text('public_token'),
  showFeed: boolean('show_feed').default(false).notNull(),
  isActive: boolean('is_active').default(false).notNull(),
  // Custom labels for the username/password inputs shown on the voter login
  // page (/vote/election) when authMode is 'credential'.
  placeholder: jsonb('placeholder').$type<{ username: string; password: string }>()
    .default({ username: 'Username', password: 'Password' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  // Every voter-facing page resolves the election by tag.
  tagIdx: index('elections_tag_idx').on(t.tag),
  // Allowed moves between these: lib/election-phase.ts (statusChangeProblem).
  statusValues: check('elections_status_values', sql`${t.status} in ('staged', 'started', 'ended')`),
  adminIdx: index('elections_admin_id_idx').on(t.adminId),
}));

export const positions = pgTable('positions', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  electionId: uuid('election_id').references(() => elections.id, { onDelete: 'cascade' }).notNull(),
  title: text('title').notNull(),
  order: integer('order'),
  slots: integer('slots').default(1).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  electionIdx: index('positions_election_id_idx').on(t.electionId),
}));

export const candidates = pgTable('candidates', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  positionId: uuid('position_id').references(() => positions.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  teaser: text('teaser'),
  order: integer('order'),
  imageUrl: text('image_url'),
  isActive: boolean('is_active').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  positionIdx: index('candidates_position_id_idx').on(t.positionId),
}));

export const voters = pgTable('voters', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  electionId: uuid('election_id').references(() => elections.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(), 
  username: varchar('username', { length: 50 }).notNull(), 
  phoneNumber: text('phone_number').notNull(),
  email: text('email').notNull(),
  voteIp: text('vote_ip'),
  // Legacy plaintext token. NULL once a row is converted to token_hash +
  // token_enc (src/server/voter-token.ts, src/scripts/encrypt-voter-tokens.ts).
  inviteToken: varchar('invite_token', { length: 64 }).unique(),
  // HMAC-SHA256 of the token: login lookups + global uniqueness.
  tokenHash: text('token_hash').unique(),
  // AES-256-GCM encrypted token, for admin display / invite SMS / USSD.
  tokenEnc: text('token_enc'),
  isVerified: boolean('is_verified').default(false).notNull(),
  hasVoted: boolean('has_voted').default(false).notNull(),
  invitedAt: timestamp('invited_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  electionEmailUniq: unique().on(t.electionId, t.email),
  electionUsernameUniq: unique().on(t.electionId, t.username),
  // Matches verifyVoterFn's credential lookup, LOWER(REPLACE(username, ' ', '')),
  // which can't use the plain (election_id, username) unique index.
  loginIdx: index('voters_election_login_idx').on(t.electionId, sql`lower(replace(${t.username}, ' ', ''))`),
  // Turnout counts (hasVoted = true) and VOTED/PENDING filters.
  votedIdx: index('voters_election_has_voted_idx').on(t.electionId, t.hasVoted),
}));

export const electionVotes = pgTable('election_votes', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  electionId: uuid('election_id').references(() => elections.id, { onDelete: 'cascade' }).notNull(),
  positionId: uuid('position_id').references(() => positions.id, { onDelete: 'cascade' }).notNull(),
  candidateId: uuid('candidate_id').references(() => candidates.id, { onDelete: 'cascade' }),
  receiptSignature: text('receipt_signature').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  electionVotesPerfIdx: index('election_votes_lookup_idx').on(t.electionId, t.positionId),
  // Tally join (candidate_id = c.id AND position_id = c.position_id).
  candidateIdx: index('election_votes_candidate_idx').on(t.candidateId, t.positionId),
  // Per-position abstention counts (position_id = X AND candidate_id IS NULL).
  positionCandidateIdx: index('election_votes_position_candidate_idx').on(t.positionId, t.candidateId),
  // Live feed: latest votes for an election.
  electionCreatedIdx: index('election_votes_election_created_idx').on(t.electionId, t.createdAt),
}));



// ==========================================
// 1. BETTER & SYSTEM AUTH CORE RELATIONS
// ==========================================

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
  events: many(events),       // Admin owns many events
  elections: many(elections), // Admin owns many elections
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

// Optional: Kept for reference in case you reactivate the userProfiles table
// export const userProfilesRelations = relations(userProfiles, ({ one }) => ({
//   user: one(user, {
//     fields: [userProfiles.userId],
//     references: [user.id],
//   }),
// }));


// ==========================================
// 2. EVENTS APP RELATIONS
// ==========================================

export const eventsRelations = relations(events, ({ one, many }) => ({
  admin: one(user, {
    fields: [events.adminId],
    references: [user.id],
  }),
  categories: many(categories),
}));

export const categoriesRelations = relations(categories, ({ one, many }) => ({
  event: one(events, {
    fields: [categories.eventId],
    references: [events.id],
  }),
  contestants: many(contestants),
}));

export const contestantsRelations = relations(contestants, ({ one, many }) => ({
  category: one(categories, {
    fields: [contestants.categoryId],
    references: [categories.id],
  }),
  transactions: many(eventTransactions),
}));

export const eventWithdrawalsRelations = relations(eventWithdrawals, ({ one }) => ({
  event: one(events, {
    fields: [eventWithdrawals.eventId],
    references: [events.id],
  }),
}));

export const eventTransactionsRelations = relations(eventTransactions, ({ one }) => ({
  contestant: one(contestants, {
    fields: [eventTransactions.contestantId],
    references: [contestants.id],
  }),
}));


// ==========================================
// 3. ELECTION APP RELATIONS
// ==========================================

export const electionsRelations = relations(elections, ({ one, many }) => ({
  admin: one(user, {
    fields: [elections.adminId],
    references: [user.id],
  }),
  positions: many(positions),
  voters: many(voters),
  electionVotes: many(electionVotes),
}));

export const positionsRelations = relations(positions, ({ one, many }) => ({
  election: one(elections, {
    fields: [positions.electionId],
    references: [elections.id],
  }),
  candidates: many(candidates),
  electionVotes: many(electionVotes),
}));

export const candidatesRelations = relations(candidates, ({ one, many }) => ({
  position: one(positions, {
    fields: [candidates.positionId],
    references: [positions.id],
  }),
  electionVotes: many(electionVotes),
}));

export const votersRelations = relations(voters, ({ one }) => ({
  election: one(elections, {
    fields: [voters.electionId],
    references: [elections.id],
  }),
}));

export const electionVotesRelations = relations(electionVotes, ({ one }) => ({
  election: one(elections, {
    fields: [electionVotes.electionId],
    references: [elections.id],
  }),
  position: one(positions, {
    fields: [electionVotes.positionId],
    references: [positions.id],
  }),
  candidate: one(candidates, {
    fields: [electionVotes.candidateId],
    references: [candidates.id],
  }),
}));
