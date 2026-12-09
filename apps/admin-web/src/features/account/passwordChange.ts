import type { GatewayResult } from '../auth/authGateway'

/** 09 §10.7: current not empty, at most 72 UTF-8 bytes; new 12 to 72 UTF-8 bytes. The server stays the authority. */
export const NEW_PASSWORD_MIN_BYTES = 12
export const PASSWORD_MAX_BYTES = 72

export type PasswordFieldError = 'required' | 'tooLong' | 'tooShort' | 'mismatch' | 'currentInvalid' | 'reused'

export interface PasswordFieldErrors {
  readonly current?: PasswordFieldError
  readonly next?: PasswordFieldError
  readonly confirm?: PasswordFieldError
}

const bytes = (value: string) => new TextEncoder().encode(value).length

/** Local checks only: the confirmation is the client's own (09 §10.7, « le client gère la confirmation locale »). */
export function passwordChangeErrors(current: string, next: string, confirm: string): PasswordFieldErrors {
  const errors: { current?: PasswordFieldError; next?: PasswordFieldError; confirm?: PasswordFieldError } = {}
  if (current === '') errors.current = 'required'
  else if (bytes(current) > PASSWORD_MAX_BYTES) errors.current = 'tooLong'
  if (next === '') errors.next = 'required'
  else if (bytes(next) < NEW_PASSWORD_MIN_BYTES) errors.next = 'tooShort'
  else if (bytes(next) > PASSWORD_MAX_BYTES) errors.next = 'tooLong'
  if (confirm !== next) errors.confirm = confirm === '' ? 'required' : 'mismatch'
  return errors
}

export type PasswordChangeOutcome =
  | { readonly kind: 'changed' }
  | { readonly kind: 'currentInvalid' }
  | { readonly kind: 'reused' }
  | { readonly kind: 'tooShort' }
  | { readonly kind: 'rateLimited'; readonly retryAfterSeconds: number | null }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'sessionEnded' }
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'failed' }

export function outcomeOf(result: GatewayResult<true>, retryAfter: (header: string | null) => number | null): PasswordChangeOutcome {
  if (result.kind === 'ok') return { kind: 'changed' }
  if (result.kind === 'network') return { kind: 'unreachable' }
  if (result.kind !== 'httpProblem') return { kind: 'failed' }
  const code = result.problem?.code ?? null
  if (result.status === 400 && code === 'PASSWORD_CURRENT_INVALID') return { kind: 'currentInvalid' }
  if (result.status === 409 && code === 'PASSWORD_REUSED') return { kind: 'reused' }
  if (result.status === 400 && code === 'VALIDATION_ERROR') return { kind: 'tooShort' }
  if (result.status === 429) return { kind: 'rateLimited', retryAfterSeconds: retryAfter(result.retryAfter) }
  if (result.status === 503) return { kind: 'unavailable' }
  if (result.status === 401) return { kind: 'sessionEnded' }
  return { kind: 'failed' }
}
