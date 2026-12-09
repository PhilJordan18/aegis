import { cleanup, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../api/serverState'
import { App } from '../app/App'
import { unconfiguredAuthGateway, type AuthGateway, type GatewayResult } from '../features/auth/authGateway'
import { createSessionStore } from '../features/auth/session'
import { adminProfile, problemBody, sessionStubs } from '../features/auth/testFixtures'
import type { CatalogGateway } from '../features/catalog/catalogGateway'
import { asset, fakeCatalogGateway, ok as catalogOk, pageOf as assetPageOf } from '../features/catalog/testFixtures'
import { parseLoanView, parseLockerOperationView, parseReservationView } from '../features/transactions/contractParsers'
import type { LoanView, LockerOperationView, ReservationView, TransactionPage } from '../features/transactions/contract'
import { unconfiguredTransactionGateway, type TransactionGateway } from '../features/transactions/transactionGateway'
import { COMPARTMENT_ID as TX_COMPARTMENT_ID, LOCKER_ID as TX_LOCKER_ID } from '../features/transactions/testFixtures'
import { fakeCustodyGateway, okResult } from '../features/custody/testFixtures'
import { ASSET_ID, LOAN_ID, OPERATION_ID, RESERVATION_ID, USER_ID, assetSummary, loanView, lockerOperationView, reservationView } from '../features/transactions/testFixtures'
import type { Locale } from '../i18n/locale'
import { installMatchMedia } from '../test/matchMedia'
import { renderWithProviders } from '../test/renderApp'

configure({ asyncUtilTimeout: 4000 })

const authGateway: AuthGateway = { ...unconfiguredAuthGateway, ...sessionStubs, currentProfile: async () => ({ kind: 'ok', value: adminProfile, requestId: null }) }
const plain = (value: string | null | undefined) => (value ?? '').replace(/[\u00A0\u202F]/g, ' ')
const ok = <T,>(value: T): GatewayResult<T> => ({ kind: 'ok', value, requestId: 'req-tx' })
const problem = (status: number, code: string, traceId = 'trace-0001') => ({ kind: 'httpProblem', status, problem: problemBody(status, code, { traceId }), retryAfter: null, requestId: 'req-x' }) as const
const offline = { kind: 'network', reason: 'offline' } as const

const reservation = (overrides: Record<string, unknown> = {}): ReservationView => {
  const parsed = parseReservationView(reservationView(overrides))
  if (parsed === null) throw new Error('bad fixture')
  return parsed
}
const loan = (overrides: Record<string, unknown> = {}): LoanView => {
  const parsed = parseLoanView(loanView(overrides))
  if (parsed === null) throw new Error('bad fixture')
  return parsed
}
const operation = (overrides: Record<string, unknown> = {}): LockerOperationView => {
  const parsed = parseLockerOperationView(lockerOperationView(overrides))
  if (parsed === null) throw new Error('bad fixture')
  return parsed
}
const pageOf = <T,>(items: T[], overrides: Partial<TransactionPage<T>> = {}): TransactionPage<T> => ({
  items,
  page: 0,
  size: 20,
  totalItems: items.length,
  totalPages: items.length === 0 ? 0 : 1,
  ...overrides,
})

const R1 = reservation()
const R2 = reservation({ id: 'aaaaaaaa-1111-4111-8111-111111111111', status: 'FULFILLED', fulfilledAt: '2026-11-10T14:06:00Z' })
const L1 = loan({ status: 'RETURN_PENDING', overdue: true, returnRequestedAt: '2026-11-10T21:40:00Z', currentOperationId: OPERATION_ID })
const L2 = loan({ id: 'bbbbbbbb-2222-4222-8222-222222222222', status: 'COMPLETED', overdue: true, returnedAt: '2026-11-10T20:00:00Z', returnOperationId: OPERATION_ID })

type Answer<T> = GatewayResult<T> | (() => Promise<GatewayResult<T>>)
const resolve = async <T,>(answer: Answer<T>): Promise<GatewayResult<T>> => (typeof answer === 'function' ? answer() : answer)

function fakeGateway({
  reservations = ok(pageOf([R1, R2])),
  loans = ok(pageOf([L1, L2])),
  operations = ok(pageOf([operation()])),
  details = {},
}: {
  reservations?: Answer<TransactionPage<ReservationView>>
  loans?: Answer<TransactionPage<LoanView>>
  operations?: Answer<TransactionPage<LockerOperationView>>
  details?: Record<string, Answer<ReservationView> | Answer<LoanView> | Answer<LockerOperationView>>
} = {}) {
  const detail = (items: { id: string }[]) => async (_token: string, id: string) => {
    const answer = details[id]
    if (answer !== undefined) return resolve(answer as Answer<never>)
    const found = items.find((item) => item.id === id)
    return found === undefined ? problem(404, 'RESOURCE_NOT_FOUND') : ok(found as never)
  }
  // A file is read by its id from what the list holds, like the real API would answer.
  const held = <T extends { id: string }>(answer: Answer<TransactionPage<T>>): T[] => (typeof answer !== 'function' && answer.kind === 'ok' ? [...answer.value.items] : [])
  const gateway = {
    listReservations: vi.fn(async () => resolve(reservations)),
    getReservation: vi.fn(detail(held(reservations))),
    listLoans: vi.fn(async () => resolve(loans)),
    getLoan: vi.fn(detail(held(loans))),
    listLockerOperations: vi.fn(async () => resolve(operations)),
    getLockerOperation: vi.fn(detail(held(operations))),
  }
  return gateway as unknown as TransactionGateway & typeof gateway
}

/** The lockers of the label index (§1.1): the cell of the operation fixtures is A1 of AEGIS-DEMO-01. */
const lockersWithOperationCell = () =>
  fakeCustodyGateway({
    listLockers: async () =>
      okResult({ items: [{ id: TX_LOCKER_ID, code: 'AEGIS-DEMO-01', name: 'Démo', topology: 'HUB_CELL', compartments: [{ id: TX_COMPARTMENT_ID, code: 'A1', enabled: true, currentAsset: null }] }], page: 0, size: 100, totalItems: 1, totalPages: 1 }),
  })

function renderPage(transactionGateway: TransactionGateway, { url = '/reservations-prets', locale = 'fr', catalogGateway }: { url?: string; locale?: Locale; catalogGateway?: CatalogGateway } = {}) {
  const session = createSessionStore()
  session.start({ accessToken: 'token-value', expiresAt: '2026-09-30T15:30:00Z', expiresIn: 3600, profile: adminProfile })
  window.history.replaceState(null, '', url)
  const queryClient = createQueryClient()
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } })
  const catalog = catalogGateway ?? fakeCatalogGateway({ units: { [ASSET_ID]: catalogOk(asset({ id: ASSET_ID, assetCode: 'MM-001', placement: { lockerId: '3d4e5f60-7182-4a93-8ba4-c5d6e7f80912', lockerCode: 'AEGIS-DEMO-01', compartmentId: '4e5f6071-8293-4aa4-9bb5-d6e7f8091a2b', compartmentCode: 'A1' } })) } })
  return renderWithProviders(<App />, { gateway: authGateway, transactionGateway, catalogGateway: catalog, custodyGateway: lockersWithOperationCell(), session, queryClient, locale })
}

