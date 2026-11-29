import { useEffect, useId, useRef, useState } from 'react'
import { pathOf } from '../../app/routes'
import markDark from '../../assets/brand/aegis-core-mark-dark.svg'
import { useI18n } from '../../i18n/useI18n'
import { Button, ButtonLink } from '../../ui/Button'
import { buttonClass } from '../../ui/buttonClass'
import { LanguageSwitch } from '../language/LanguageSwitch'
import { NAV_IDS } from './sections'

/** Delay before the word « aegis » turns into the mark; hover or focus shows the word again. */
const FLIP_AFTER_MS = 1400

/**
 * Landing header (#261): section links on the left, the logo in the middle, the language switch,
 * « Se connecter » and « S’inscrire » on the right. Below 1024 px the links move to an opaque sheet
 * under the header, opened by « Sections » and closed by Escape, by a link, or by the same button.
 */
export function LandingHeader() {
  const { m } = useI18n()
  const t = m.landing
  const [open, setOpen] = useState(false)
  const [flipped, setFlipped] = useState(false)
  const sheetId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)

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
          <div className="lp-head__language">
            <LanguageSwitch compact />
          </div>
          <ButtonLink to={pathOf('signIn')} variant="secondary" size="sm" className="lp-head__sign-in">
            {t.signIn}
          </ButtonLink>
          <a className={buttonClass({ size: 'sm' }, 'lp-head__sign-up')} href="#inscription">
            {t.signUp}
          </a>
        </div>
      </div>
      <div id={sheetId} className="lp-sheet" hidden={!open}>
        <div className="lp-wrap lp-sheet__body">
          <nav aria-label={t.sectionsNavLabel}>{links(() => setOpen(false))}</nav>
          <LanguageSwitch compact />
        </div>
      </div>
    </header>
  )
}
