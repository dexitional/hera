import { signOut } from '#/lib/auth-client'
import { MAIN_NAV, SECONDARY_NAV, navFor } from '#/components/admin/shell/nav'
import { Link } from '@tanstack/react-router'
import { ChevronDown, LoaderCircle, LogOut } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'

// Signed-in account control for the public site header: a round avatar with a
// dropdown of dashboard shortcuts (the same items as the admin sidebar, so
// super-admin-only sections show only for super admins) and sign out.

type SessionUser = { name?: string | null; email?: string | null; image?: string | null; role?: string | null }

const roleLabel = (role?: string | null) => (role === 'super' ? 'Super admin' : 'Organiser')

function initials(user: SessionUser) {
  const source = (user.name || user.email || '?').trim()
  const parts = source.split(/[\s@._-]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export function Avatar({ user, size = 'md' }: { user: SessionUser; size?: 'md' | 'lg' }) {
  const box = size === 'lg' ? 'size-[2.75rem] text-sm' : 'size-[2.25rem] text-xs'
  return user.image ? (
    <img src={user.image} alt="" referrerPolicy="no-referrer" className={`${box} shrink-0 rounded-full object-cover ring-2 ring-white/15`} />
  ) : (
    <span aria-hidden className={`${box} [display:flex] shrink-0 items-center justify-center rounded-full bg-linear-to-br from-purple-500 to-emerald-500 font-bold text-white ring-2 ring-white/15`}>
      {initials(user)}
    </span>
  )
}

function useSignOut() {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      // The header only renders on public pages, so staying put is safe.
      await signOut({ fetchOptions: { onSuccess: () => window.location.reload() } })
    } finally {
      setBusy(false)
    }
  }
  return { busy, run }
}

/** Desktop: avatar button with a dropdown menu. */
export function AccountMenu({ user }: { user: SessionUser }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const items = [...navFor(MAIN_NAV, user.role === 'super'), ...SECONDARY_NAV]
  const { busy, run } = useSignOut()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus() } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    // Focus the first item so the menu works from the keyboard.
    requestAnimationFrame(() => menuRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus())
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  // Arrow keys move between items; Home/End jump to the ends.
  const onMenuKey = (e: ReactKeyboardEvent) => {
    const all = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])]
    const i = all.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (i + 1) % all.length : e.key === 'ArrowUp' ? (i - 1 + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1
    if (next < 0) return
    e.preventDefault()
    all[next]?.focus()
  }

  return (
    <div ref={ref} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account menu for ${user.name || user.email}`}
        className={`group [display:flex] h-[2.75rem] items-center gap-1.5 rounded-full border-2 border-purple-500 bg-purple-500 py-0 pl-[0.125rem] pr-2.5 transition-colors hover:border-purple-400 hover:bg-purple-400 ${open ? 'border-purple-400 bg-purple-400' : ''}`}
      >
        <Avatar user={user} />
        <ChevronDown className={`h-4 w-4 text-zinc-900 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} strokeWidth={2.5} />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Account"
          onKeyDown={onMenuKey}
          className="absolute right-0 top-full z-50 mt-3 w-[18rem] origin-top-right overflow-hidden rounded-2xl bg-[#0c1d33] shadow-2xl shadow-black/50 ring-1 ring-white/10 animate-in fade-in zoom-in-95 slide-in-from-top-1 duration-150"
        >
          <div className="[display:flex] items-center gap-3 bg-linear-to-br from-purple-600/20 via-transparent to-emerald-500/10 px-4 py-4">
            <Avatar user={user} size="lg" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{user.name || 'Your account'}</p>
              <p className="truncate text-xs text-white/50">{user.email}</p>
              <span className="mt-1.5 inline-block rounded-full bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-purple-300 ring-1 ring-purple-400/25">
                {roleLabel(user.role)}
              </span>
            </div>
          </div>

          <div className="border-t border-white/10 p-1.5">
            <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-white/35">Quick navigation</p>
            {items.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                role="menuitem"
                tabIndex={-1}
                onClick={() => setOpen(false)}
                className="[display:flex] items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-white/80 outline-none transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:bg-white/[0.08] focus-visible:text-white"
              >
                <item.icon className="h-4 w-4 shrink-0 text-purple-300" />
                {item.label}
              </Link>
            ))}
          </div>

          <div className="border-t border-white/10 p-1.5">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={busy}
              onClick={run}
              className="[display:flex] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm font-medium text-rose-300 outline-none transition-colors hover:bg-rose-500/10 focus-visible:bg-rose-500/10 disabled:opacity-60"
            >
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
              {busy ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Mobile menu: account card, shortcuts in a grid, and sign out. */
export function AccountPanel({ user, onNavigate }: { user: SessionUser; onNavigate: () => void }) {
  const items = [...navFor(MAIN_NAV, user.role === 'super'), ...SECONDARY_NAV]
  const { busy, run } = useSignOut()
  return (
    <div className="rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/10">
      <div className="[display:flex] items-center gap-3 px-1 pb-3">
        <Avatar user={user} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">{user.name || 'Your account'}</p>
          <p className="truncate text-xs text-white/50">{user.email}</p>
        </div>
        <span className="shrink-0 rounded-full bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-purple-300 ring-1 ring-purple-400/25">
          {roleLabel(user.role)}
        </span>
      </div>
      <nav aria-label="Dashboard shortcuts" className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-1.5">
        {items.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className="[display:flex] items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2.5 text-sm text-white/80 ring-1 ring-white/5 transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <item.icon className="h-4 w-4 shrink-0 text-purple-300" />
            <span className="truncate">{item.label}</span>
          </Link>
        ))}
      </nav>
      <button
        type="button"
        disabled={busy}
        onClick={run}
        className="mt-3 [display:flex] w-full items-center justify-center gap-2 rounded-xl bg-rose-500/10 px-3 py-2.5 text-sm font-semibold text-rose-300 ring-1 ring-rose-400/20 transition-colors hover:bg-rose-500/15 disabled:opacity-60"
      >
        {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
        {busy ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  )
}
