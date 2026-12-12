import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useIdempotencyKey } from '../../api/idempotency'
import { queryKeys } from '../../api/queryKeys'
import { useRouter } from '../../app/router'
import { useI18n } from '../../i18n/useI18n'
import { Alert } from '../../ui/Alert'
import { Button } from '../../ui/Button'
import { Dialog, DialogActions, DialogBody } from '../../ui/Dialog'
import { TextAreaField, TextField } from '../../ui/FormField'
import { countGraphemes } from '../anomalies/noteLength'
import { authorizedCommand } from '../auth/authorizedRequest'
import { useSessionStore } from '../auth/session'
import { transactionHref } from '../transactions/transactionHref'
import { useLockerGateway } from './LockerGatewayContext'
import { classifyManagerOpenFailure, REASON_MAX, REASON_MIN, type ManagerOpenFailure } from './managerOpen'

interface Target {
  readonly lockerId: string
  readonly lockerCode: string
  readonly compartmentId: string
  readonly compartmentCode: string
  /** The asset placed in the compartment as this screen knows it: a code, null for an empty cell, undefined when unknown. */
  readonly assetCode?: string | null
}

/**
 * « Ouvrir à distance » for one compartment (ADR-021): the button and its dialog. One dialog instance per opening (a new
 * `key`), so the reason, the password and the `Idempotency-Key` start fresh; it stays mounted once closed so focus
 * returns to the button.
 */
export function ManagerOpenAction(target: Target) {
  const t = useI18n().m.managerOpen
  const [dialog, setDialog] = useState<{ readonly session: number; readonly open: boolean } | null>(null)
  const sessions = useRef(0)
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setDialog({ session: ++sessions.current, open: true })}>
        {/* The visible words start the accessible name (WCAG 2.5.3). */}
        <span aria-hidden="true">{t.action}</span>
        <span className="ag-sr-only">{t.actionFor({ cell: target.compartmentCode })}</span>
      </Button>
      {dialog !== null && <ManagerOpenDialog key={dialog.session} open={dialog.open} target={target} onClose={() => setDialog({ ...dialog, open: false })} />}
    </>
  )
}

type FieldErrors = { readonly reason?: string; readonly password?: string }

/**
 * The confirmation of 09 §16.3: a reason and the current password, one `Idempotency-Key` per intent. No local verdict:
 * a 202 is not an opening, so the Manager is taken to the operation's dossier, which follows it (ADR-006) until the
 * locker confirms it or reports an anomaly.
 */
