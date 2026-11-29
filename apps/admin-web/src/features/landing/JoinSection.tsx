import { useId, useState, type FormEvent } from 'react'
import { useI18n } from '../../i18n/useI18n'

/** Where sign-ups go, set at build time. Nothing in Aegis receives them yet, so without it the form stays closed. */
const SIGNUP_URL = import.meta.env.VITE_LANDING_SIGNUP_URL
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

type Status = 'idle' | 'invalid' | 'sending' | 'done' | 'failed'

/** Milestone e-mail sign-up (#261). Posts `{ email }` as JSON to VITE_LANDING_SIGNUP_URL. */
export function JoinSection() {
  const { m } = useI18n()
  const t = m.landing.join
  const [status, setStatus] = useState<Status>('idle')
  const inputId = useId()
  const messageId = useId()
  const closed = !SIGNUP_URL

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const email = String(new FormData(form).get('email') ?? '').trim()
    if (!EMAIL.test(email) || email.length > 254) {
      setStatus('invalid')
      form.querySelector('input')?.focus()
      return
    }
    setStatus('sending')
    try {
      const response = await fetch(SIGNUP_URL as string, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) })
      if (!response.ok) throw new Error(String(response.status))
      setStatus('done')
      form.reset()
    } catch {
      setStatus('failed')
    }
  }

  const message = closed ? t.closed : { idle: '', invalid: t.invalid, sending: t.sending, done: t.done, failed: t.failed }[status]
  return (
    <section id="inscription" className="lp-sec lp-join" aria-labelledby="titre-inscription" tabIndex={-1}>
      <div className="lp-wrap lp-join__grid">
        <div>
          <h2 id="titre-inscription" className="lp-h2">
            {t.title} <span className="lp-tour__accent">{t.titleAccent}</span>
          </h2>
          <p className="lp-lead">{t.lead}</p>
        </div>
        <form className="lp-join__form" noValidate onSubmit={onSubmit}>
          <label htmlFor={inputId}>{t.label}</label>
          <div className="lp-join__field">
            <input
              id={inputId}
              name="email"
              type="email"
              autoComplete="email"
              placeholder={t.placeholder}
              required
              disabled={closed}
              aria-invalid={status === 'invalid' || undefined}
              aria-describedby={messageId}
            />
            <button className="ag-btn ag-btn--primary" type="submit" disabled={closed || status === 'sending'}>
              {t.submit}
            </button>
          </div>
          <p id={messageId} className={closed ? 'lp-join__msg is-closed' : status === 'invalid' || status === 'failed' ? 'lp-join__msg is-error' : 'lp-join__msg'} role="status">
            {message}
          </p>
          <p className="lp-join__fine">{t.fine}</p>
        </form>
      </div>
    </section>
  )
}
