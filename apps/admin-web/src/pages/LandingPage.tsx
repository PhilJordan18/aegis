import { useEffect } from 'react'
import { AppPreview } from '../features/landing/AppPreview'
import { HowItWorks } from '../features/landing/HowItWorks'
import { JoinSection } from '../features/landing/JoinSection'
import { LandingHeader } from '../features/landing/LandingHeader'
import { SECTION_IDS } from '../features/landing/sections'
import { Tour } from '../features/landing/Tour'
import { LanguageSwitch } from '../features/language/LanguageSwitch'
import { useI18n } from '../i18n/useI18n'
import './landing.css'

const STATE_IDS = ['ready', 'blocked', 'unknown'] as const
/** Reason codes are the API's own words; they are shown as such, never translated. */
const STATE_REASONS = { ready: null, blocked: 'CALIBRATION_EXPIRED', unknown: 'NO_RECENT_READ' } as const
const LOG_IDS = ['bench', 'checkout', 'demo'] as const
/** Machine-readable dates of the progress log; the catalog holds how each language writes them. */
const LOG_DATES = { bench: '2026-09', checkout: '2026-11-25', demo: '2026-12-23' } as const
const LOG_NOW = 'checkout'

/**
 * Public landing, photoreal direction (#261): the hub tour plays the Blender render as the visitor
 * scrolls, then the app, readiness, the build log, a checkout step by step in 3D and the milestone sign-up. One dark look.
 */
export function LandingPage() {
  const { m } = useI18n()
  const t = m.landing

  // A reload on /#parcours: the page is rendered after the browser looked for the anchor, so look again,
  // and move focus there. Section ids are ASCII, so the raw hash is compared: decoding a malformed one
  // would throw and blank the page.
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (!(SECTION_IDS as readonly string[]).includes(id)) return
    const section = document.getElementById(id)
    section?.scrollIntoView()
    section?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="lp" data-theme="dark">
      <a className="lp-skip" href="#contenu">
        {m.shell.skipLink}
      </a>
      <LandingHeader />

      <main id="contenu" tabIndex={-1}>
        <Tour followHref="#inscription" />

        <section id="application" className="lp-sec lp-sec--app" aria-labelledby="titre-application" tabIndex={-1}>
          <div className="lp-wrap">
            <h2 id="titre-application" className="lp-h2">
              {t.app.title}
            </h2>
            <p className="lp-lead">{t.app.lead}</p>
            <AppPreview />
          </div>
        </section>

        <section id="readiness" className="lp-sec lp-sec--night" aria-labelledby="titre-readiness" tabIndex={-1}>
          <div className="lp-wrap">
            <h2 id="titre-readiness" className="lp-h2">
              {t.readiness.title}
            </h2>
            <p className="lp-lead">{t.readiness.lead}</p>
            <ul className="lp-states">
              {STATE_IDS.map((id) => {
                const state = t.readiness.states[id]
                const reason = STATE_REASONS[id]
                return (
                  <li key={id} className={`lp-state lp-state--${id}`}>
                    <span className="lp-state__word">{state.word}</span>
                    <div>
                      <span className="lp-state__who">{state.who}</span>
                      <p>{state.text}</p>
                    </div>
                    {reason ? <span className="lp-state__reason">{reason}</span> : <span />}
                  </li>
                )
              })}
            </ul>
          </div>
        </section>

        <section id="progres" className="lp-sec lp-sec--log" aria-labelledby="titre-progres" tabIndex={-1}>
          <div className="lp-wrap">
            <h2 id="titre-progres" className="lp-h2">
              {t.progress.title}
            </h2>
            <p className="lp-lead">{t.progress.lead}</p>
            <ol className="lp-log">
              {LOG_IDS.map((id) => {
                const entry = t.progress.entries[id]
                return (
                  <li key={id} className={id === LOG_NOW ? 'is-now' : undefined} aria-current={id === LOG_NOW ? 'step' : undefined}>
                    <time dateTime={LOG_DATES[id]}>{entry.date}</time>
                    <h3>{entry.title}</h3>
                    <p>{entry.text}</p>
                  </li>
                )
              })}
            </ol>
          </div>
        </section>

        <HowItWorks />
        <JoinSection />
      </main>

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot__row">
          <span>{t.footerMade}</span>
          <span>{t.footerRenders}</span>
          <span>{t.footerTechnician}</span>
          <LanguageSwitch compact />
        </div>
      </footer>
    </div>
  )
}