/** Table rows from 1024 px (#266 decision); card rows (their links) below, under a stubbed `matchMedia`. */
const rows = (): HTMLElement[] => {
  const body = document.querySelector<HTMLElement>('.ag-list__items tbody')
  return body !== null ? [...body.querySelectorAll<HTMLElement>('tr')] : [...document.querySelectorAll<HTMLElement>('ul.ag-list__items > li > a')]
}

/** `matchMedia` answering each query by its max-width against a given viewport width. */
function installViewport(width: number) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      const max = /max-width:\s*(\d+)px/.exec(query)
      return { matches: max !== null && width <= Number(max[1]), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => true }
    },
  })
}
const rowLink = (index: number) => (rows()[index] as HTMLElement).querySelector('a') as HTMLAnchorElement
const dossier = () => document.querySelector('.ag-dossier__scroll') as HTMLElement

beforeEach(() => {
  installMatchMedia(window, false)
})
afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

describe('Réservations et prêts: reservations', () => {
  it('lists the reservations, reads the first one by its id and names the holder (G1), the id in technical details', async () => {
    const gateway = fakeGateway()
    renderPage(gateway)
    expect(await screen.findByRole('heading', { level: 2, name: '2 réservations' })).toBeDefined()
    expect(document.title).toBe('Réservations et prêts — Aegis Manager')
    expect(rows()).toHaveLength(2)
    expect(rows()[0]?.getAttribute('aria-current')).toBe('true')
    await waitFor(() => expect(gateway.getReservation).toHaveBeenCalledTimes(1))
    expect(gateway.getReservation.mock.calls[0]?.[1]).toBe(RESERVATION_ID)
    expect(gateway.getReservation.mock.calls[0]?.[0]).toBe('token-value')
    const text = plain(dossier().textContent)
    expect(text).toContain('TitulaireTechnicien Démo')
    expect(text).not.toContain('Identifiant seulement')
    // §1.2: the name alone; the identifier waits in the closed « Détails techniques ».
    const technical = dossier().querySelector('details.ag-tech') as HTMLDetailsElement
    expect(technical.open).toBe(false)
    expect(plain(technical.textContent)).toContain(USER_ID)
    expect(plain(rows()[0]?.textContent)).toContain('Technicien Démo')
    expect(plain(rows()[0]?.textContent)).not.toContain('Titulaire')
    expect(plain(rows()[0]?.textContent)).not.toContain(USER_ID.slice(0, 8))
    expect(text).toContain("Une réservation n'ouvre aucune porte et ne crée aucun prêt.")
    // The server's order is not promised, and no sort is ever sent.
    expect(plain(document.querySelector('.ag-list__foot')?.textContent)).toContain("Les plus récents d'abord")
    const query = gateway.listReservations.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(query[1]).toEqual({ page: 0, size: 20 })
    expect(query[1]).not.toHaveProperty('sort')
  })

  it('offers no action that changes custody and never shows availableActions', async () => {
    renderPage(fakeGateway({ reservations: ok(pageOf([reservation({ availableActions: ['CANCEL_RESERVATION'] })])) }))
    await screen.findByRole('heading', { level: 2, name: '1 réservation' })
    await waitFor(() => expect(dossier()).toBeDefined())
    const main = document.querySelector('main') as HTMLElement
    const buttons = within(main).queryAllByRole('button').map((button) => plain(button.textContent))
    expect(buttons.join('|')).not.toMatch(/terminer|confirmer|forcer|ouvrir|résoudre|annuler|supprimer/i)
    expect(plain(main.textContent)).not.toMatch(/CANCEL_RESERVATION|Annuler la réservation/)
  })

  it('selects another reservation by link and keeps the address: view, page and file', async () => {
    const user = userEvent.setup()
    const gateway = fakeGateway()
    renderPage(gateway)
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    await user.click(rows()[1] as HTMLElement)
    expect(window.location.search).toBe(`?dossier=${R2.id}`)
    await waitFor(() => expect(gateway.getReservation.mock.calls.map((call) => call[1])).toContain(R2.id))
    expect(rows()[1]?.getAttribute('aria-current')).toBe('true')
    // Side by side, focus stays on the row and a live region says what changed.
    expect(document.activeElement).toBe(rowLink(1))
    expect([...document.querySelectorAll('[role="status"]')].map((region) => region.textContent).join('|')).toContain('Dossier sélectionné')
  })

  it('restores the selection with the back button', async () => {
    const user = userEvent.setup()
    renderPage(fakeGateway())
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    await user.click(rows()[1] as HTMLElement)
    expect(rows()[1]?.getAttribute('aria-current')).toBe('true')
    window.history.back()
    await waitFor(() => expect(rows()[0]?.getAttribute('aria-current')).toBe('true'))
  })

  it('moves focus to the dossier after a selection on a stacked layout', async () => {
    installMatchMedia(window, true)
    const user = userEvent.setup()
    renderPage(fakeGateway())
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    await user.click(rows()[1] as HTMLElement)
    await waitFor(() => expect(document.activeElement).toBe(dossier()))
    expect(dossier().getAttribute('tabindex')).toBe('0')
  })

  it('reads a direct address (view, filters, page, file) and sends exactly those filters', async () => {
    const gateway = fakeGateway({ reservations: ok(pageOf([R1, R2], { page: 1, totalItems: 22, totalPages: 2 })) })
    renderPage(gateway, { url: `/reservations-prets?statut=ACTIVE&equipement=${ASSET_ID.toUpperCase()}&du=2026-11-01&au=2026-11-10&page=2&dossier=${R2.id}` })
    await screen.findByRole('heading', { level: 2, name: '2 sur 22 réservations · page 2 de 2' })
    const sent = (gateway.listReservations.mock.calls[0] as unknown as [string, Record<string, unknown>])[1]
    // « Du » starts at midnight of the laboratory day (still EDT on 1 November); « Au » is inclusive, so the bound sent
    // is the start of the next laboratory day (EST on 11 November). `to` is exclusive in the API.
    expect(sent).toEqual({ status: 'ACTIVE', assetId: ASSET_ID, from: '2026-11-01T04:00:00Z', to: '2026-11-11T05:00:00Z', page: 1, size: 20 })
    await waitFor(() => expect(gateway.getReservation.mock.calls[0]?.[1]).toBe(R2.id))
    expect(screen.getByRole('heading', { level: 2, name: /Multimètre/ })).toBeDefined()
    expect(screen.getByText('Page 2 sur 2')).toBeDefined()
  })

  it('ignores unusable address values and never sends them', async () => {
    const gateway = fakeGateway()
    renderPage(gateway, { url: '/reservations-prets?statut=PAUSED&equipement=abc&du=2026-02-30&page=-3&dossier=x' })
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    expect((gateway.listReservations.mock.calls[0] as unknown as [string, Record<string, unknown>])[1]).toEqual({ page: 0, size: 20 })
  })

  it('paginates with the server envelope and keeps the filters', async () => {
    const user = userEvent.setup()
    const gateway = fakeGateway({ reservations: ok(pageOf([R1, R2], { totalItems: 30, totalPages: 2 })) })
    renderPage(gateway, { url: '/reservations-prets?statut=ACTIVE' })
    await screen.findByRole('heading', { level: 2, name: '2 sur 30 réservations · page 1 de 2' })
    const pager = screen.getByRole('navigation', { name: 'Pagination' })
    expect(within(pager).getByRole('button', { name: 'Précédent' }).getAttribute('aria-disabled')).toBe('true')
    await user.click(within(pager).getByRole('button', { name: 'Suivant' }))
    expect(window.location.search).toBe('?statut=ACTIVE&page=2')
    await waitFor(() => expect(gateway.listReservations).toHaveBeenCalledTimes(2))
    expect((gateway.listReservations.mock.calls[1] as unknown as [string, Record<string, unknown>])[1]).toMatchObject({ status: 'ACTIVE', page: 1 })
  })
})

