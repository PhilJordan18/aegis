import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import { Link } from '../../app/Link'
import { useRouter } from '../../app/router'
import { pathOf } from '../../app/routes'
import markDark from '../../assets/brand/aegis-core-mark-dark.svg'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { buttonClass } from '../../ui/buttonClass'
import { Icon } from '../../ui/Icon'
import { useSession } from '../auth/session'
import { LanguagePill } from '../language/LanguagePill'
import { useMediaQuery } from './useMediaQuery'
import { NAV_IDS } from './sections'

/** Delay before the word « aegis » turns into the mark; hover or focus shows the word again. */
const FLIP_AFTER_MS = 1400

/**
 * Landing header (#261): section links on the left, the logo in the middle, the language switch,
 * « Se connecter » and « S’inscrire » on the right. Below 1024 px the links move to an opaque sheet
 * under the header, opened by « Sections » and closed by Escape, by a link, or by the same button.
 * V3 (#266, boards « Landing », « Landing · états », « Landing · téléphone »): the language is the glass FR | EN pill
 * (below 768 px, one round button that switches), « Se connecter » the V3 pill (below 768 px, without its arrow).
 */
export function LandingHeader() {
  const { m } = useI18n()
  const t = m.landing
  const [open, setOpen] = useState(false)
  const [flipped, setFlipped] = useState(false)
  const sheetId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const phone = useMediaQuery('(max-width: 767px)')

  useEffect(() => {
    const timer = window.setTimeout(() => setFlipped(true), FLIP_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  const links = (onNavigate?: () => void) =>
    NAV_IDS.map((id) => (
      <a key={id} href={`#${id}`} onClick={onNavigate}>
        {t.nav[id]}
      </a>
    ))

  return (
    <header className="lp-head">
      <div className="lp-wrap lp-head__bar">
        <div className="lp-head__start">
          <nav className="lp-head__nav" aria-label={t.sectionsNavLabel}>
            {links()}
          </nav>
          <Button
            ref={buttonRef}
            variant="secondary"
            size="sm"
            className="lp-head__menu"
            aria-expanded={open}
            aria-controls={sheetId}
            onClick={() => setOpen((value) => !value)}
          >
            {t.sectionsMenu}
          </Button>
        </div>
        <a className={flipped ? 'lp-logo is-flipped' : 'lp-logo'} href="#produit" aria-label={t.logoLabel}>
          <span className="lp-logo__word" aria-hidden="true">
            aegis
          </span>
          <img className="lp-logo__mark" src={markDark} alt="" width="30" height="30" />
        </a>
        <div className="lp-head__tools">
          <LanguagePill className="lp-head__language" round={phone} />
          <SignInLink label={t.signIn} arrow={!phone} />
        </div>
      </div>
      <div id={sheetId} className="lp-sheet" hidden={!open}>
        <div className="lp-wrap lp-sheet__body">
          <nav aria-label={t.sectionsNavLabel}>{links(() => setOpen(false))}</nav>
        </div>
      </div>
    </header>
  )
}

/**
 * « Se connecter »: with a session already open it leads straight to the Manager (#266: no password asked). While the
 * session is still being restored from the cookie (a new tab), a click waits for the answer in the busy state of the
 * board « Ouverture de la page », then opens the Manager or the sign-in page. One wait at a time.
 */
function SignInLink({ label, arrow }: { readonly label: string; readonly arrow: boolean }) {
  const session = useSession()
  const router = useRouter()
  const [waiting, setWaiting] = useState(false)
  const target = session.status === 'authenticated' ? pathOf('overview') : pathOf('signIn')

  useEffect(() => {
    if (!waiting || session.status === 'restoring') return
    router.navigate(session.status === 'authenticated' ? pathOf('overview') : pathOf('signIn'))
  }, [waiting, session.status, router])

  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (waiting) {
      event.preventDefault()
      return
    }
    if (session.status === 'restoring') {
      event.preventDefault()
      setWaiting(true)
    }
  }

  return (
    <Link
      to={target}
      className={buttonClass({ variant: 'primary', size: 'sm' }, waiting ? 'lp-head__sign-in is-busy' : 'lp-head__sign-in')}
      aria-busy={waiting || undefined}
      onClick={onClick}
    >
      {label}
      {arrow && <Icon name="arrow" />}
    </Link>
  )
}
