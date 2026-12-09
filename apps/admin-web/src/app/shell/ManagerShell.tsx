import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Alert } from '../../ui/Alert'
import { Button } from '../../ui/Button'
import { useSession } from '../../features/auth/session'
import type { UserProfile } from '../../features/auth/contract'
import type { PageHelpState } from '../../features/pageTools/usePageHelp'
import { useI18n } from '../../i18n/useI18n'
import { Icon } from '../../ui/Icon'
import { Link } from '../Link'
import { AccountPanel } from './AccountPanel'
import { BarBrand } from './BarBrand'
import { CountMark } from './CountMark'
import { GROUPS, entryPath, sectionOf } from './navigation'
import { useSectionBadges } from './sectionBadges'
import './shell.css'

interface ShellProps {
  readonly currentPath: string
  readonly profile: UserProfile
  readonly onSignOut: () => void
  /** The page's help: the « Aide » button of the bar opens it under the page title. */
  readonly help?: PageHelpState
  readonly children: ReactNode
}

function initials(displayName: string, upperCase: (value: string) => string): string {
  return displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => upperCase(part[0] ?? ''))
    .join('')
}

/**
 * Manager V3 frame (#266, board « Aujourd'hui »): one bar with the logo (to Today), the three entries and, on the
 * right, the page help and the avatar that opens the account panel. The ambient layer sits behind everything; the
 * main column is the scroll container (#249), so the bar stays in view.
 */
export function ManagerShell({ currentPath, profile, onSignOut, help, children }: ShellProps) {
  const { m } = useI18n()
  const session = useSession()
  const signOutState = session.status === 'authenticated' ? session.signOut : 'idle'
  return (
    <div className="ag-shell">
      <div className="ag-ambient" aria-hidden="true" />
      <a className="ag-skip" href="#contenu">
        {m.shell.skipLink}
      </a>
      <header className="ag-bar">
        <BarBrand />
        <GroupNav key={currentPath} currentPath={currentPath} />
        <div className="ag-bar__end">
          {help && (
            <button
              type="button"
              className="ag-bar__icon"
              aria-label={m.bar.help}
              aria-expanded={help.open}
              aria-controls={help.panelId}
              onClick={help.toggle}
            >
              <Icon name="help" />
            </button>
          )}
          <AccountMenu profile={profile} onSignOut={onSignOut} />
        </div>
      </header>
      <div className="ag-shell__main">
        <div className="ag-shell__content ag-page-enter" key={currentPath}>
          {/* Sign-out is a server revocation (ADR-016): until it is confirmed the session stays open, and says so. */}
          {signOutState === 'pending' && (
            <p className="ag-sr-only" role="status">
              {m.session.signingOut}
            </p>
          )}
          {signOutState === 'failed' && (
            <div className="ag-shell__notice">
              <Alert kind="error" icon="status-error" title={m.session.signOutFailedTitle}>
                <Button variant="secondary" size="sm" onClick={onSignOut}>
                  {m.session.signOutRetry}
                </Button>
              </Alert>
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  )
}

/**
 * The three entries. Under 560 px (board « Tiroir de navigation ») they move behind a menu button and open as a glass
 * drawer under the bar, over a dimmed page; the button, Escape, a tap outside or choosing an entry closes it (the
 * component is keyed by the path, so a new page starts closed). While open it is modal: the rest is inert and Tab
 * wraps. Above 560 px the button is not rendered visible.
 */
function GroupNav({ currentPath }: { readonly currentPath: string }) {
  const { m } = useI18n()
  const badges = useSectionBadges()
  const current = sectionOf(currentPath)?.group.id
  const [open, setOpen] = useState(false)
  const navId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const navRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!open) return
    const button = buttonRef.current
    const nav = navRef.current
    // The open drawer is modal (QA #268): everything but the menu button and the entries is inert, and Tab wraps
    // between them instead of reaching the dimmed page or leaving for the browser chrome.
    const shell = button?.closest('.ag-shell')
    const outside = shell
      ? [...shell.querySelectorAll<HTMLElement>(':scope > :not(.ag-bar):not(.ag-ambient), :scope > .ag-bar > *')].filter(
          (element) => element !== button && element !== nav && !element.classList.contains('ag-drawer-scrim'),
        )
      : []
    for (const element of outside) element.inert = true
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        setOpen(false)
        button?.focus()
        return
      }
      if (event.key !== 'Tab' || !button || !nav) return
      const loop = [button, ...nav.querySelectorAll<HTMLElement>('a[href]')]
      const index = loop.indexOf(document.activeElement as HTMLElement)
      const next = index === -1 ? 0 : (index + (event.shiftKey ? -1 : 1) + loop.length) % loop.length
      event.preventDefault()
      loop[next]?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      for (const element of outside) element.inert = false
    }
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="ag-bar__icon ag-bar__menu"
        aria-label={open ? m.bar.closeMenu : m.bar.openMenu}
        aria-expanded={open}
        aria-controls={navId}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={open ? 'close' : 'menu'} />
      </button>
      {open && <div className="ag-drawer-scrim" aria-hidden="true" onClick={() => setOpen(false)} />}
      <nav ref={navRef} id={navId} className={`ag-nav3${open ? ' ag-nav3--open' : ''}`} aria-label={m.shell.sectionsLabel}>
        {GROUPS.map((group) => (
          <Link
            key={group.id}
            className="ag-nav3__pill"
            to={entryPath(group)}
            onClick={() => setOpen(false)}
            // The entry marks where the page is; the sub-tab inside the page marks the page itself.
            aria-current={group.id === current ? (group.sections.length === 1 ? 'page' : 'true') : undefined}
            aria-label={group.id === 'activity' && badges.activity.speech !== '' ? `${m.bar.groups.activity}${badges.activity.speech}` : undefined}
          >
            {m.bar.groups[group.id]}
            {group.id === 'activity' && <CountMark badge={badges.activity.badge} tone="anomaly" />}
          </Link>
        ))}
      </nav>
    </>
  )
}

/**
 * Disclosure, not role="menu": Tab moves through it, Escape and an outside click close it and give focus back to the
 * avatar (handoff §6). The panel shows the account, or the Display settings in its place.
 */
function AccountMenu({ profile, onSignOut }: { readonly profile: UserProfile; readonly onSignOut: () => void }) {
  const { m, format } = useI18n()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      // A modal dialog opened from the panel (password) lives inside it, but its backdrop does not count as outside.
      const target = event.target as Element
      if (!containerRef.current?.contains(target) && !target.closest?.('dialog')) setOpen(false)
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const active = document.activeElement
      // Escape inside a modal dialog closes the dialog only.
      if (!containerRef.current?.contains(active) || active?.closest('dialog')) return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const close = () => {
    setOpen(false)
    buttonRef.current?.focus()
  }
  const mark = initials(profile.displayName, format.upperCase)

  return (
    <div className="ag-account" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        className="ag-avatar-btn"
        aria-label={m.bar.account({ name: profile.displayName })}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <span aria-hidden="true">{mark}</span>
      </button>
      <AccountPanel
        id={panelId}
        open={open}
        profile={profile}
        initials={mark}
        onClose={close}
        onSignOut={() => {
          // The result, or its error, appears in the page: leave the panel and keep focus on the avatar.
          close()
          onSignOut()
        }}
      />
    </div>
  )
}
