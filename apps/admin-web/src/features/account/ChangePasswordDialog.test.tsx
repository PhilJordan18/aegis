import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { unconfiguredAuthGateway, type AuthGateway, type GatewayResult } from '../auth/authGateway'
import { createSessionStore } from '../auth/session'
import { adminProfile, problemBody } from '../auth/testFixtures'
import { installDialogPolyfill } from '../../test/dialog'
import { installMatchMedia } from '../../test/matchMedia'
import { renderWithProviders } from '../../test/renderApp'
import { ChangePasswordDialog } from './ChangePasswordDialog'
import { outcomeOf, passwordChangeErrors } from './passwordChange'

const NEW = 'nouveau-mot-de-passe'
const SECRET_TEXT = 'server-said-something'

function signedIn() {
  const session = createSessionStore()
  session.start({ accessToken: 'token-value', expiresAt: '2026-09-30T15:30:00Z', expiresIn: 3600, profile: adminProfile })
  return session
}

function problem(status: number, code: string | null, retryAfter: string | null = null): GatewayResult<true> {
  return { kind: 'httpProblem', status, problem: code === null ? null : problemBody(status, code, { detail: SECRET_TEXT }), retryAfter, requestId: 'req-1' }
}

function renderDialog(changePassword: AuthGateway['changePassword']) {
  const session = signedIn()
  const gateway: AuthGateway = { ...unconfiguredAuthGateway, changePassword }
  const onClose = vi.fn()
  renderWithProviders(<ChangePasswordDialog open onClose={onClose} />, { gateway, session })
  return { session, onClose }
}

async function fill(user = userEvent.setup(), current = 'ancien-mot-de-passe', next = NEW, confirm = NEW) {
  if (current) await user.type(screen.getByLabelText('Mot de passe actuel'), current)
  if (next) await user.type(screen.getByLabelText('Nouveau mot de passe', { exact: true }), next)
  if (confirm) await user.type(screen.getByLabelText('Confirmer le nouveau mot de passe'), confirm)
  return user
}

const submit = () => screen.getByRole('button', { name: 'Changer le mot de passe' })

beforeAll(() => installDialogPolyfill())
beforeEach(() => installMatchMedia(window, false))
afterEach(() => cleanup())

describe('passwordChangeErrors (09 §10.7)', () => {
  it('counts UTF-8 bytes, not characters', () => {
    expect(passwordChangeErrors('x', 'é'.repeat(6), 'é'.repeat(6))).toEqual({})
    expect(passwordChangeErrors('x', 'a'.repeat(11), 'a'.repeat(11))).toEqual({ next: 'tooShort' })
    expect(passwordChangeErrors('x', 'é'.repeat(37), 'é'.repeat(37))).toEqual({ next: 'tooLong' })
    expect(passwordChangeErrors('a'.repeat(73), NEW, NEW)).toEqual({ current: 'tooLong' })
  })

  it('requires every field and a matching confirmation', () => {
    expect(passwordChangeErrors('', '', '')).toEqual({ current: 'required', next: 'required' })
    expect(passwordChangeErrors('x', NEW, '')).toEqual({ confirm: 'required' })
    expect(passwordChangeErrors('x', NEW, `${NEW}!`)).toEqual({ confirm: 'mismatch' })
  })
})

describe('outcomeOf', () => {
  const retry = (header: string | null) => (header === null ? null : Number(header))
  it.each([
    [{ kind: 'ok', value: true, requestId: null } as GatewayResult<true>, 'changed'],
    [problem(400, 'PASSWORD_CURRENT_INVALID'), 'currentInvalid'],
    [problem(409, 'PASSWORD_REUSED'), 'reused'],
    [problem(400, 'VALIDATION_ERROR'), 'tooShort'],
    [problem(429, 'RATE_LIMITED', '30'), 'rateLimited'],
    [problem(503, null), 'unavailable'],
    [problem(401, 'AUTH_TOKEN_INVALID'), 'sessionEnded'],
    [problem(400, 'SOMETHING_ELSE'), 'failed'],
    [{ kind: 'network', reason: 'offline' } as GatewayResult<true>, 'unreachable'],
  ])('maps %o to %s', (result, kind) => {
    expect(outcomeOf(result, retry).kind).toBe(kind)
  })
})

describe('ChangePasswordDialog', () => {
  it('checks locally and sends nothing when a field is wrong', async () => {
    const changePassword = vi.fn<AuthGateway['changePassword']>()
    renderDialog(changePassword)
    const user = await fill(undefined, 'ancien', 'court', 'court')
    await user.click(submit())
    expect(screen.getByText('Au moins 12 caractères.')).toBeDefined()
    expect(changePassword).not.toHaveBeenCalled()
  })

  it('sends one request while busy, keeps the button label, and ends the session on success', async () => {
    let release: (value: GatewayResult<true>) => void = () => {}
    const changePassword = vi.fn<AuthGateway['changePassword']>(() => new Promise((resolve) => (release = resolve)))
    const { session } = renderDialog(changePassword)
    const user = await fill()
    await user.click(submit())
    expect(submit().getAttribute('aria-busy')).toBe('true')
    expect(submit().textContent).toBe('Changer le mot de passe')
    await user.click(submit())
    await user.keyboard('{Enter}')
    expect(changePassword).toHaveBeenCalledTimes(1)
    expect(changePassword.mock.calls[0]?.slice(0, 2)).toEqual(['token-value', { currentPassword: 'ancien-mot-de-passe', newPassword: NEW }])

    await act(async () => release({ kind: 'ok', value: true, requestId: null }))
    expect(session.getSnapshot()).toMatchObject({ status: 'anonymous', arrivalReason: 'passwordChanged' })
  })

  it('puts a wrong current password on its field, without the server text', async () => {
    renderDialog(async () => problem(400, 'PASSWORD_CURRENT_INVALID'))
    const user = await fill()
    await user.click(submit())
    await waitFor(() => expect(screen.getByText('Mot de passe actuel incorrect.')).toBeDefined())
    expect(document.body.textContent).not.toContain(SECRET_TEXT)
  })

  it('says a lost answer may still have changed the password, and does not retry', async () => {
    const changePassword = vi.fn<AuthGateway['changePassword']>(async () => ({ kind: 'network', reason: 'offline' }))
    renderDialog(changePassword)
    const user = await fill()
    await user.click(submit())
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(/a peut-être eu lieu/)).toBeDefined()
    expect(changePassword).toHaveBeenCalledTimes(1)
  })

  it('ends the session when the token is no longer accepted', async () => {
    const { session } = renderDialog(async () => problem(401, 'AUTH_TOKEN_INVALID'))
    const user = await fill()
    await user.click(submit())
    await waitFor(() => expect(session.getSnapshot()).toMatchObject({ status: 'anonymous', arrivalReason: 'sessionInvalid' }))
  })
})
