import { ApiRequestError, SessionRestoredError } from '../../api/serverState'
import { parseRetryAfterSeconds } from '../auth/signInOutcome'
import { classifyCatalogFailure, type CatalogFailure } from '../catalog/catalogFailure'

/** 09 §16.3: the reason, trimmed, counts 10 to 500 characters. The server judges; these bounds only guide. */
export const REASON_MIN = 10
export const REASON_MAX = 500

/** What a refused remote opening means (09 §16.3). Every refusal sent nothing to the locker. */
export type ManagerOpenFailure =
  | CatalogFailure
  | { readonly kind: 'passwordInvalid' }
  | { readonly kind: 'invalidReason' }
  | { readonly kind: 'operationInProgress' }
  | { readonly kind: 'offline' }
  | { readonly kind: 'rateLimited'; readonly retryAfterSeconds: number | null }
  /** 409 `IDEMPOTENCY_REQUEST_IN_PROGRESS`: the first attempt still runs; the same key applies nothing twice. */
  | { readonly kind: 'inProgress' }
  /** 401, session restored, command not replayed (#178): the Manager submits again with the same key. */
  | { readonly kind: 'resubmit' }

export function classifyManagerOpenFailure(error: unknown, now: Date = new Date()): ManagerOpenFailure {
  if (error instanceof SessionRestoredError) return { kind: 'resubmit' }
  if (error instanceof ApiRequestError && error.failure.kind === 'httpProblem') {
    const { status, problem, retryAfter } = error.failure
    const code = problem?.code
    if (status === 429) return { kind: 'rateLimited', retryAfterSeconds: parseRetryAfterSeconds(retryAfter, now) }
    if (code === 'PASSWORD_CURRENT_INVALID') return { kind: 'passwordInvalid' }
    if (code === 'LOCKER_OPERATION_IN_PROGRESS') return { kind: 'operationInProgress' }
    if (code === 'LOCKER_OFFLINE') return { kind: 'offline' }
    if (code === 'IDEMPOTENCY_REQUEST_IN_PROGRESS') return { kind: 'inProgress' }
    if (code === 'VALIDATION_ERROR' && (problem?.violations ?? []).some((violation) => violation.field === 'reason')) return { kind: 'invalidReason' }
  }
  return classifyCatalogFailure(error)
}
