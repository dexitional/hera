import { eq, sql } from 'drizzle-orm'
import { db } from '../db'
import { user } from '../db/schema'
import { clientInfo, recordActivity, type Actor } from './activity-log'

// Activity log entries for better-auth: sign-in/out, account changes, and the
// admin plugin's account actions. Called from the hooks in src/lib/auth.ts.

type Headers_ = Headers | null | undefined
type SessionLike = { user?: any; session?: any } | null | undefined

async function account(id: string | null | undefined): Promise<{ id: string; name: string; email: string } | undefined> {
  if (!id) return undefined
  const [u] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, id))
  return u
}

const labelOf = (u: { name?: string | null; email?: string | null } | undefined) =>
  u ? `${u.name ?? ''} (${u.email ?? ''})`.trim() : undefined

/** How a session was started, from the better-auth endpoint path. */
export function signInMethod(path: string | undefined): string {
  if (!path) return 'Signed in'
  if (path.startsWith('/callback') || path.startsWith('/oauth2/callback')) return 'Signed in with Google'
  if (path === '/sign-in/email') return 'Signed in with email and password'
  if (path === '/sign-up/email') return 'Signed in after signing up'
  if (path === '/verify-email') return 'Signed in by verifying their email'
  return 'Signed in'
}

const PROFILE_FIELDS: Record<string, string> = {
  name: 'name', image: 'photo', phone: 'phone', organization: 'organisation', jobTitle: 'job title', address: 'address',
}

/** "Updated their profile (name, phone)" from the fields sent to /update-user. */
export function profileSummary(body: any): string {
  const fields = Object.keys(body ?? {}).map((k) => PROFILE_FIELDS[k]).filter(Boolean)
  return fields.length ? `Updated their profile (${fields.join(', ')})` : 'Updated their profile'
}

const ENDPOINTS = new Set([
  '/sign-in/email', '/change-password', '/update-user', '/revoke-session', '/revoke-sessions', '/revoke-other-sessions',
  '/admin/ban-user', '/admin/unban-user', '/admin/set-role', '/admin/update-user', '/admin/stop-impersonating',
])

