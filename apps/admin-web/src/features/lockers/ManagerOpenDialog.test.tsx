import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '../../api/queryKeys'
import { ApiRequestError, createQueryClient, SessionRestoredError } from '../../api/serverState'
import { installDialogPolyfill } from '../../test/dialog'
import { installMatchMedia } from '../../test/matchMedia'
import { renderWithProviders } from '../../test/renderApp'
import type { GatewayResult } from '../auth/authGateway'
import { createSessionStore } from '../auth/session'
import { adminProfile, problemBody } from '../auth/testFixtures'
import type { LockerOperationView } from '../transactions/contract'
import { parseLockerOperationView } from '../transactions/contractParsers'
import { lockerOperationView } from '../transactions/testFixtures'
import { unconfiguredLockerGateway, type LockerGateway } from './lockerGateway'
import { ManagerOpenDialog } from './ManagerOpenDialog'
import { classifyManagerOpenFailure } from './managerOpen'
import { A1, DEMO_LOCKER_ID } from './testFixtures'

const REASON = 'Vérification après anomalie du retrait de MULTI-001'
const PASSWORD = 'mot-de-passe-actuel'
const TARGET = { lockerId: DEMO_LOCKER_ID, lockerCode: 'AEGIS-DEMO-01', compartmentId: A1.id, compartmentCode: 'A1', assetCode: 'MM-001' }
const OPENED = parseLockerOperationView(lockerOperationView({ type: 'MANAGER_OPEN', reason: REASON, status: 'AUTHORIZED', reservationId: null, loanId: null, confirmedAt: null, terminalAt: null })) as LockerOperationView

const problem = (status: number, code: string, retryAfter: string | null = null, extra = {}): GatewayResult<LockerOperationView> => ({
  kind: 'httpProblem',
  status,
  problem: problemBody(status, code, extra),
  retryAfter,
  requestId: 'req-1',
})

function renderDialog(openCompartment: LockerGateway['openCompartment'], target: Parameters<typeof ManagerOpenDialog>[0]['target'] = TARGET) {
  const session = createSessionStore()
  session.start({ accessToken: 'token-value', expiresAt: '2026-09-30T15:30:00Z', expiresIn: 3600, profile: adminProfile })
  const queryClient = createQueryClient()
  const onClose = vi.fn()
  renderWithProviders(<ManagerOpenDialog open target={target} onClose={onClose} />, { lockerGateway: { ...unconfiguredLockerGateway, openCompartment }, session, queryClient })
  return { onClose, queryClient }
}

async function fill(reason = REASON, password = PASSWORD) {
  const user = userEvent.setup()
  if (reason) await user.type(screen.getByLabelText("Motif de l'ouverture"), reason)
  if (password) await user.type(screen.getByLabelText('Votre mot de passe actuel'), password)
  return user
}

const submit = () => screen.getByRole('button', { name: 'Ouvrir la cellule' })

beforeAll(() => installDialogPolyfill())
beforeEach(() => {
  installMatchMedia(window, false)
  window.history.replaceState(null, '', '/casiers')
})
afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

describe('classifyManagerOpenFailure (09 §16.3)', () => {
  const error = (result: GatewayResult<LockerOperationView>) => new ApiRequestError(result as Exclude<GatewayResult<LockerOperationView>, { kind: 'ok' }>)
  it.each([
    [problem(400, 'PASSWORD_CURRENT_INVALID'), { kind: 'passwordInvalid' }],
    [problem(409, 'LOCKER_OPERATION_IN_PROGRESS'), { kind: 'operationInProgress' }],
    [problem(503, 'LOCKER_OFFLINE'), { kind: 'offline' }],
    [problem(429, 'RATE_LIMITED', '27'), { kind: 'rateLimited', retryAfterSeconds: 27 }],
    [problem(429, 'RATE_LIMITED'), { kind: 'rateLimited', retryAfterSeconds: null }],
    [problem(409, 'IDEMPOTENCY_REQUEST_IN_PROGRESS'), { kind: 'inProgress' }],
    [problem(400, 'VALIDATION_ERROR', null, { violations: [{ field: 'reason', code: 'SIZE', message: 'x' }] }), { kind: 'invalidReason' }],
    [problem(403, 'FORBIDDEN'), { kind: 'forbidden' }],
    [problem(404, 'RESOURCE_NOT_FOUND'), { kind: 'notFound' }],
    [{ kind: 'network', reason: 'offline' } as const, { kind: 'unreachable' }],
  ])('maps %o', (result, expected) => {
    expect(classifyManagerOpenFailure(error(result))).toEqual(expected)
  })

  it('asks for a new submission after a restored session, never replays the command', () => {
    expect(classifyManagerOpenFailure(new SessionRestoredError())).toEqual({ kind: 'resubmit' })
  })
})