describe('Réservations et prêts: filters', () => {
  it('applies each filter as soon as it changes, shows one chip per filter, and clears them (§3.4)', async () => {
    const user = userEvent.setup()
    const gateway = fakeGateway()
    const unit = asset({ id: ASSET_ID, assetCode: 'MM-001' })
    const catalog = fakeCatalogGateway({ overrides: { listAssets: async (_token, query) => catalogOk(assetPageOf(query.q === undefined ? [unit] : [unit])) } })
    renderPage(gateway, { catalogGateway: catalog, url: '/reservations-prets?page=2' })
    await screen.findByRole('heading', { level: 2, name: /réservation/ })
    expect(screen.queryByRole('button', { name: 'Filtrer' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Effacer les filtres' })).toBeNull()
    await user.selectOptions(screen.getByLabelText('Statut'), 'FULFILLED')
    // Applied on selection, back to page 1.
    expect(window.location.search).toBe('?statut=FULFILLED')
    // Searched by code (§1.3): the address keeps the identifier.
    await user.type(screen.getByRole('combobox', { name: 'Équipement' }), 'MM')
    await user.click(await screen.findByRole('option', { name: /MM-001/ }))
    expect(catalog.listAssets).toHaveBeenCalledWith(expect.anything(), { page: 0, size: 20, sort: 'assetCode,asc', q: 'MM' }, expect.anything())
    expect(window.location.search).toBe(`?statut=FULFILLED&equipement=${ASSET_ID}`)
    await waitFor(() => expect(gateway.listReservations.mock.calls.some((call) => (call as unknown as [string, Record<string, unknown>])[1].assetId === ASSET_ID)).toBe(true))
    const chips = screen.getByRole('group', { name: 'Filtres actifs' })
    await waitFor(() => expect(within(chips).getByText(/Équipement\s:\sMM-001/)).toBeDefined())
    expect(within(chips).getByText(/^Statut\s:\s\S/)).toBeDefined()
    // One chip removes its filter only; the focus stays in the group.
    await user.click(within(chips).getByRole('button', { name: 'Retirer le filtre Statut' }))
    expect(window.location.search).toBe(`?equipement=${ASSET_ID}`)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Effacer les filtres' }))
    await user.click(screen.getByRole('button', { name: 'Effacer les filtres' }))
    expect(window.location.search).toBe('')
    expect(document.activeElement).toBe(screen.getByLabelText('Statut'))
  })

  it('reads an old address by identifier, and « Retirer » clears the equipment at once', async () => {
    const user = userEvent.setup()
    const gateway = fakeGateway()
    renderPage(gateway, { url: `/reservations-prets?equipement=${ASSET_ID}` })
    await screen.findByRole('heading', { level: 2, name: /réservation/ })
    // No label index here: the abbreviated identifier and « Identifiant seulement ».
    const chosen = document.querySelector('.ag-picker__chosen') as HTMLElement
    expect(within(chosen).getByText('Identifiant seulement')).toBeDefined()
    await user.click(within(chosen).getByRole('button', { name: 'Retirer l’équipement choisi' }))
    expect(window.location.search).toBe('')
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Équipement' }))
  })

  it('does not claim an expanded list without results, and keeps « Réessayer » out of the announcement', async () => {
    const user = userEvent.setup()
    const catalog = fakeCatalogGateway({ overrides: { listAssets: async () => ({ kind: 'network', reason: 'offline' }) as never } })
    renderPage(fakeGateway(), { catalogGateway: catalog })
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    const field = screen.getByRole('combobox', { name: 'Équipement' })
    await user.type(field, 'MM')
    const retry = await screen.findByRole('button', { name: 'Réessayer' })
    expect(field.getAttribute('aria-expanded')).toBe('false')
    expect(field.getAttribute('aria-activedescendant')).toBeNull()
    expect(retry.closest('[aria-live]')).toBeNull()
    expect(document.querySelector('.ag-picker__status')?.textContent).toContain('Recherche indisponible.')
  })

  it('keeps « Réessayer » when the keyboard reaches it, and searches again on Enter', async () => {
    const user = userEvent.setup()
    let searches = 0
    const catalog = fakeCatalogGateway({
      overrides: {
        listAssets: async () => {
          searches += 1
          return { kind: 'network', reason: 'offline' } as never
        },
      },
    })
    renderPage(fakeGateway(), { catalogGateway: catalog })
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    await user.type(screen.getByRole('combobox', { name: 'Équipement' }), 'MM')
    const retry = await screen.findByRole('button', { name: 'Réessayer' })
    const before = searches
    await user.tab()
    expect(document.activeElement).toBe(retry)
    // The list closes 150 ms after the field loses focus: the button must outlive it.
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(retry.isConnected).toBe(true)
    expect(document.activeElement).toBe(retry)
    await user.keyboard('{Enter}')
    await waitFor(() => expect(searches).toBe(before + 1))
  })

  it('keeps the focus through a retry: on « Réessayer » while it fails, back on the field once it succeeds', async () => {
    const user = userEvent.setup()
    // Each search waits for the test to release it, so the retry can be observed in flight.
    const gate: { release: (() => void) | null; succeed: boolean } = { release: null, succeed: false }
    const unit = asset({ id: ASSET_ID, assetCode: 'MM-001' })
    const releaseSearch = () => gate.release?.()
    const catalog = fakeCatalogGateway({
      overrides: {
        listAssets: async (_token, query) => {
          if (query.q === undefined) return catalogOk(assetPageOf([]))
          await new Promise<void>((resolve) => {
            gate.release = resolve
          })
          return gate.succeed ? catalogOk(assetPageOf([unit])) : ({ kind: 'network', reason: 'offline' } as never)
        },
      },
    })
    renderPage(fakeGateway(), { catalogGateway: catalog })
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    const field = screen.getByRole('combobox', { name: 'Équipement' })
    await user.type(field, 'MM')
    await waitFor(() => expect(gate.release).not.toBeNull())
    releaseSearch()
    const retry = await screen.findByRole('button', { name: 'Réessayer' })
    await user.tab()
    expect(document.activeElement).toBe(retry)

    gate.release = null
    await user.keyboard('{Enter}')
    await waitFor(() => expect(gate.release).not.toBeNull())
    expect(retry.isConnected).toBe(true)
    expect(retry.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(retry)
    releaseSearch()
    await waitFor(() => expect(retry.getAttribute('aria-disabled')).toBeNull())
    expect(document.activeElement).toBe(retry)

    gate.release = null
    gate.succeed = true
    await user.keyboard('{Enter}')
    await waitFor(() => expect(gate.release).not.toBeNull())
    releaseSearch()
    await waitFor(() => expect(retry.isConnected).toBe(false))
    expect(document.activeElement).toBe(field)
  })

  it('refuses an end date before the start date and sends no request for it', async () => {
    const user = userEvent.setup()
    const gateway = fakeGateway()
    renderPage(gateway)
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    await user.type(screen.getByLabelText('Du (inclus)'), '2026-11-10')
    // A keyboard edit applies when the field is left (QA #246 N2).
    expect(window.location.search).toBe('')
    await user.tab()
    expect(window.location.search).toBe('?du=2026-11-10')
    await user.type(screen.getByLabelText('Au (inclus)'), '2026-11-01{Enter}')
    expect(screen.getByText('La date de fin précède la date de début.')).toBeDefined()
    expect(window.location.search).toBe('?du=2026-11-10')
    expect(within(screen.getByRole('group', { name: 'Filtres actifs' })).getByText(/^Du\s/)).toBeDefined()
  })

  it('fills both dates from a shortcut, in the laboratory zone', async () => {
    const user = userEvent.setup()
    renderPage(fakeGateway())
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    await user.click(within(screen.getByRole('group', { name: 'Périodes rapides' })).getByRole('button', { name: '7 jours' }))
    const params = new URLSearchParams(window.location.search)
    const to = params.get('au') as string
    expect(to).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const span = (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${params.get('du') as string}T12:00:00Z`)) / 86_400_000
    expect(span).toBe(6)
  })

  it('offers the statuses of the active view only', async () => {
    renderPage(fakeGateway(), { url: '/reservations-prets?vue=prets' })
    await screen.findByRole('heading', { level: 2, name: '4 prêts'.replace('4', '2') })
    const options = within(screen.getByLabelText('Statut')).getAllByRole('option').map((option) => option.textContent)
    expect(options).toEqual(['Tous', 'Actif', 'Retour en cours', 'Terminé'])
  })

  it('says so when a filter matches nothing, with a way back, and never claims there is no record', async () => {
    const user = userEvent.setup()
    renderPage(fakeGateway({ reservations: ok(pageOf([])) }), { url: '/reservations-prets?statut=CANCELLED' })
    expect(await screen.findByText('Aucune réservation pour ces filtres.')).toBeDefined()
    expect(screen.queryByText('Aucune réservation enregistrée.')).toBeNull()
    expect(document.querySelector('.ag-dossier')).toBeNull()
    const clear = within(document.querySelector('.ag-list__empty') as HTMLElement).getByRole('button', { name: 'Tout afficher' })
    await user.click(clear)
    expect(window.location.search).toBe('')
  })

  it('says there is nothing yet when the unfiltered list is empty', async () => {
    renderPage(fakeGateway({ reservations: ok(pageOf([])) }))
    expect(await screen.findByText('Aucune réservation enregistrée.')).toBeDefined()
    expect(screen.getByText('Les réservations apparaissent ici dès leur création.')).toBeDefined()
  })
})

describe('Réservations et prêts: tables (contract §3.3)', () => {
  const headers = () => [...document.querySelectorAll('.ag-list__items thead th')].map((cell) => cell.textContent)

  it('gives each tab its full columns from 1280 px, a hidden caption, no sort control and no labelled cell', async () => {
    renderPage(fakeGateway())
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    expect(headers()).toEqual(['Statut', 'Équipement', 'Titulaire', 'Période', 'Action'])
    // The action column is named for assistive technology only; its single link names the subject.
    expect(document.querySelector('.ag-list__items thead th:last-child > .ag-sr-only')?.textContent).toBe('Action')
    expect(rowLink(0).classList.contains('ag-tbl__link')).toBe(true)
    expect(plain(rowLink(0).textContent)).toMatch(/^Ouvrir .+ · MM-001$/)
    expect(rows()[0]!.querySelectorAll('a')).toHaveLength(1)
    expect(document.querySelector('.ag-list__items caption')?.className).toBe('ag-sr-only')
    expect([...document.querySelectorAll('.ag-list__items th')].every((cell) => cell.getAttribute('scope') === 'col')).toBe(true)
    expect(document.querySelector('.ag-list__items [aria-sort], .ag-list__items thead button')).toBeNull()
    // Design §8.3: the labelled blocks are withdrawn; the table never carries the list grid class.
    expect(document.querySelector('.ag-list__items [data-label]')).toBeNull()
    expect(document.querySelector('table.ag-list__items')).toBeNull()
    cleanup()
    renderPage(fakeGateway(), { url: '/reservations-prets?vue=prets' })
    await screen.findByRole('heading', { level: 2, name: '2 prêts' })
    expect(headers()).toEqual(['Statut', 'Équipement', 'Titulaire', 'Retrait', 'Retour prévu ou effectif', 'Action'])
    cleanup()
    renderPage(fakeGateway({ operations: ok(pageOf([operation()])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    expect(headers()).toEqual(['Statut', 'Opération', 'Équipement', 'Utilisateur', 'Cellule', 'Créée', 'Action'])
  })

  it('keeps every column from 1024 px, the dossier stacked under the table below 1280 px (V3Tableaux)', async () => {
    installViewport(1100)
    try {
      renderPage(fakeGateway())
      await screen.findByRole('heading', { level: 2, name: '2 réservations' })
      expect(headers()).toEqual(['Statut', 'Équipement', 'Titulaire', 'Période', 'Action'])
      cleanup()
      renderPage(fakeGateway(), { url: '/reservations-prets?vue=prets' })
      await screen.findByRole('heading', { level: 2, name: '2 prêts' })
      expect(headers()).toEqual(['Statut', 'Équipement', 'Titulaire', 'Retrait', 'Retour prévu ou effectif', 'Action'])
      cleanup()
      renderPage(fakeGateway({ operations: ok(pageOf([operation()])) }), { url: '/reservations-prets?vue=operations' })
      await screen.findByRole('heading', { level: 2, name: '1 opération' })
      expect(headers()).toEqual(['Statut', 'Opération', 'Équipement', 'Utilisateur', 'Cellule', 'Créée', 'Action'])
    } finally {
      Reflect.deleteProperty(window, 'matchMedia')
    }
  })

  it('shows card rows below 1024 px, with no table', async () => {
    installViewport(900)
    try {
      renderPage(fakeGateway())
      await screen.findByRole('heading', { level: 2, name: '2 réservations' })
      expect(document.querySelector('table')).toBeNull()
      expect(rows()).toHaveLength(2)
      expect(rows()[0]?.className).toBe('ag-item')
      expect(plain(rows()[0]?.textContent)).toContain('MM-001')
    } finally {
      Reflect.deleteProperty(window, 'matchMedia')
    }
  })

  it('puts « Opération en cours » as a second chip of the status cell when an operation is current', async () => {
    renderPage(fakeGateway({ reservations: ok(pageOf([reservation({ currentOperationId: OPERATION_ID })])) }))
    await screen.findByRole('heading', { level: 2, name: '1 réservation' })
    expect([...rows()[0]!.querySelectorAll('td:first-child .ag-chip')].map((chip) => plain(chip.textContent))).toEqual([expect.any(String), 'Opération en cours'])
  })

  it('tells the page from the collection in the count (3 against 143)', async () => {
    renderPage(fakeGateway({ reservations: ok(pageOf([R1, R2, reservation({ id: 'cccccccc-3333-4333-8333-333333333333' })])) }))
    expect(await screen.findByRole('heading', { level: 2, name: '3 réservations' })).toBeDefined()
    cleanup()
    renderPage(fakeGateway({ reservations: ok(pageOf([R1, R2], { page: 1, size: 20, totalItems: 143, totalPages: 8 })) }), { url: '/reservations-prets?page=2' })
    expect(await screen.findByRole('heading', { level: 2, name: '2 sur 143 réservations · page 2 de 8' })).toBeDefined()
  })

  it('puts the overdue loans first on the page shown, and says so', async () => {
    const onTime = loan({ id: 'dddddddd-4444-4444-8444-444444444444', status: 'ACTIVE', overdue: false })
    const late = loan({ id: 'eeeeeeee-5555-4555-8555-555555555555', status: 'ACTIVE', overdue: true })
    renderPage(fakeGateway({ loans: ok(pageOf([onTime, late])) }), { url: '/reservations-prets?vue=prets' })
    await screen.findByRole('heading', { level: 2, name: '2 prêts' })
    expect(plain(rows()[0]?.textContent)).toContain('En retard')
    expect(plain(rows()[1]?.textContent)).not.toContain('En retard')
    expect(screen.getByText('Retards en tête sur cette page.')).toBeDefined()
    // With no dossier in the address, the row opened is the first one on screen, not the server's first (QA #246 N5).
    expect(rows()[0]?.getAttribute('aria-current')).toBe('true')
    expect(rows()[1]?.getAttribute('aria-current')).toBeNull()
  })

  it('keeps the server order, with no note, when the overdue loans already lead', async () => {
    renderPage(fakeGateway(), { url: '/reservations-prets?vue=prets' })
    await screen.findByRole('heading', { level: 2, name: '2 prêts' })
    expect(screen.queryByText('Retards en tête sur cette page.')).toBeNull()
  })

  it('follows the row link from any cell of the row', async () => {
    const user = userEvent.setup()
    renderPage(fakeGateway())
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    await user.click(rows()[1]!.querySelector('td') as HTMLElement)
    expect(window.location.search).toBe(`?dossier=${R2.id}`)
    expect(document.activeElement).toBe(rowLink(1))
  })
})

describe('Réservations et prêts: loans', () => {
  it('says « Titulaire non nommé » when the server sends no holder summary', async () => {
    const plainLoan = { ...L1, holder: null }
    renderPage(fakeGateway({ loans: ok(pageOf([plainLoan])) }), { url: '/reservations-prets?vue=prets' })
    expect(await screen.findByRole('heading', { level: 2, name: '1 prêt' })).toBeDefined()
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Titulaire non nommé'))
    expect(plain(rows()[0]?.textContent)).toContain('Titulaire non nommé')
  })

  it('keeps an overdue loan borrowed: status, overdue mention, never available', async () => {
    renderPage(fakeGateway(), { url: '/reservations-prets?vue=prets' })
    await screen.findByRole('heading', { level: 2, name: '2 prêts' })
    const first = rows()[0] as HTMLElement
    expect(plain(first.textContent)).toContain('Retour en cours')
    expect(plain(first.textContent)).toContain('En retard')
    expect(plain(first.textContent)).toMatch(/En retard depuis/)
    await waitFor(() => expect(plain(dossier().textContent)).toContain("l'équipement reste emprunté"))
    const main = plain(document.querySelector('main')?.textContent)
    expect(main).toContain('Titulaire')
    expect(main).not.toMatch(/Disponible|Prêt à/)
  })

  it('does not call a completed loan overdue, whatever the flag says', async () => {
    renderPage(fakeGateway(), { url: `/reservations-prets?vue=prets&dossier=${L2.id}` })
    await screen.findByRole('heading', { level: 2, name: '2 prêts' })
    const second = rows()[1] as HTMLElement
    expect(plain(second.textContent)).toContain('Terminé')
    expect(plain(second.textContent)).not.toContain('En retard')
    await waitFor(() => expect(dossier()).toBeDefined())
    expect(plain(dossier().textContent)).not.toContain('En retard depuis')
  })

  it('heads the loan dossier with the server instant of the return, never a computed duration', async () => {
    renderPage(fakeGateway(), { url: `/reservations-prets?vue=prets&dossier=${L1.id}` })
    await screen.findByRole('heading', { level: 2, name: '2 prêts' })
    await waitFor(() => expect(dossier().querySelector('.ag-act-bigline')).not.toBeNull())
    let line = dossier().querySelector('.ag-act-bigline') as HTMLElement
    expect(line.querySelector('.ag-act-bigline__label')?.textContent).toBe('Retour prévu')
    expect(line.querySelector('time')?.getAttribute('dateTime')).toBe(L1.dueAt)
    expect(plain(line.textContent)).not.toMatch(/\b(jours?|heures?|min)\b/)
    cleanup()
    renderPage(fakeGateway(), { url: `/reservations-prets?vue=prets&dossier=${L2.id}` })
    await screen.findByRole('heading', { level: 2, name: '2 prêts' })
    await waitFor(() => expect(dossier().querySelector('.ag-act-bigline')).not.toBeNull())
    line = dossier().querySelector('.ag-act-bigline') as HTMLElement
    expect(line.querySelector('.ag-act-bigline__label')?.textContent).toBe('Retour confirmé')
    expect(line.querySelector('time')?.getAttribute('dateTime')).toBe(L2.returnedAt)
  })

  it('links the checkout and the current operation of a loan to their file', async () => {
    renderPage(fakeGateway(), { url: `/reservations-prets?vue=prets&dossier=${L1.id}` })
    await screen.findByRole('heading', { level: 2, name: '2 prêts' })
    await waitFor(() => expect(within(dossier()).getAllByRole('link', { name: "Ouvrir l'opération" }).length).toBeGreaterThan(0))
    const hrefs = within(dossier()).getAllByRole('link', { name: "Ouvrir l'opération" }).map((link) => link.getAttribute('href'))
    expect(hrefs).toContain(`/reservations-prets?vue=operations&dossier=${OPERATION_ID}`)
    expect(LOAN_ID).toBeTruthy()
  })
})

describe('Réservations et prêts: locker operations', () => {
  it('shows only the instants the server sent and says a missing step was not received', async () => {
    const op = operation({ status: 'COMMAND_ACKNOWLEDGED', doorOpenedAt: null, observationReceivedAt: null, confirmedAt: null, terminalAt: null, requiredAction: 'WAIT' })
    renderPage(fakeGateway({ operations: ok(pageOf([op])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Commande acquittée par la cellule'))
    const text = plain(dossier().textContent)
    expect(text).toContain('Porte ouverte observée')
    expect(text).toContain('Pas encore reçue')
    expect(text).toContain("Un accusé de commande ne prouve ni le déverrouillage ni l'ouverture.")
    // A step without an instant is never filled in from a later one, and the challenge steps do not apply.
    expect(text).toContain('Code affiché sur le casier · Sans objet')
    expect(text).not.toContain('déverrouillée')
  })

  it('calls a missing step of a terminal operation « Non reçue »', async () => {
    const op = operation({ status: 'ANOMALY', confirmedAt: null, observationReceivedAt: null, anomalyId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d' })
    renderPage(fakeGateway({ operations: ok(pageOf([op])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Non reçue'))
    expect(plain(dossier().textContent)).toContain('Anomalie constatée')
    expect(plain(dossier().textContent)).toContain('9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d')
  })

  it('labels a failure reason beside its code, in the sequence and in the technical details, in both languages', async () => {
    const op = operation({ status: 'FAILED', failureReason: 'LOCAL_PROOF_GUARD_FAILED', confirmedAt: null, observationReceivedAt: null })
    const fr = renderPage(fakeGateway({ operations: ok(pageOf([op])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Contrôle refusé au scan : tentative terminée'))
    expect(plain(dossier().textContent)).toContain('LOCAL_PROOF_GUARD_FAILED')
    expect(within(dossier()).queryByRole('button', { name: /déverrouill|unlock/i })).toBeNull()
    fr.unmount()

    renderPage(fakeGateway({ operations: ok(pageOf([op])) }), { url: '/reservations-prets?vue=operations', locale: 'en' })
    await screen.findByRole('heading', { level: 2, name: '1 operation' })
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Check refused at the scan: attempt ended'))
    expect(plain(dossier().textContent)).toContain('LOCAL_PROOF_GUARD_FAILED')
    expect(within(dossier()).queryByRole('button', { name: /déverrouill|unlock/i })).toBeNull()
  })

  it('does not read « no loan » on a confirmed checkout: the loan names the operation (08), nothing is inferred', async () => {
    const op = operation({ type: 'CHECKOUT', status: 'CONFIRMED', loanId: null })
    renderPage(fakeGateway({ operations: ok(pageOf([op])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    await waitFor(() => expect(plain(dossier().textContent)).toContain("c'est le prêt qui désigne cette opération"))
    expect(within(dossier()).queryByRole('link', { name: 'Ouvrir le prêt' })).toBeNull()
    expect(plain(dossier().textContent)).toContain('Aucun prêt n\'est déduit.')
  })

  it.each(['FAILED', 'EXPIRED'])('reads « Aucun » for a %s checkout: no loan exists, none is implied', async (status) => {
    const op = operation({ type: 'CHECKOUT', status, loanId: null, confirmedAt: null })
    renderPage(fakeGateway({ operations: ok(pageOf([op])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Prêt lié'))
    expect(plain(dossier().textContent)).not.toContain("c'est le prêt qui désigne cette opération")
  })

  it('shows an unknown failure reason as the code alone, with no invented label', async () => {
    const op = operation({ status: 'EXPIRED', failureReason: 'FUTURE_REASON', confirmedAt: null })
    renderPage(fakeGateway({ operations: ok(pageOf([op])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    await waitFor(() => expect(plain(dossier().textContent)).toContain('FUTURE_REASON'))
    expect(dossier().querySelector('.ag-kvs__label')).toBeNull()
  })

  it('names the equipment, the user and the cell from the R7 summaries, with no catalog read', async () => {
    const catalog = fakeCatalogGateway({})
    const gateway = fakeGateway()
    renderPage(gateway, { url: '/reservations-prets?vue=operations', catalogGateway: catalog })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    // The row: the operation on one line (type and equipment code) and the user by name only.
    expect(plain(rows()[0]?.textContent)).toContain('Retrait · MM-001')
    expect(plain(rows()[0]?.textContent)).toContain('Technicien Démo')
    expect(plain(rows()[0]?.textContent)).not.toContain('identifiant seulement')
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Cellule de l’opérationCellule A1 · AEGIS-DEMO-01'))
    expect(plain(dossier().textContent)).toContain('Technicien Démo')
    expect(plain(dossier().textContent)).not.toContain('Libellés non résolus')
    expect(catalog.getAsset).not.toHaveBeenCalled()
  })

  it('does not name the cell of an operation after the asset moved: the current placement is labelled as such', async () => {
    const moved = { ...assetSummary, placement: { lockerId: '3d4e5f60-7182-4a93-8ba4-c5d6e7f80912', lockerCode: 'AEGIS-DEMO-01', compartmentId: 'aaaaaaaa-0000-4000-8000-000000000002', compartmentCode: 'A2' } }
    renderPage(fakeGateway({ operations: ok(pageOf([operation({ asset: moved })])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    await waitFor(() => expect(plain(dossier().textContent)).toContain("Placement actuel de l'équipement"))
    expect(plain(dossier().textContent)).toContain('AEGIS-DEMO-01 · Cellule A2')
    // The operation's own cell comes from its compartmentId, never from where the asset is now.
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Cellule de l’opérationCellule A1 · AEGIS-DEMO-01'))
  })

  it('shows an asset with no placement without inventing one', async () => {
    renderPage(fakeGateway({ operations: ok(pageOf([operation({ asset: { ...assetSummary, placement: null } })])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Aucun placement connu'))
    await waitFor(() => expect(plain(dossier().textContent)).toContain('Cellule A1 · AEGIS-DEMO-01'))
  })

  it('shows an unknown status as not recognized, never as a known state', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const op = operation({ status: 'PAUSED' })
    renderPage(fakeGateway({ operations: ok(pageOf([op])) }), { url: '/reservations-prets?vue=operations' })
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    expect(plain(rows()[0]?.textContent)).toContain('Non reconnu par cette version')
  })

  it('asks the operations list with the equipment filter when linked from a reservation', async () => {
    const user = userEvent.setup()
    const gateway = fakeGateway({ reservations: ok(pageOf([R2])) })
    renderPage(gateway, { url: `/reservations-prets?dossier=${R2.id}` })
    await screen.findByRole('heading', { level: 2, name: '1 réservation' })
    const link = await screen.findByRole('link', { name: 'Voir les opérations de cet équipement' })
    expect(plain(dossier().textContent)).toContain("Aucun prêt n'est déduit d'une réservation.")
    await user.click(link)
    expect(window.location.search).toBe(`?vue=operations&equipement=${ASSET_ID}`)
    await waitFor(() => expect(gateway.listLockerOperations).toHaveBeenCalled())
    expect((gateway.listLockerOperations.mock.calls[0] as unknown as [string, Record<string, unknown>])[1]).toMatchObject({ assetId: ASSET_ID })
  })
})

describe('Réservations et prêts: failures', () => {
  it('shows a service error with its trace id and a retry, not an empty list', async () => {
    const user = userEvent.setup()
    const gateway = fakeGateway({ reservations: problem(500, 'INTERNAL_ERROR', 'trace-svc-1') })
    renderPage(gateway)
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText("Le service n'a pas pu fournir ces données.")).toBeDefined()
    expect(within(alert).getByText('trace-svc-1')).toBeDefined()
    expect(screen.queryByText('Aucune réservation enregistrée.')).toBeNull()
    expect(document.querySelector('.ag-dossier')).toBeNull()
    await user.click(within(alert).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(gateway.listReservations).toHaveBeenCalledTimes(2))
  })

  it('reads a 404 of a list as a service error with its trace id, never as empty or not yet available', async () => {
    renderPage(fakeGateway({ loans: problem(404, 'RESOURCE_NOT_FOUND', 'trace-404-list') }), { url: '/reservations-prets?vue=prets' })
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText("Le service n'a pas pu fournir ces données.")).toBeDefined()
    expect(within(alert).getByText('trace-404-list')).toBeDefined()
    const text = plain(document.querySelector('main')?.textContent)
    expect(text).not.toMatch(/Aucun prêt|0 prêt|bientôt|pas encore disponible|Dossier introuvable/)
  })

  it('reports a forbidden account with no data and no retry', async () => {
    renderPage(fakeGateway({ reservations: problem(403, 'FORBIDDEN') }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText("Votre compte n'a pas accès aux réservations et aux prêts.")).toBeDefined()
    expect(within(alert).queryByRole('button')).toBeNull()
  })

  it('reports an unreachable service as a warning without a trace id', async () => {
    renderPage(fakeGateway({ reservations: offline }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Connexion au service impossible.')).toBeDefined()
    expect(alert.querySelector('code')).toBeNull()
  })

  it('returns to sign-in on a 401 and shows no data', async () => {
    renderPage(fakeGateway({ reservations: problem(401, 'AUTH_TOKEN_EXPIRED') }))
    await waitFor(() => expect(window.location.pathname).toBe('/connexion'))
    expect(screen.queryByText('2 réservations')).toBeNull()
  })

  it('shows « Dossier introuvable » for a missing file and keeps the list usable', async () => {
    const user = userEvent.setup()
    const missing = 'cccccccc-3333-4333-8333-333333333333'
    renderPage(fakeGateway(), { url: `/reservations-prets?dossier=${missing}` })
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    expect(await screen.findByText('Dossier introuvable.')).toBeDefined()
    expect(rows()).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Retour à la liste' }))
    expect(window.location.search).toBe('')
  })

  it('keeps the data and says it is not up to date when a refresh fails', async () => {
    const user = userEvent.setup()
    let fail = false
    const gateway = fakeGateway({ reservations: async () => (fail ? problem(500, 'INTERNAL_ERROR') : ok(pageOf([R1, R2]))) })
    renderPage(gateway)
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    fail = true
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    expect(await screen.findByText('Données non actualisées.')).toBeDefined()
    expect(rows()).toHaveLength(2)
  })

  it('shows loading placeholders and announces the load, without a count', async () => {
    let release: (value: GatewayResult<TransactionPage<ReservationView>>) => void = () => {}
    const gateway = fakeGateway({ reservations: () => new Promise((resolveList) => (release = resolveList)) })
    renderPage(gateway)
    const list = (await screen.findByRole('heading', { level: 2, name: 'Réservations' })).closest('section') as HTMLElement
    expect(list.getAttribute('aria-busy')).toBe('true')
    expect(document.querySelector('.ag-skel')).not.toBeNull()
    release(ok(pageOf([R1])))
    expect(await screen.findByRole('heading', { level: 2, name: '1 réservation' })).toBeDefined()
  })
})

describe('Réservations et prêts: navigation, keyboard and language', () => {
  it('moves between the three views with real links and marks the current one', async () => {
    const user = userEvent.setup()
    renderPage(fakeGateway())
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    const tabs = screen.getByRole('navigation', { name: 'Vues' })
    expect(within(tabs).getByRole('link', { name: 'Réservations' }).getAttribute('aria-current')).toBe('page')
    await user.click(within(tabs).getByRole('link', { name: 'Opérations physiques' }))
    expect(window.location.search).toBe('?vue=operations')
    await screen.findByRole('heading', { level: 2, name: '1 opération' })
    expect(within(tabs).getByRole('link', { name: 'Opérations physiques' }).getAttribute('aria-current')).toBe('page')
  })

  it('never shows, counts or selects the previous view rows while another view loads', async () => {
    const user = userEvent.setup()
    let releaseLoans: (value: GatewayResult<TransactionPage<LoanView>>) => void = () => undefined
    const gateway = fakeGateway({ loans: () => new Promise((resolveLoans) => (releaseLoans = resolveLoans)) })
    renderPage(gateway)
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    const tabs = screen.getByRole('navigation', { name: 'Vues' })
    await user.click(within(tabs).getByRole('link', { name: 'Prêts' }))
    expect(window.location.search).toBe('?vue=prets')
    await waitFor(() => expect(screen.queryByRole('heading', { level: 2, name: '2 réservations' })).toBeNull())
    expect(screen.queryByRole('heading', { level: 2, name: /prêts?$/ })).toBeNull()
    expect(document.body.textContent).not.toContain(R1.asset.assetCode)
    expect(gateway.getLoan).not.toHaveBeenCalled()
    releaseLoans(ok(pageOf([L1, L2])))
    await screen.findByRole('heading', { level: 2, name: '2 prêts' })
    await waitFor(() => expect(gateway.getLoan).toHaveBeenCalled())
    for (const call of gateway.getLoan.mock.calls) expect(call[1]).not.toBe(R1.id)
  })

  it('is reachable from the sidebar and starts keyboard order with the skip link, then the page', async () => {
    const user = userEvent.setup()
    renderPage(fakeGateway(), { url: '/equipements' })
    const sidebar = screen.getAllByRole('navigation', { name: 'Sections' })[0] as HTMLElement
    // The « Activité » entry of the bar opens its first section, Réservations et prêts.
    await user.click(within(sidebar).getByRole('link', { name: /^Activité/ }))
    expect(window.location.pathname).toBe('/reservations-prets')
    await screen.findByRole('heading', { level: 1, name: 'Activité réservations et prêts' })
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }))
  })

  it('has a scrolling dossier that the keyboard can reach and fields with visible labels', async () => {
    renderPage(fakeGateway())
    await screen.findByRole('heading', { level: 2, name: '2 réservations' })
    await waitFor(() => expect(dossier()).not.toBeNull())
    expect(dossier().getAttribute('role')).toBe('group')
    expect(dossier().getAttribute('aria-labelledby')).toBeTruthy()
    for (const label of ['Statut', 'Équipement', 'Du (inclus)', 'Au (inclus)']) expect(screen.getByLabelText(label)).toBeDefined()
  })

  it('is fully translated in English, with the same structure and no French left', async () => {
    renderPage(fakeGateway(), { locale: 'en', url: '/reservations-prets?vue=prets' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Activity reservations and loans' })).toBeDefined()
    expect(await screen.findByRole('heading', { level: 2, name: '2 loans' })).toBeDefined()
    expect(document.title).toBe('Reservations and loans — Aegis Manager')
    await waitFor(() => expect(plain(dossier().textContent)).toContain('the equipment stays borrowed'))
    const text = plain(document.querySelector('main')?.textContent)
    expect(text).toContain('Holder')
    expect(text).toContain('Overdue')
    expect(text).not.toMatch(/Titulaire|Prêt|Réservation|Chronologie|retard/)
    expect(screen.getByRole('navigation', { name: 'Views' })).toBeDefined()
  })
})

// The unconfigured gateway fails as unreachable: the page then says so instead of showing an empty list.
describe('without a configured gateway', () => {
  it('reports the service as unreachable', async () => {
    renderPage(unconfiguredTransactionGateway)
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Connexion au service impossible.')).toBeDefined()
  })
})