export const authActivity = {
  logsPath: (path: string) => ENDPOINTS.has(path),

  async sessionCreated(session: any, path: string | undefined) {
    const net = { ipAddress: session?.ipAddress ?? null, userAgent: session?.userAgent ?? null }
    if (session?.impersonatedBy) {
      const [admin, target] = await Promise.all([account(session.impersonatedBy), account(session.userId)])
      await recordActivity({
        actor: admin ?? { id: session.impersonatedBy }, action: 'user.impersonate', category: 'users',
        summary: `Signed in as "${labelOf(target) ?? session.userId}" (impersonation)`,
        target: { type: 'user', id: session.userId, label: labelOf(target) }, ...net,
      })
      return
    }
    await recordActivity({ actor: await account(session?.userId), action: 'auth.sign_in', category: 'auth', summary: signInMethod(path), meta: path ? { via: path } : undefined, ...net })
  },

  async signedOut(current: SessionLike, headers: Headers_) {
    const u = current?.user
    if (!u?.id) return
    await recordActivity({ actor: u, action: 'auth.sign_out', category: 'auth', summary: 'Signed out', ...clientInfo(headers) })
  },

  async userCreated(created: any, path: string | undefined, adminSession: SessionLike, headers: Headers_) {
    const net = clientInfo(headers)
    if (path === '/admin/create-user' && adminSession?.user?.id) {
      await recordActivity({
        actor: adminSession.user, action: 'user.create', category: 'users',
        summary: `Created the account of "${labelOf(created)}" (${created?.role ?? 'user'})`,
        target: { type: 'user', id: created?.id, label: labelOf(created) }, ...net,
      })
      return
    }
    const via = path?.startsWith('/callback') || path?.startsWith('/oauth2') ? 'with Google' : path === '/sign-up/email' ? 'with email and password' : ''
    await recordActivity({ actor: created, action: 'account.created', category: 'account', summary: `Signed up ${via}`.trim(), ...net })
  },

  async userDeleted(deleted: any, session: SessionLike, headers: Headers_) {
    const actor: Actor = session?.user?.id && session.user.id !== deleted?.id ? session.user : null
    await recordActivity({
      actor, action: 'user.delete', category: 'users',
      summary: actor ? `Deleted the account of "${labelOf(deleted)}"` : `Account "${labelOf(deleted)}" was deleted`,
      target: { type: 'user', id: deleted?.id, label: labelOf(deleted) }, ...clientInfo(headers),
    })
  },

  async emailVerified(updated: any, headers: Headers_) {
    await recordActivity({ actor: updated, action: 'account.email_verified', category: 'account', summary: 'Verified their email address', ...clientInfo(headers) })
  },

  async passwordReset(userId: string, headers: Headers_) {
    await recordActivity({ actor: await account(userId), action: 'account.password_reset', category: 'account', summary: 'Reset their password with an emailed link', ...clientInfo(headers) })
  },

  /** After a logged endpoint (see ENDPOINTS) has run. */
  async afterEndpoint({ path, body, failed, session, headers }: { path: string; body: any; failed: boolean; session: SessionLike; headers: Headers }) {
    try {
      const net = clientInfo(headers)
      const me = session?.user

      if (path === '/sign-in/email') {
        if (!failed) return // the new session is logged by sessionCreated
        const email = String(body?.email ?? '').trim().toLowerCase()
        if (!email) return
        const [target] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(sql`lower(${user.email})`, email))
        if (!target) return // unknown addresses aren't anyone's activity
        await recordActivity({
          actor: null, action: 'auth.sign_in_failed', category: 'auth',
          summary: `Failed sign-in attempt (wrong password or blocked) for "${target.email}"`,
          target: { type: 'user', id: target.id, label: labelOf(target) }, ...net,
        })
        return
      }
      if (failed || !me?.id) return

      switch (path) {
        case '/change-password':
          return await recordActivity({ actor: me, action: 'account.password_change', category: 'account', summary: `Changed their password${body?.revokeOtherSessions ? ' and signed out other devices' : ''}`, ...net })
        case '/update-user':
          return await recordActivity({ actor: me, action: 'account.profile_update', category: 'account', summary: profileSummary(body), ...net })
        case '/revoke-session':
          return await recordActivity({ actor: me, action: 'auth.revoke_session', category: 'auth', summary: 'Signed out one of their devices', ...net })
        case '/revoke-sessions':
          return await recordActivity({ actor: me, action: 'auth.revoke_sessions', category: 'auth', summary: 'Signed out all their devices', ...net })
        case '/revoke-other-sessions':
          return await recordActivity({ actor: me, action: 'auth.revoke_other_sessions', category: 'auth', summary: 'Signed out all their other devices', ...net })
        case '/admin/stop-impersonating': {
          const admin = await account(session?.session?.impersonatedBy)
          return await recordActivity({
            actor: admin ?? me, action: 'user.impersonate_stop', category: 'users',
            summary: `Stopped signing in as "${labelOf(me)}"`, target: { type: 'user', id: me.id, label: labelOf(me) }, ...net,
          })
        }
      }

      // Super admin actions on another account.
      const target = await account(String(body?.userId ?? ''))
      if (!target) return
      const t = { type: 'user', id: target.id, label: labelOf(target) }
      const who = `"${labelOf(target)}"`
      const reason = String(body?.banReason ?? '').trim().slice(0, 200)
      const summary =
        path === '/admin/ban-user' ? `Disabled the account of ${who}${reason ? ` (reason: ${reason})` : ''}`
        : path === '/admin/unban-user' ? `Re-enabled the account of ${who}`
        : path === '/admin/set-role' ? `Changed the role of ${who} to ${String(body?.role ?? '')}`
        : path === '/admin/update-user' ? `Updated the account details of ${who}`
        : null
      if (summary) await recordActivity({ actor: me, action: `user.${path.slice('/admin/'.length).replace(/-/g, '_')}`, category: 'users', summary, target: t, ...net })
    } catch (err) {
      console.error('[ACTIVITY] auth hook failed for', path, err)
    }
  },
}
