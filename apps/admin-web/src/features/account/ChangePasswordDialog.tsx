import { useRef, useState, type FormEvent } from 'react'
import { useAuthGateway } from '../auth/AuthGatewayContext'
import { useSessionStore } from '../auth/session'
import { parseRetryAfterSeconds } from '../auth/signInOutcome'
import { useI18n } from '../../i18n/useI18n'
import { Alert } from '../../ui/Alert'
import { Button } from '../../ui/Button'
import { Dialog, DialogActions, DialogBody } from '../../ui/Dialog'
import { TextField } from '../../ui/FormField'
import { passwordChangeErrors, type PasswordChangeOutcome, outcomeOf } from './passwordChange'

/**
 * « Changer le mot de passe » (09 §10.7, ADR-020), from the account panel. One request per submission, never
 * replayed: after a lost answer the administrator signs in with the new password to find out. On 204 every session
 * of the account is revoked, this one too: the session ends and the sign-in page says why.
 */
export function ChangePasswordDialog({ open, onClose }: { readonly open: boolean; readonly onClose: () => void }) {
  const { m } = useI18n()
  const t = m.passwordChange
  const gateway = useAuthGateway()
  const session = useSessionStore()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<PasswordChangeOutcome | null>(null)
  const [fieldErrors, setFieldErrors] = useState<ReturnType<typeof passwordChangeErrors>>({})
  const inFlight = useRef(false)

  function reset() {
    setCurrent('')
    setNext('')
    setConfirm('')
    setOutcome(null)
    setFieldErrors({})
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    const errors = passwordChangeErrors(current, next, confirm)
    setFieldErrors(errors)
    setOutcome(null)
    if (Object.keys(errors).length > 0) return
    const token = session.getAccessToken()
    if (token === null) return
    inFlight.current = true
    setBusy(true)
    const result = await gateway.changePassword(token, { currentPassword: current, newPassword: next })
    inFlight.current = false
    setBusy(false)
    const mapped = outcomeOf(result, parseRetryAfterSeconds)
    if (mapped.kind === 'changed') {
      // The secrets leave memory with the dialog; the server already revoked this session (09 §10.7).
      reset()
      session.end('passwordChanged')
      return
    }
    if (mapped.kind === 'sessionEnded') {
      reset()
      session.end('sessionInvalid')
      return
    }
    if (mapped.kind === 'currentInvalid') setFieldErrors({ current: 'currentInvalid' })
    else if (mapped.kind === 'reused') setFieldErrors({ next: 'reused' })
    else if (mapped.kind === 'tooShort') setFieldErrors({ next: 'tooShort' })
    setOutcome(mapped)
  }

  const fieldText = t.fieldError
  const alert =
    outcome === null
      ? null
      : outcome.kind === 'rateLimited'
        ? { title: t.rateLimitedTitle, body: outcome.retryAfterSeconds === null ? t.rateLimitedBody : t.rateLimitedBodyIn({ seconds: outcome.retryAfterSeconds }) }
        : outcome.kind === 'unavailable'
          ? { title: t.unavailableTitle, body: t.unavailableBody }
          : outcome.kind === 'unreachable'
            ? { title: t.unreachableTitle, body: t.unreachableBody }
            : outcome.kind === 'failed'
              ? { title: t.failedTitle, body: t.failedBody }
              : null

  return (
    <Dialog
      open={open}
      title={t.title}
      description={<p>{t.description}</p>}
      busy={busy}
      onClose={() => {
        reset()
        onClose()
      }}
    >
      <form onSubmit={(event) => void submit(event)} noValidate>
        <DialogBody>
          {alert && (
            <Alert kind="error" icon="status-error" title={alert.title}>
              <p>{alert.body}</p>
            </Alert>
          )}
          <TextField
            label={t.current}
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            error={fieldErrors.current ? fieldText[fieldErrors.current] : null}
            data-autofocus
          />
          <TextField
            label={t.next}
            help={t.nextHelp}
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            error={fieldErrors.next ? fieldText[fieldErrors.next] : null}
          />
          <TextField
            label={t.confirm}
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            error={fieldErrors.confirm ? fieldText[fieldErrors.confirm] : null}
          />
        </DialogBody>
        <DialogActions>
          <Button
            variant="secondary"
            inert={busy}
            onClick={() => {
              if (busy) return
              reset()
              onClose()
            }}
          >
            {t.cancel}
          </Button>
          <Button type="submit" busy={busy}>
            {t.submit}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