describe('ManagerOpenDialog', () => {
  it('names the compartment, the placed asset and the consequence, and is an alert dialog', () => {
    renderDialog(vi.fn())
    const dialog = screen.getByRole('alertdialog', { name: 'Ouvrir la cellule A1 à distance' })
    expect(dialog.textContent).toContain('Casier AEGIS-DEMO-01 · cellule A1')
    expect(dialog.textContent).toContain('MM-001')
    expect(dialog.textContent).toContain("aucune réservation ni aucun prêt n'est modifié")
    expect(document.activeElement).toBe(screen.getByLabelText("Motif de l'ouverture"))
  })

  it('says when the compartment holds no asset', () => {
    renderDialog(vi.fn(), { ...TARGET, assetCode: null })
    expect(screen.getByRole('alertdialog').textContent).toContain('aucun équipement placé')
  })

  it('checks the reason and the password locally and sends nothing when they are wrong', async () => {
    const openCompartment = vi.fn()
    renderDialog(openCompartment)
    const user = await fill('trop court', '')
    // « trop court » is exactly 10 characters: only the password is missing.
    await user.click(submit())
    expect(screen.getByText('Saisissez votre mot de passe actuel.')).toBeTruthy()
    await user.clear(screen.getByLabelText("Motif de l'ouverture"))
    await user.type(screen.getByLabelText("Motif de l'ouverture"), '  court   ')
    await user.click(submit())
    expect(screen.getByText('Le motif doit compter au moins 10 caractères.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText("Motif de l'ouverture"))
    expect(screen.getByText('5 / 500')).toBeTruthy()
    expect(openCompartment).not.toHaveBeenCalled()
  })

  it('sends the trimmed reason with an Idempotency-Key, then opens the dossier that follows the operation', async () => {
    const openCompartment = vi.fn(async () => ({ kind: 'ok', value: OPENED, requestId: 'req-1' }) as const)
    const { onClose, queryClient } = renderDialog(openCompartment)
    const user = await fill(`  ${REASON}  `)
    await user.click(submit())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(openCompartment).toHaveBeenCalledWith('token-value', DEMO_LOCKER_ID, A1.id, { reason: REASON, currentPassword: PASSWORD }, expect.stringMatching(/.+/))
    expect(window.location.pathname + window.location.search).toBe(`/reservations-prets?vue=operations&dossier=${OPENED.id}`)
    expect(queryClient.getQueryData(queryKeys.transactions.operation(OPENED.id))).toEqual({ kind: 'operations', item: OPENED })
  })

  it('marks the password field on 400 PASSWORD_CURRENT_INVALID and stays open', async () => {
    renderDialog(vi.fn(async () => problem(400, 'PASSWORD_CURRENT_INVALID')))
    const user = await fill()
    await user.click(submit())
    const field = await screen.findByLabelText('Votre mot de passe actuel')
    await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'))
    expect(screen.getByText("Mot de passe incorrect. Rien n'a été envoyé au casier.")).toBeTruthy()
    expect(document.activeElement).toBe(field)
  })

  it('explains a 409 and retries the same intent with the same key', async () => {
    const openCompartment = vi
      .fn<LockerGateway['openCompartment']>()
      .mockResolvedValueOnce(problem(409, 'LOCKER_OPERATION_IN_PROGRESS'))
      .mockResolvedValueOnce({ kind: 'ok', value: OPENED, requestId: null })
    const { onClose } = renderDialog(openCompartment)
    const user = await fill()
    await user.click(submit())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Une opération est déjà en cours sur ce casier.')
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(openCompartment.mock.calls[1]?.[4]).toBe(openCompartment.mock.calls[0]?.[4])
  })

  it('explains an offline locker (503 LOCKER_OFFLINE)', async () => {
    renderDialog(vi.fn(async () => problem(503, 'LOCKER_OFFLINE')))
    const user = await fill()
    await user.click(submit())
    expect((await screen.findByRole('alert')).textContent).toContain('Le casier est hors ligne.')
  })

  it('gives the wait of a 429 from Retry-After', async () => {
    renderDialog(vi.fn(async () => problem(429, 'RATE_LIMITED', '27')))
    const user = await fill()
    await user.click(submit())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent?.replace(/[\u00A0\u202F]/g, ' ')).toContain('Réessayez dans 27 s.')
    await waitFor(() => expect(document.activeElement).toBe(alert.closest('.ag-dialog__alert')))
  })

  it('offers only to close after a 403', async () => {
    renderDialog(vi.fn(async () => problem(403, 'FORBIDDEN')))
    const user = await fill()
    await user.click(submit())
    await screen.findByRole('alert')
    const dialog = within(screen.getByRole('alertdialog'))
    expect(dialog.queryByRole('button', { name: 'Ouvrir la cellule' })).toBeNull()
    expect(dialog.queryByRole('button', { name: 'Réessayer' })).toBeNull()
    expect(dialog.getAllByRole('button', { name: 'Fermer' })).toHaveLength(2)
  })
})