export function ManagerOpenDialog({ open, target, onClose }: { readonly open: boolean; readonly target: Target; readonly onClose: () => void }) {
  const i18n = useI18n()
  const t = i18n.m.managerOpen
  const gateway = useLockerGateway()
  const session = useSessionStore()
  const client = useQueryClient()
  const router = useRouter()
  const idempotency = useIdempotencyKey()
  const [reason, setReason] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [failure, setFailure] = useState<ManagerOpenFailure | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const alertRef = useRef<HTMLDivElement>(null)
  const length = countGraphemes(reason.trim(), i18n.locale)
  // The dialog stays mounted once closed (focus return): drop the password and the key derived from it.
  const close = () => {
    setPassword('')
    idempotency.reset()
    onClose()
  }

  // Once the feedback is rendered: the first invalid field, or the alert.
  useEffect(() => {
    if (fieldErrors.reason !== undefined || fieldErrors.password !== undefined) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
    else if (failure !== null) alertRef.current?.focus()
  }, [fieldErrors, failure])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const errors: FieldErrors = {
      ...(length < REASON_MIN ? { reason: t.errorReasonShort } : length > REASON_MAX ? { reason: t.errorReasonLong } : {}),
      ...(password === '' ? { password: t.errorPasswordEmpty } : {}),
    }
    setFailure(null)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return
    const body = { reason: reason.trim(), currentPassword: password }
    // The same reason and password are the same intent: a retry after a lost answer reuses the key (09 §20.1).
    const idempotencyKey = idempotency.keyFor({ ...target, ...body })
    setBusy(true)
    try {
      const operation = await authorizedCommand(session, (token) => gateway.openCompartment(token, target.lockerId, target.compartmentId, body, idempotencyKey))
      // The dossier starts from the server's answer, then follows the operation by its own reads.
      client.setQueryData(queryKeys.transactions.operation(operation.id), { kind: 'operations', item: operation })
      void client.invalidateQueries({ queryKey: queryKeys.transactions.operationLists })
      setPassword('')
      onClose()
      router.navigate(transactionHref({ view: 'operations', selectedId: operation.id }))
    } catch (error) {
      const mapped = classifyManagerOpenFailure(error)
      if (mapped.kind === 'passwordInvalid') setFieldErrors({ password: t.errorPasswordInvalid })
      else if (mapped.kind === 'invalidReason') setFieldErrors({ reason: t.errorReasonRefused })
      else if (mapped.kind !== 'ended') setFailure(mapped)
      setBusy(false)
    }
  }

  const alert = failure === null ? null : alertContent(failure, t)
  const finished = alert !== null && !alert.retryable

  return (
    <Dialog
      open={open}
      role="alertdialog"
      title={t.title({ cell: target.compartmentCode })}
      description={
        <>
          <p>
            {t.where({ locker: target.lockerCode, cell: target.compartmentCode })}
            {target.assetCode !== undefined && <> · {target.assetCode === null ? t.emptyCell : t.placedAsset({ code: target.assetCode })}</>}
          </p>
          <p>{t.consequence}</p>
        </>
      }
      busy={busy}
      onClose={close}
    >
      <form ref={formRef} noValidate className="ag-dialog__form" onSubmit={(event) => void submit(event)}>
        <DialogBody>
          <div className="ag-sr-only" role="status">
            {busy ? t.sending : ''}
          </div>
          {alert !== null && (
            <div className="ag-dialog__alert" ref={alertRef} tabIndex={-1}>
              <Alert kind={alert.retryable ? 'warning' : 'error'} icon={alert.retryable ? 'status-offline' : 'status-error'} title={alert.title} code={alert.traceId ?? undefined} codeLabel={t.traceIdLabel}>
                <p>{alert.body}</p>
              </Alert>
            </div>
          )}
          <TextAreaField
            label={t.reasonLabel}
            help={t.reasonHelp}
            error={fieldErrors.reason ?? null}
            counter={length > REASON_MAX ? t.counterOver({ count: length }) : t.counter({ count: length })}
            value={reason}
            rows={3}
            readOnly={busy}
            data-autofocus=""
            onChange={(event) => setReason(event.target.value)}
          />
          <TextField
            label={t.passwordLabel}
            help={t.passwordHelp}
            type="password"
            autoComplete="current-password"
            value={password}
            readOnly={busy}
            error={fieldErrors.password ?? null}
            onChange={(event) => setPassword(event.target.value)}
          />
        </DialogBody>
        <DialogActions>
          <Button variant="secondary" inert={busy} onClick={() => !busy && close()}>
            {finished ? t.close : t.cancel}
          </Button>
          {!finished && (
            <Button type="submit" busy={busy}>
              {alert !== null ? t.retry : t.submit}
            </Button>
          )}
        </DialogActions>
      </form>
    </Dialog>
  )
}

interface AlertContent {
  readonly title: string
  readonly body: string
  readonly traceId: string | null
  /** False when asking again cannot change the answer: the dialog then only closes. */
  readonly retryable: boolean
}

function alertContent(failure: ManagerOpenFailure, t: ReturnType<typeof useI18n>['m']['managerOpen']): AlertContent | null {
  switch (failure.kind) {
    case 'operationInProgress':
      return { title: t.operationInProgressTitle, body: t.operationInProgressBody, traceId: null, retryable: true }
    case 'offline':
      return { title: t.offlineTitle, body: t.offlineBody, traceId: null, retryable: true }
    case 'rateLimited':
      return { title: t.rateLimitedTitle, body: failure.retryAfterSeconds === null ? t.rateLimitedBody : t.rateLimitedBodyIn({ seconds: failure.retryAfterSeconds }), traceId: null, retryable: true }
    case 'inProgress':
      return { title: t.inProgressTitle, body: t.inProgressBody, traceId: null, retryable: true }
    case 'resubmit':
      return { title: t.resubmitTitle, body: t.resubmitBody, traceId: null, retryable: true }
    case 'unreachable':
      return { title: t.unreachableTitle, body: t.unreachableBody, traceId: null, retryable: true }
    case 'serviceError':
      return { title: t.serviceErrorTitle, body: t.serviceErrorBody, traceId: failure.traceId, retryable: true }
    case 'forbidden':
      return { title: t.forbiddenTitle, body: t.forbiddenBody, traceId: null, retryable: false }
    case 'notFound':
      return { title: t.notFoundTitle, body: t.notFoundBody, traceId: null, retryable: false }
    case 'passwordInvalid':
    case 'invalidReason':
    case 'ended':
      return null
  }
}
