import { cleanup, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient, READ_STALE_MS } from '../api/serverState'
import { App } from '../app/App'
import { parseAnomalyView } from '../features/anomalies/contractParsers'
import type { AnomalyPage } from '../features/anomalies/contract'
import { anomalyPageOf, anomalyView, fakeAnomalyGateway } from '../features/anomalies/testFixtures'
import { unconfiguredAuthGateway, type AuthGateway, type GatewayResult } from '../features/auth/authGateway'
import { createSessionStore } from '../features/auth/session'
import { adminProfile, problemBody, sessionStubs } from '../features/auth/testFixtures'
import type { AdminLockerPage, AdminLockerView } from '../features/custody/contract'
import { fakeCustodyGateway } from '../features/custody/testFixtures'
import type { LockerStatus } from '../features/lockers/contract'
import { A1, A2, DEMO_LOCKER_ID, lockerStatus, NEVER_SEEN, OFFLINE } from '../features/lockers/testFixtures'
import { LOCKER_STATUS_REFRESH_MS } from '../features/lockers/useLockerStatus'
import { IN_PROGRESS_OPERATION_STATUSES } from '../features/overview/overviewModel'
import { parseLoanView, parseLockerOperationView, parseReservationView } from '../features/transactions/contractParsers'
import type { LoanStatus, LoanView, LockerOperationStatus, LockerOperationView, ReservationView, TransactionPage } from '../features/transactions/contract'
import { ASSET_ID, loanView, lockerOperationView, reservationView } from '../features/transactions/testFixtures'
import type { TransactionGateway } from '../features/transactions/transactionGateway'
import type { Locale } from '../i18n/locale'
import { installDialogPolyfill } from '../test/dialog'
import { installMatchMedia } from '../test/matchMedia'
import { renderWithProviders } from '../test/renderApp'

configure({ asyncUtilTimeout: 4000 })

const authGateway: AuthGateway = { ...unconfiguredAuthGateway, ...sessionStubs, currentProfile: async () => ({ kind: 'ok', value: adminProfile, requestId: null }) }
const plain = (value: string | null | undefined) => (value ?? '').replace(/[\u00A0\u202F]/g, ' ')
const ok = <T,>(value: T): GatewayResult<T> => ({ kind: 'ok', value, requestId: 'req-ov' })
const problem = (status: number, code: string, traceId = 'trace-0001') => ({ kind: 'httpProblem', status, problem: problemBody(status, code, { traceId }), retryAfter: null, requestId: 'req-x' }) as const
const offline = { kind: 'network', reason: 'offline' } as const

const must = <T,>(value: T | null): T => {
  if (value === null) throw new Error('fixture breaks the contract')
  return value
}
const anomaly = (overrides: Record<string, unknown> = {}) => must(parseAnomalyView(anomalyView({ compartmentId: A1.id, ...overrides })))
const reservation = (overrides: Record<string, unknown> = {}): ReservationView => must(parseReservationView(reservationView(overrides)))
const loan = (overrides: Record<string, unknown> = {}): LoanView => must(parseLoanView(loanView(overrides)))
const operation = (overrides: Record<string, unknown> = {}): LockerOperationView => must(parseLockerOperationView(lockerOperationView({ status: 'COMMAND_ACKNOWLEDGED', terminalAt: null, confirmedAt: null, compartmentId: A1.id, expiresAt: '2026-11-10T19:13:00Z', ...overrides })))
const pageOf = <T,>(items: T[], totalItems = items.length): TransactionPage<T> => ({ items, page: 0, size: 100, totalItems, totalPages: totalItems > items.length ? 2 : 1 })
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const ADMIN_LOCKER: AdminLockerView = {
  id: DEMO_LOCKER_ID,
  code: 'AEGIS-DEMO-01',
  name: 'Casier de démonstration',
  topology: 'HUB_CELL',
  compartments: [
    { id: A1.id, code: 'A1', enabled: true, currentAsset: { id: ASSET_ID, assetCode: 'MM-001' } },
    { id: A2.id, code: 'A2', enabled: true, currentAsset: null },
  ],
}
const lockerPage = (items: AdminLockerView[] = [ADMIN_LOCKER]): AdminLockerPage => ({ items, page: 0, size: 100, totalItems: items.length, totalPages: 1 })

type Answer<T> = GatewayResult<T> | (() => Promise<GatewayResult<T>>)
const resolve = async <T,>(answer: Answer<T>): Promise<GatewayResult<T>> => (typeof answer === 'function' ? answer() : answer)

interface Script {
  anomalies?: Answer<AnomalyPage>
  loans?: Partial<Record<LoanStatus, Answer<TransactionPage<LoanView>>>>
  operations?: Partial<Record<LockerOperationStatus, Answer<TransactionPage<LockerOperationView>>>>
  reservations?: Answer<TransactionPage<ReservationView>>
  lockers?: Answer<AdminLockerPage>
  status?: Answer<LockerStatus>
}

/** The nominal lab of the design: one high anomaly, one overdue loan, one operation in progress, one active reservation. */
const NOMINAL: Required<Script> = {
  anomalies: ok(anomalyPageOf([anomaly()])),
  loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([loan({ id: id(1), status: 'RETURN_PENDING', overdue: true, dueAt: '2026-11-10T17:30:00Z' })])) },
  operations: { COMMAND_ACKNOWLEDGED: ok(pageOf([operation({ id: id(2) })])) },
  reservations: ok(pageOf([reservation({ id: id(3), reservedUntil: '2026-11-10T21:30:00Z' })])),
  lockers: ok(lockerPage()),
  status: ok(lockerStatus()),
}

function gateways(script: Script = {}) {
  const s = { ...NOMINAL, ...script }
  const transactionGateway = {
    listReservations: vi.fn(async () => resolve(s.reservations)),
    getReservation: vi.fn(async () => offline),
    listLoans: vi.fn(async (_token: string, query: { status?: LoanStatus }) => resolve(s.loans[query.status as LoanStatus] ?? ok(pageOf<LoanView>([])))),
    getLoan: vi.fn(async () => offline),
    listLockerOperations: vi.fn(async (_token: string, query: { status?: LockerOperationStatus }) => resolve(s.operations[query.status as LockerOperationStatus] ?? ok(pageOf<LockerOperationView>([])))),
    getLockerOperation: vi.fn(async () => offline),
  }
  const anomalyGateway = fakeAnomalyGateway({ listAnomalies: async () => resolve(s.anomalies) })
  const custodyGateway = fakeCustodyGateway({ listLockers: async () => resolve(s.lockers) })
  const lockerGateway = { getStatus: vi.fn(async () => resolve(s.status)), openCompartment: vi.fn() }
  return { transactionGateway: transactionGateway as unknown as TransactionGateway & typeof transactionGateway, anomalyGateway, custodyGateway, lockerGateway }
}

function renderWith(fakes = gateways(), options: { locale?: Locale; url?: string } = {}) {
  const session = createSessionStore()
  session.start({ accessToken: 'token-value', expiresAt: '2026-11-11T20:30:00Z', expiresIn: 3600, profile: adminProfile })
  window.history.replaceState(null, '', options.url ?? '/vue-d-ensemble')
  const queryClient = createQueryClient()
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } })
  const rendered = renderWithProviders(<App />, { gateway: authGateway, session, queryClient, locale: options.locale ?? 'fr', ...fakes })
  return { ...rendered, fakes, queryClient }
}

const block = (name: string) => screen.getByRole('region', { name })
const blockText = (name: string) => plain(block(name).textContent)
/** The top of Aujourd'hui: the figure and the lead card. */
const top = () => block('Ce qui demande une intervention')
const topText = () => plain(top().textContent)
const leadCard = () => top().querySelector('.ag-card--lead') as HTMLElement
const activityEntry = () => within(screen.getAllByRole('navigation', { name: 'Sections' })[0] as HTMLElement).getByRole('link', { name: /^Activité/ })

beforeAll(installDialogPolyfill)
beforeEach(() => {
  installMatchMedia(window, false)
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  window.history.replaceState(null, '', '/')
})

describe("Vue d'ensemble: the five blocks", () => {
  it('shows the blocks in the priority order, with the server counts and the rows the design approves', async () => {
    renderWith()
    expect(await screen.findByRole('heading', { level: 1, name: /^Aegis\s+aujourd'hui$/ })).toBeDefined()
    expect(document.title).toBe("Vue d'ensemble — Aegis Manager")
    await waitFor(() => expect(blockText('Anomalies ouvertes')).toContain('1 ouverte'))
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Anomalies ouvertes', 'Prêts en retard', 'Casiers', 'Opérations en cours', 'Réservations actives'])

    const anomalies = blockText('Anomalies ouvertes')
    expect(anomalies).toContain('Gravité élevée')
    expect(anomalies).toContain('Équipement attendu non observé')
    // Cell code and equipment code come from the locker list (G3), the detection time from the lab zone.
    expect(anomalies).toContain('Cellule A1 · MM-001 · Détectée')

    await waitFor(() => expect(blockText('Prêts en retard')).toContain('1 observé en retard'))
    const loans = blockText('Prêts en retard')
    expect(loans).toContain('Retour en cours')
    expect(loans).toContain('En retard')
    expect(loans).toContain('En retard depuis')
    expect(loans).toContain('Technicien Démo')
    expect(loans).not.toContain('Titulaire')

    await waitFor(() => expect(blockText('Casiers')).toContain('AEGIS-DEMO-01'))
    const locker = blockText('Casiers')
    expect(locker).toContain('En ligne')
    expect(locker).toContain('Porte fermée · Verrouillée')
    expect(locker).toContain('MM-001')
    expect(locker).toContain('Aucun équipement placé')
    expect(locker).toContain("Cette lecture n'autorise aucune ouverture.")

    await waitFor(() => expect(blockText('Opérations en cours')).toContain('1 observée en cours'))
    const operations = blockText('Opérations en cours')
    expect(operations).toContain('Commande acquittée')
    expect(operations).toContain('Retrait · MM-001')
    expect(operations).toContain('Cellule A1 · Expire à 14 h 13')
    expect(operations).toContain("Un accusé de commande ne prouve ni le déverrouillage ni l'ouverture.")

    await waitFor(() => expect(blockText('Réservations actives')).toContain('1 active'))
    expect(blockText('Réservations actives')).toContain('Jusqu’à')
  })

  it('links every row and every foot into the page that owns the dossier, and offers only the acknowledgement of an open anomaly', async () => {
    renderWith()
    await waitFor(() => expect(blockText('Réservations actives')).toContain('1 active'))
    await waitFor(() => expect(blockText('Opérations en cours')).toContain('1 observée en cours'))
    const hrefs = (name: string) => within(block(name)).getAllByRole('link').map((link) => link.getAttribute('href'))
    expect(hrefs('Anomalies ouvertes')).toEqual([`/anomalies?anomalie=8a9b0c1d-2e3f-4a5b-9c6d-7e8f9a0b1c2d`, '/anomalies'])
    expect(within(block('Anomalies ouvertes')).getByRole('link', { name: "Voir l'anomalie" })).toBeDefined()
    expect(within(block('Prêts en retard')).getAllByRole('link')[0]?.textContent).toContain('Ouvrir le prêt')
    expect(hrefs('Prêts en retard')).toEqual([`/reservations-prets?vue=prets&dossier=${id(1)}`, '/reservations-prets?vue=prets'])
    expect(hrefs('Casiers')).toEqual(['/casiers'])
    expect(hrefs('Opérations en cours')).toEqual([`/reservations-prets?vue=operations&dossier=${id(2)}`, '/reservations-prets?vue=operations'])
    expect(hrefs('Réservations actives')).toEqual([`/reservations-prets?statut=ACTIVE&dossier=${id(3)}`, '/reservations-prets?statut=ACTIVE'])

    const main = document.querySelector('main') as HTMLElement
    const buttons = within(main).queryAllByRole('button').map((button) => plain(button.textContent))
    // « Aide » lives in the bar; the lead card offers the same acknowledgement as the row, under the same name.
    expect(buttons).toEqual(['Actualiser', 'Reconnaître', 'Reconnaître'])
    expect(within(top()).getByRole('button', { name: /^Reconnaître\s:\sÉquipement attendu non observé$/ })).toBeDefined()
    expect(within(block('Anomalies ouvertes')).getByRole('button', { name: /^Reconnaître\s:\sÉquipement attendu non observé$/ })).toBeDefined()
    expect(within(top()).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/anomalies?anomalie=8a9b0c1d-2e3f-4a5b-9c6d-7e8f9a0b1c2d'])
    expect(plain(main.textContent)).not.toMatch(/terminer|confirmer le|forcer|ouvrir la|résoudre|annuler|supprimer|CANCEL_RESERVATION/i)
  })

  it('tabs through the links in the priority order of the blocks', async () => {
    const user = userEvent.setup()
    renderWith()
    await waitFor(() => expect(blockText('Réservations actives')).toContain('1 active'))
    await waitFor(() => expect(blockText('Opérations en cours')).toContain('1 observée en cours'))
    const links = [...document.querySelectorAll<HTMLAnchorElement>('main a[href]')].map((link) => link.getAttribute('href'))
    // The lead card first, then the five tiles of the band, then the blocks in their order.
    expect(links[0]).toBe('/anomalies?anomalie=8a9b0c1d-2e3f-4a5b-9c6d-7e8f9a0b1c2d')
    expect(links.slice(1, 6)).toEqual(['/anomalies', '/reservations-prets?vue=prets&statut=ACTIVE', '/casiers', '/reservations-prets?vue=operations', '/reservations-prets?statut=ACTIVE'])
    expect(links.slice(6).map((href) => href?.split('?')[0])).toEqual(['/anomalies', '/anomalies', '/reservations-prets', '/reservations-prets', '/casiers', '/reservations-prets', '/reservations-prets', '/reservations-prets', '/reservations-prets'])
    await user.tab()
    expect(document.activeElement?.textContent).toBe('Aller au contenu principal')
  })

  it('reads each route once at the widths the contract allows, with no sort and no invented filter', async () => {
    const fakes = gateways()
    renderWith(fakes)
    await waitFor(() => expect(blockText('Casiers')).toContain('En ligne'))
    await waitFor(() => expect(fakes.transactionGateway.listLockerOperations).toHaveBeenCalledTimes(7))
    expect(fakes.anomalyGateway.listAnomalies.mock.calls.map((call) => call[1])).toEqual([{ status: 'OPEN', page: 0, size: 100 }])
    expect(fakes.transactionGateway.listLoans.mock.calls.map((call) => (call as unknown[])[1])).toEqual([
      { status: 'ACTIVE', page: 0, size: 100 },
      { status: 'RETURN_PENDING', page: 0, size: 100 },
    ])
    expect(fakes.transactionGateway.listLockerOperations.mock.calls.map((call) => (call as unknown[])[1])).toEqual(IN_PROGRESS_OPERATION_STATUSES.map((status) => ({ status, page: 0, size: 100 })))
    expect(fakes.transactionGateway.listReservations.mock.calls.map((call) => (call as unknown[])[1])).toEqual([{ status: 'ACTIVE', page: 0, size: 5 }])
    expect(fakes.custodyGateway.listLockers).toHaveBeenCalledTimes(1)
    expect(fakes.lockerGateway.getStatus).toHaveBeenCalledTimes(1)
    // No detail read and no write: the page lists, it does not open or change anything.
    expect(fakes.transactionGateway.getReservation).not.toHaveBeenCalled()
    expect(fakes.transactionGateway.getLoan).not.toHaveBeenCalled()
    expect(fakes.transactionGateway.getLockerOperation).not.toHaveBeenCalled()
    expect(fakes.anomalyGateway.getAnomaly).not.toHaveBeenCalled()
    expect(fakes.anomalyGateway.acknowledge).not.toHaveBeenCalled()
  })

  it('says when it was updated in the laboratory zone, and which zone that is', async () => {
    renderWith()
    await waitFor(() => expect(document.querySelector('.ag-refresh__time')?.textContent).toMatch(/^Lu à /))
    expect(plain(document.querySelector('.ag-refresh__time')?.textContent)).toMatch(/\b(HNE|HAE)\b/)
    expect(plain(document.querySelector('main')?.textContent)).toContain('Heures du laboratoire : America/Toronto')
  })
})

describe("Vue d'ensemble: authoritative counts", () => {
  it('counts the anomalies with the server total, not with the rows it previews', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([anomaly({ id: id(10) }), anomaly({ id: id(11) })], { totalItems: 12, totalPages: 1 })) }))
    await waitFor(() => expect(blockText('Anomalies ouvertes')).toContain('12 ouvertes'))
    expect(blockText('Anomalies ouvertes')).toContain('Affichage de 2 sur 12.')
  })

  it('previews five rows of a longer list and says how many exist', async () => {
    const many = Array.from({ length: 8 }, (_, index) => anomaly({ id: id(20 + index) }))
    renderWith(gateways({ anomalies: ok(anomalyPageOf(many)) }))
    await waitFor(() => expect(blockText('Anomalies ouvertes')).toContain('8 ouvertes'))
    expect(within(block('Anomalies ouvertes')).getAllByRole('link')).toHaveLength(6)
    expect(blockText('Anomalies ouvertes')).toContain('Affichage de 5 sur 8.')
  })

  it('counts the reservations with the server total, and the operations as the distinct ones observed', async () => {
    renderWith(
      gateways({
        reservations: ok(pageOf([reservation({ id: id(3) })], 14)),
        operations: { REQUESTED: ok(pageOf([operation({ id: id(4), status: 'REQUESTED' })], 1)), DOOR_OPENED: ok(pageOf([operation({ id: id(5), status: 'DOOR_OPENED' })], 1)) },
      }),
    )
    await waitFor(() => expect(blockText('Réservations actives')).toContain('14 actives'))
    await waitFor(() => expect(blockText('Opérations en cours')).toContain('2 observées en cours'))
    expect(blockText('Opérations en cours')).toContain('Porte ouverte')
    // The caveat of successive reads is said once, in the page help, not in each module (contract §1.4).
    expect(blockText('Opérations en cours')).not.toContain('Chaque statut est lu par une requête distincte')
    expect(plain(document.querySelector('.ag-help-panel')?.textContent)).toContain("Chaque statut est lu par une requête distincte, pas au même instant : un élément qui change de statut entre deux lectures n'est compté qu'une fois, et peut manquer.")
  })

  it('shows one operation, not an exact 2, when it changed status between the two reads that saw it', async () => {
    renderWith(
      gateways({
        operations: { AUTHORIZED: ok(pageOf([operation({ id: id(4), status: 'AUTHORIZED' })], 1)), COMMAND_SENT: ok(pageOf([operation({ id: id(4), status: 'COMMAND_SENT' })], 1)) },
      }),
    )
    await waitFor(() => expect(blockText('Opérations en cours')).toContain('1 observée en cours'))
    const operations = blockText('Opérations en cours')
    expect(operations).not.toMatch(/\b2\b.*en cours/)
    expect(within(block('Opérations en cours')).getAllByRole('link')).toHaveLength(2)
  })

  it('gives no total of operations when a status holds more than one page', async () => {
    renderWith(gateways({ operations: { REQUESTED: ok(pageOf([operation({ id: id(4), status: 'REQUESTED' })], 240)) } }))
    await waitFor(() => expect(blockText('Opérations en cours')).toContain('1 en cours parmi les opérations lues'))
    expect(blockText('Opérations en cours')).toContain('Un état compte plus de 100 opérations : seules les plus récentes ont été lues.')
    expect(blockText('Opérations en cours')).not.toContain('240')
  })

  it('takes the overdue loans from the server flag: a loan past its due date that the server does not flag is not overdue', async () => {
    renderWith(gateways({ loans: { ACTIVE: ok(pageOf([loan({ id: id(6), overdue: false, dueAt: '2020-01-01T00:00:00Z' })])), RETURN_PENDING: ok(pageOf([])) } }))
    await waitFor(() => expect(blockText('Prêts en retard')).toContain('Aucun prêt en retard observé.'))
    expect(blockText('Prêts en retard')).not.toContain('En retard depuis')
  })

  it('covers only the loans read, never a total, when one loan status could not be read', async () => {
    renderWith(gateways({ loans: { ACTIVE: ok(pageOf([loan({ id: id(6), overdue: true })])), RETURN_PENDING: offline } }))
    await waitFor(() => expect(blockText('Prêts en retard')).toContain('1 en retard parmi les prêts lus'))
    const loans = blockText('Prêts en retard')
    expect(loans).toContain('Lecture incomplète.')
    expect(loans).toContain('Les prêts au statut Retour en cours n\'ont pas pu être lus. Le nombre affiché ne porte que sur les prêts lus.')
    expect(within(block('Prêts en retard')).getByRole('button', { name: 'Réessayer' })).toBeDefined()
  })

  it('covers only the loans read when a status holds more loans than the page read, and never « none » for an unread remainder', async () => {
    renderWith(gateways({ loans: { ACTIVE: ok(pageOf([loan({ id: id(6), overdue: false })], 240)), RETURN_PENDING: ok(pageOf([])) } }))
    await waitFor(() => expect(blockText('Prêts en retard')).toContain('Aucun retard dans les prêts lus.'))
    const loans = blockText('Prêts en retard')
    expect(loans).not.toContain('Aucun prêt en retard observé.')
    expect(loans).toContain('Seuls 1 prêts sur 240 ont été lus, les plus récents. Le nombre affiché ne porte que sur les prêts lus.')
  })

  it('covers only the operations read, and names how many statuses could not be read', async () => {
    renderWith(gateways({ operations: { REQUESTED: ok(pageOf([operation({ id: id(4), status: 'REQUESTED' })], 1)), AUTHORIZED: problem(500, 'INTERNAL_ERROR'), COMMAND_SENT: offline } }))
    await waitFor(() => expect(blockText('Opérations en cours')).toContain('1 en cours parmi les opérations lues'))
    expect(blockText('Opérations en cours')).toContain("2 des 7 états d'opération n'ont pas pu être lus. Le nombre affiché ne porte que sur les opérations lues.")
  })

  it('says « none » only when every read answered with nothing', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])), loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([])) }, operations: {}, reservations: ok(pageOf([])) }))
    await waitFor(() => expect(blockText('Anomalies ouvertes')).toContain('Aucune anomalie ouverte.'))
    await waitFor(() => expect(blockText('Prêts en retard')).toContain('Aucun prêt en retard observé.'))
    await waitFor(() => expect(blockText('Opérations en cours')).toContain('Aucune opération physique observée en cours.'))
    await waitFor(() => expect(blockText('Réservations actives')).toContain('Aucune réservation active.'))
    // The locker keeps its own line when everything else is clear.
    await waitFor(() => expect(blockText('Casiers')).toContain('AEGIS-DEMO-01'))
  })
})

describe("Vue d'ensemble: independent blocks", () => {
  it('keeps the other blocks readable when one route fails, and shows the failure with its trace id instead of a zero', async () => {
    renderWith(gateways({ reservations: problem(500, 'INTERNAL_ERROR', 'trace-reservations') }))
    await waitFor(() => expect(blockText('Réservations actives')).toContain("Le service n'a pas pu fournir ces données."))
    const reservations = blockText('Réservations actives')
    expect(reservations).toContain('trace-reservations')
    expect(reservations).not.toContain('Aucune réservation active.')
    expect(reservations).not.toMatch(/\b0\b/)
    expect(within(block('Réservations actives')).queryByRole('link')).toBeNull()
    expect(blockText('Anomalies ouvertes')).toContain('1 ouverte')
    await waitFor(() => expect(blockText('Prêts en retard')).toContain('1 observé en retard'))
    expect(blockText('Casiers')).toContain('En ligne')
  })

  it('reads a 404 RESOURCE_NOT_FOUND of a list as a service error, never as « none » or « not yet available »', async () => {
    renderWith(gateways({ anomalies: problem(404, 'RESOURCE_NOT_FOUND', 'trace-404') }))
    await waitFor(() => expect(blockText('Anomalies ouvertes')).toContain("Le service n'a pas pu fournir ces données."))
    const anomalies = blockText('Anomalies ouvertes')
    expect(anomalies).toContain('trace-404')
    expect(anomalies).not.toContain('Aucune anomalie ouverte.')
    expect(anomalies).not.toMatch(/introuvable|bientôt|disponible/i)
    await waitFor(() => expect(blockText('Prêts en retard')).toContain('1 observé en retard'))
  })

  it('shows a network failure of every loan read as unreachable, not as « no overdue loan »', async () => {
    renderWith(gateways({ loans: { ACTIVE: offline, RETURN_PENDING: offline } }))
    await waitFor(() => expect(blockText('Prêts en retard')).toContain('Connexion au service impossible.'))
    expect(blockText('Prêts en retard')).not.toContain('Aucun prêt en retard.')
    expect(blockText('Anomalies ouvertes')).toContain('1 ouverte')
  })

  it('retries only the failed block', async () => {
    const user = userEvent.setup()
    const fakes = gateways({ reservations: offline })
    renderWith(fakes)
    await waitFor(() => expect(blockText('Réservations actives')).toContain('Connexion au service impossible.'))
    expect(fakes.transactionGateway.listReservations).toHaveBeenCalledTimes(1)
    await user.click(within(block('Réservations actives')).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(fakes.transactionGateway.listReservations).toHaveBeenCalledTimes(2))
    expect(fakes.anomalyGateway.listAnomalies).toHaveBeenCalledTimes(1)
    expect(fakes.transactionGateway.listLoans).toHaveBeenCalledTimes(2)
  })

  it('shows the loading state of a block that is still waiting, while the others are already readable', async () => {
    let release: (value: GatewayResult<TransactionPage<ReservationView>>) => void = () => undefined
    const slow = () => new Promise<GatewayResult<TransactionPage<ReservationView>>>((resolveSlow) => (release = resolveSlow))
    renderWith(gateways({ reservations: slow }))
    await waitFor(() => expect(blockText('Anomalies ouvertes')).toContain('1 ouverte'))
    expect(block('Réservations actives').getAttribute('aria-busy')).toBe('true')
    expect(blockText('Réservations actives')).toContain('Chargement : Réservations actives')
    release(ok(pageOf([reservation()])))
    await waitFor(() => expect(blockText('Réservations actives')).toContain('1 active'))
    expect(block('Réservations actives').getAttribute('aria-busy')).toBeNull()
  })

  it('says it once when every block is refused (403), and shows no block', async () => {
    renderWith(
      gateways({
        anomalies: problem(403, 'FORBIDDEN'),
        loans: { ACTIVE: problem(403, 'FORBIDDEN'), RETURN_PENDING: problem(403, 'FORBIDDEN') },
        operations: Object.fromEntries(IN_PROGRESS_OPERATION_STATUSES.map((status) => [status, problem(403, 'FORBIDDEN')])),
        reservations: problem(403, 'FORBIDDEN'),
        lockers: problem(403, 'FORBIDDEN'),
      }),
    )
    expect(await screen.findByText("Votre compte n'a pas accès à la vue d'ensemble.")).toBeDefined()
    expect(screen.queryAllByRole('region')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull()
  })

  it('says it once when every block is unreachable, with one retry that reads the failed routes again', async () => {
    const user = userEvent.setup()
    const fakes = gateways({
      anomalies: offline,
      loans: { ACTIVE: offline, RETURN_PENDING: offline },
      operations: Object.fromEntries(IN_PROGRESS_OPERATION_STATUSES.map((status) => [status, offline])),
      reservations: offline,
      lockers: offline,
    })
    renderWith(fakes)
    expect(await screen.findByText('Connexion au service impossible.')).toBeDefined()
    expect(screen.getAllByText('Connexion au service impossible.')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(fakes.anomalyGateway.listAnomalies).toHaveBeenCalledTimes(2))
  })

  it('shows each failing block with its own alert when the failures differ', async () => {
    renderWith(
      gateways({
        anomalies: offline,
        loans: { ACTIVE: problem(500, 'INTERNAL_ERROR'), RETURN_PENDING: problem(500, 'INTERNAL_ERROR') },
        operations: Object.fromEntries(IN_PROGRESS_OPERATION_STATUSES.map((status) => [status, offline])),
        reservations: offline,
        lockers: offline,
      }),
    )
    await waitFor(() => expect(blockText('Prêts en retard')).toContain("Le service n'a pas pu fournir ces données."))
    expect(blockText('Anomalies ouvertes')).toContain('Connexion au service impossible.')
    // The five blocks and the top of the page, which says why nothing can be counted.
    expect(screen.getAllByRole('region')).toHaveLength(6)
    expect(topText()).toContain('Nombre de points à traiter indisponible')
    expect(topText()).not.toMatch(/\b0\b/)
  })
})

describe("Vue d'ensemble: stale data and refresh", () => {
  it('keeps the data of a block whose refresh failed, with the time it was read and a retry', async () => {
    const user = userEvent.setup()
    let calls = 0
    renderWith(gateways({ reservations: async () => (++calls === 1 ? ok(pageOf([reservation()])) : offline) }))
    await waitFor(() => expect(blockText('Réservations actives')).toContain('1 active'))
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(blockText('Réservations actives')).toContain('Données non actualisées.'))
    const reservations = blockText('Réservations actives')
    expect(reservations).toMatch(/Les données affichées ont été lues à \d+ h \d{2} (HNE|HAE)\. La dernière actualisation a échoué\./)
    // The old data stays, with its count, and the other blocks are not marked stale.
    expect(reservations).toContain('1 active')
    expect(within(block('Réservations actives')).getByRole('button', { name: 'Réessayer' })).toBeDefined()
    expect(blockText('Anomalies ouvertes')).not.toContain('Données non actualisées.')
  })

  it('reads every block again on « Actualiser », busy meanwhile, and announces the result', async () => {
    const user = userEvent.setup()
    const fakes = gateways()
    renderWith(fakes)
    await waitFor(() => expect(blockText('Réservations actives')).toContain('1 active'))
    await waitFor(() => expect(fakes.lockerGateway.getStatus).toHaveBeenCalledTimes(1))
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(fakes.transactionGateway.listReservations).toHaveBeenCalledTimes(2))
    expect(fakes.anomalyGateway.listAnomalies).toHaveBeenCalledTimes(2)
    expect(fakes.transactionGateway.listLoans).toHaveBeenCalledTimes(4)
    expect(fakes.transactionGateway.listLockerOperations).toHaveBeenCalledTimes(14)
    expect(fakes.custodyGateway.listLockers).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(fakes.lockerGateway.getStatus).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(plain(document.body.textContent)).toMatch(/Données actualisées à \d+ h \d{2}/))
  })

  it('polls the locker status on the interval of the Casiers page, and no other block', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const fakes = gateways()
    renderWith(fakes)
    await waitFor(() => expect(fakes.lockerGateway.getStatus).toHaveBeenCalledTimes(1))
    await vi.advanceTimersByTimeAsync(LOCKER_STATUS_REFRESH_MS + 100)
    await waitFor(() => expect(fakes.lockerGateway.getStatus).toHaveBeenCalledTimes(2))
    expect(fakes.anomalyGateway.listAnomalies).toHaveBeenCalledTimes(1)
    expect(fakes.transactionGateway.listLoans).toHaveBeenCalledTimes(2)
  })
})

describe("Vue d'ensemble: what the server says now (#197)", () => {
  /** A reservation made by a technician while the Manager keeps the page open: no refresh, no polling. */
  function technicianReserves() {
    let reserved = false
    const fakes = gateways({ reservations: async () => ok(reserved ? pageOf([reservation({ id: id(3), reservedUntil: '2026-11-10T21:30:00Z' })]) : pageOf<ReservationView>([])) })
    return { fakes, reserve: () => (reserved = true) }
  }
  const tabBack = () => document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))

  it('counts a reservation made elsewhere when the tab comes back after the read went stale', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { fakes, reserve } = technicianReserves()
    renderWith(fakes)
    await waitFor(() => expect(blockText('Réservations actives')).toContain('Aucune réservation active'))
    await waitFor(() => expect(fakes.lockerGateway.getStatus).toHaveBeenCalledTimes(1))

    reserve()
    vi.setSystemTime(Date.now() + READ_STALE_MS + 1_000)
    tabBack()
    await waitFor(() => expect(blockText('Réservations actives')).toContain('1 active'))
    expect(fakes.transactionGateway.listReservations).toHaveBeenCalledTimes(2)
    // The whole page is read again, not only the block that changed: operations, loans and anomalies too.
    expect(fakes.anomalyGateway.listAnomalies).toHaveBeenCalledTimes(2)
    expect(fakes.transactionGateway.listLoans).toHaveBeenCalledTimes(4)
  })

  it('does not read again for a tab that comes back a moment after a read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { fakes, reserve } = technicianReserves()
    renderWith(fakes)
    await waitFor(() => expect(blockText('Réservations actives')).toContain('Aucune réservation active'))
    await waitFor(() => expect(fakes.lockerGateway.getStatus).toHaveBeenCalledTimes(1))
    reserve()
    vi.setSystemTime(Date.now() + READ_STALE_MS - 2_000)
    tabBack()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(fakes.transactionGateway.listReservations).toHaveBeenCalledTimes(1)
    expect(blockText('Réservations actives')).toContain('Aucune réservation active')
  })
})

describe("Vue d'ensemble: the locker", () => {
  it('announces an offline locker in a persistent banner, and shows the cells as the last known state', async () => {
    renderWith(gateways({ status: ok(OFFLINE) }))
    const banner = await screen.findByText('Casier AEGIS-DEMO-01 hors ligne.')
    expect(banner.closest('[role="alert"]')).not.toBeNull()
    expect(plain(banner.closest('[role="alert"]')?.textContent)).toContain("Les valeurs des cellules sont les dernières connues, pas l'état actuel.")
    const locker = blockText('Casiers')
    expect(locker).toContain('Hors ligne')
    expect(locker).toContain("Dernier état connu : le casier n'est pas en ligne, ces valeurs ne sont pas l'état actuel.")
  })

  it('does not suppose presence or absence for a locker whose state is unknown', async () => {
    renderWith(gateways({ status: ok(NEVER_SEEN) }))
    expect(await screen.findByText('Casier AEGIS-DEMO-01 : état inconnu.')).toBeDefined()
    expect(screen.getByText("Aucun signal valide n'a encore été reçu : aucune présence ni aucune absence n'est supposée.")).toBeDefined()
    expect(blockText('Casiers')).toContain('État inconnu')
    expect(blockText('Casiers')).toContain('Porte inconnue · Serrure inconnue')
    expect(blockText('Casiers')).toContain('Aucun signal reçu')
  })

  it('keeps the locker\'s own failure inside the locker block, naming the locker', async () => {
    renderWith(gateways({ status: problem(500, 'INTERNAL_ERROR', 'trace-status') }))
    await waitFor(() => expect(blockText('Casiers')).toContain('trace-status'))
    expect(blockText('Casiers')).toContain('AEGIS-DEMO-01')
    expect(blockText('Casiers')).not.toContain('En ligne')
    expect(blockText('Anomalies ouvertes')).toContain('1 ouverte')
  })

  it('does not read a cell the list does not place as « no equipment placed »', async () => {
    renderWith(gateways({ lockers: ok(lockerPage([{ ...ADMIN_LOCKER, compartments: [ADMIN_LOCKER.compartments[0] as AdminLockerView['compartments'][number]] }])) }))
    await waitFor(() => expect(blockText('Casiers')).toContain('Placement non lu'))
  })

  it('says so when no locker is registered, and when the locker list itself failed it is not « none »', async () => {
    renderWith(gateways({ lockers: ok(lockerPage([])) }))
    await waitFor(() => expect(blockText('Casiers')).toContain('Aucun casier enregistré.'))
    cleanup()
    renderWith(gateways({ lockers: problem(500, 'INTERNAL_ERROR') }))
    await waitFor(() => expect(blockText('Casiers')).toContain("Le service n'a pas pu fournir ces données."))
    expect(blockText('Casiers')).not.toContain('Aucun casier enregistré.')
  })
})

describe("Vue d'ensemble: language and access", () => {
  it('is complete in English, with the same blocks and the English forms of the counts', async () => {
    renderWith(gateways({ loans: { ACTIVE: ok(pageOf([loan({ id: id(6), overdue: true })])), RETURN_PENDING: offline } }), { locale: 'en' })
    expect(await screen.findByRole('heading', { level: 1, name: /^Aegis\s+today$/ })).toBeDefined()
    expect(document.title).toBe('Overview — Aegis Manager')
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Open anomalies', 'Overdue loans', 'Lockers', 'Operations in progress', 'Active reservations'])
    await waitFor(() => expect(blockText('Open anomalies')).toContain('1 open'))
    await waitFor(() => expect(blockText('Overdue loans')).toContain('1 overdue among the loans read'))
    expect(blockText('Overdue loans')).toContain('Incomplete read.')
    expect(blockText('Overdue loans')).toContain('Loans with the status Return in progress could not be read. The number shown covers only the loans read.')
    await waitFor(() => expect(blockText('Lockers')).toContain('Online'))
    await waitFor(() => expect(blockText('Operations in progress')).toContain('1 observed in progress'))
    // One anomaly read, one loan status missing: the figure is « at least », never a count.
    await waitFor(() => expect(plain(screen.getByRole('region', { name: 'What needs an intervention' }).textContent)).toContain('At least 2 items to handle'))
    await waitFor(() => expect(blockText('Active reservations')).toContain('1 active'))
    expect(plain(document.querySelector('main')?.textContent)).toContain('Laboratory time: America/Toronto')
    expect(within(block('Open anomalies')).getByRole('link', { name: 'View the anomaly' })).toBeDefined()
  })

  it('redirects to the sign-in page without an administrator session', async () => {
    window.history.replaceState(null, '', '/vue-d-ensemble')
    renderWithProviders(<App />, { gateway: authGateway, ...gateways() })
    await waitFor(() => expect(window.location.pathname).toBe('/connexion'))
  })

  it('is the current entry of the bar, a link like the others', async () => {
    renderWith()
    await screen.findByRole('heading', { level: 1, name: /^Aegis\s+aujourd'hui$/ })
    const sidebar = screen.getAllByRole('navigation', { name: 'Sections' })[0] as HTMLElement
    const current = within(sidebar).getAllByRole('link').find((link) => link.getAttribute('aria-current') === 'page')
    expect(current?.textContent).toBe("Aujourd'hui")
    expect(current?.getAttribute('href')).toBe('/vue-d-ensemble')
  })
})

describe('Vue d’ensemble — page help and refresh (contract §1.4, §1.5)', () => {
  afterEach(() => window.sessionStorage.clear())

  it('opens the help with the keyboard, keeps it open for the tab, and keeps the last good instant after a failed refresh', async () => {
    const user = userEvent.setup()
    const fakes = gateways()
    renderWith(fakes)
    await waitFor(() => expect(blockText('Réservations actives')).toContain('1 active'))
    const help = screen.getByRole('button', { name: 'Aide' })
    expect(help.getAttribute('aria-expanded')).toBe('false')
    help.focus()
    await user.keyboard('{Enter}')
    expect(help.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('region', { name: 'Aide de la page' })).toBeTruthy()
    expect(window.sessionStorage.getItem('aegis.pageHelp.overview')).toBe('1')

    const before = document.querySelector('.ag-refresh__time')?.textContent
    fakes.transactionGateway.listReservations.mockRejectedValue(new Error('network'))
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(within(document.querySelector('.ag-refresh') as HTMLElement).getByText('Non actualisé')).toBeTruthy())
    expect(document.querySelector('.ag-refresh__time')?.textContent).toBe(before)
    expect(plain(screen.getAllByRole('status').map((node) => node.textContent).join(' '))).toMatch(/Actualisation échouée · données du .+ conservées/)
  })
})

describe('Navigation badges (contract §1.6)', () => {
  it('names the open anomalies and the overdue loans in the Activité entry, from the reads of the overview', async () => {
    const fakes = gateways()
    renderWith(fakes)
    await waitFor(() => expect(plain(activityEntry().textContent)).toBe('Activité2'))
    expect(activityEntry().getAttribute('aria-label')).toBe('Activité, 2 points à traiter')
    // One read of each key for the badges and the blocks.
    expect(fakes.anomalyGateway.listAnomalies).toHaveBeenCalledTimes(1)
  })

  it('shows « N+ » when one loan read is missing, and a neutral dot, never zero, when nothing can be counted', async () => {
    renderWith(gateways({ anomalies: offline, loans: { ACTIVE: offline, RETURN_PENDING: NOMINAL.loans.RETURN_PENDING } }))
    await waitFor(() => expect(activityEntry().getAttribute('aria-label')).toBe('Activité, au moins 1 point à traiter, lecture incomplète'))
    expect(activityEntry().querySelector('.ag-count')?.textContent).toBe('1+')
    cleanup()
    renderWith(gateways({ anomalies: offline, loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([])) } }))
    await waitFor(() => expect(activityEntry().getAttribute('aria-label')).toBe('Activité, nombre de points à traiter indisponible'))
    expect(activityEntry().querySelector('.ag-count--dot')).not.toBeNull()
    expect(activityEntry().textContent).not.toMatch(/0/)
  })

  it('shows nothing when there is nothing open', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])), loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([])) } }))
    await waitFor(() => expect(blockText('Anomalies ouvertes')).toContain('Aucune'))
    await waitFor(() => expect(blockText('Prêts en retard')).toContain('Aucun'))
    expect(activityEntry().querySelector('.ag-count')).toBeNull()
    expect(activityEntry().getAttribute('aria-label')).toBeNull()
  })
})

describe("Aujourd'hui: the figure and the lead card (#266)", () => {
  const settledTop = async () => waitFor(() => expect(top().querySelector('.ag-sk')).toBeNull())

  it('counts the points to handle, says the final value at once to assistive technologies, and leads with the high anomaly', async () => {
    renderWith()
    await settledTop()
    // The figure counts up for the eye; the sentence read aloud carries the final value from the first render.
    expect(plain(top().querySelector('.ag-sr-only')?.textContent)).toBe('2 points à traiter')
    expect(top().querySelector('.ag-today__big')?.getAttribute('aria-hidden')).toBe('true')
    expect(topText()).toContain('1 anomalie · 1 prêt en retard')
    expect(leadCard().className).toContain('ag-card--sev-high')
    expect(leadCard().className).not.toContain('ag-card--warn')
    const lead = plain(leadCard().textContent)
    expect(lead).toContain('À traiter en premier')
    expect(lead).toContain('Équipement attendu non observé')
    expect(lead).toContain('Cellule A1 · MM-001')
    // The server's detection instant, never a duration against the client clock (§9.7 point 2).
    expect(lead).toMatch(/détectée à 10 nov\., 14 h 02/)
    expect(lead).not.toMatch(/depuis \d+ (jour|heure|min)|il y a/)
    // Status never by colour alone: the lead chip carries its icon.
    expect(leadCard().querySelector('.ag-chip svg')).not.toBeNull()
  })

  it('leads with the overdue loan when no anomaly is open, with its server due date', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])) }))
    await settledTop()
    expect(plain(top().querySelector('.ag-sr-only')?.textContent)).toBe('1 point à traiter')
    expect(leadCard().className).not.toContain('ag-card--sev-high')
    const lead = plain(leadCard().textContent)
    expect(lead).toContain('Prêt en retard')
    expect(lead).toContain('MM-001')
    expect(lead).toMatch(/En retard depuis 10 nov\., 12 h 30/)
    expect(within(leadCard()).getByRole('link', { name: 'Ouvrir le prêt' }).getAttribute('href')).toBe(`/reservations-prets?vue=prets&dossier=${id(1)}`)
  })

  it('says « nothing awaiting action » in the figure only when every read is complete and current', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])), loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([])) } }))
    await settledTop()
    expect(topText()).toContain('Aucune intervention en attente')
    expect(topText()).toContain('Toutes les lectures sont complètes et à jour.')
    // The quiet lead card names the locker instead of an item.
    expect(plain(leadCard().textContent)).toContain('AEGIS-DEMO-01')
    expect(leadCard().className).not.toMatch(/ag-card--(sev-high|warn)/)
  })

  it('shows « N+ » and an incomplete lead card on a partial loan read, never a confirmed zero', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])), loans: { ACTIVE: ok(pageOf([loan({ id: id(7) })], 150)), RETURN_PENDING: ok(pageOf([])) } }))
    await settledTop()
    expect(top().querySelector('.ag-today__big')?.textContent).toBe('0+')
    expect(plain(top().querySelector('.ag-sr-only')?.textContent)).toBe('Au moins 0 point à traiter')
    expect(topText()).toContain("Lecture incomplète : l'état n'est pas confirmé.")
    expect(topText()).not.toContain('Aucune intervention en attente')
    expect(leadCard().className).toContain('ag-card--warn')
    expect(plain(leadCard().textContent)).toContain('Lecture incomplète')
  })

  it('shows « — » and a warning lead card when the anomalies cannot be read, and retries only the failed reads', async () => {
    const user = userEvent.setup()
    const fakes = gateways({ anomalies: problem(500, 'INTERNAL_ERROR', 'trace-lead'), loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([])) } })
    renderWith(fakes)
    await settledTop()
    expect(top().querySelector('.ag-today__big')?.textContent).toBe('—')
    expect(topText()).toContain('Nombre de points à traiter indisponible')
    expect(topText()).not.toMatch(/\b0\b/)
    expect(leadCard().className).toContain('ag-card--warn')
    const lead = plain(leadCard().textContent)
    expect(lead).toContain("Le service n'a pas pu fournir ces données.")
    expect(lead).toContain('trace-lead')
    await waitFor(() => expect(fakes.transactionGateway.listReservations).toHaveBeenCalledTimes(1))
    await user.click(within(leadCard()).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(fakes.anomalyGateway.listAnomalies).toHaveBeenCalledTimes(2))
    expect(fakes.transactionGateway.listReservations).toHaveBeenCalledTimes(1)
  })

  it('leads with an offline locker, with its last signal as a server date and time', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])), loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([])) }, status: ok(OFFLINE) }))
    await settledTop()
    expect(plain(top().querySelector('.ag-sr-only')?.textContent)).toBe('1 point à traiter')
    const lead = plain(leadCard().textContent)
    expect(lead).toContain('Casier hors ligne')
    expect(lead).toMatch(/Dernier signal \d+ nov\., \d+ h \d{2}/)
    expect(topText()).not.toContain('Aucune intervention en attente')
  })

  it('shows skeletons while the reads are pending, and no number', async () => {
    renderWith(gateways({ anomalies: () => new Promise(() => undefined) }))
    await waitFor(() => expect(top().getAttribute('aria-busy')).toBe('true'))
    expect(top().querySelectorAll('.ag-sk').length).toBeGreaterThan(0)
    expect(topText()).not.toMatch(/\d/)
  })
})

describe('Summary band and acknowledgement in place (contract §2)', () => {
  const band = () => screen.getByRole('navigation', { name: 'Résumé' })
  const tiles = () => within(band()).getAllByRole('link')
  const tileText = (index: number) => plain(tiles()[index]?.textContent)
  const settled = async () => {
    await waitFor(() => expect(band().getAttribute('aria-busy')).toBeNull())
    await waitFor(() => expect(tiles().every((tile) => !tile.querySelector('.ag-sk'))).toBe(true))
  }

  it('links five tiles to their filtered pages, each with its own value and detail', async () => {
    renderWith()
    await settled()
    expect(tiles().map((tile) => tile.getAttribute('href'))).toEqual(['/anomalies', '/reservations-prets?vue=prets&statut=ACTIVE', '/casiers', '/reservations-prets?vue=operations', '/reservations-prets?statut=ACTIVE'])
    expect(tileText(0)).toBe('Anomalies ouvertes11 élevée')
    expect(tileText(1)).toBe('Prêts en retard1depuis 10 nov.')
    expect(tileText(2)).toBe('CasierEn ligneAEGIS-DEMO-01')
    expect(tileText(3)).toBe('Opérations en cours1Retrait · Commande acquittée')
    expect(tileText(4)).toBe('Réservations actives1')
    expect(tiles()[0]?.className).toContain('ag-tile--anomaly')
    expect(tiles()[1]?.className).toContain('ag-tile--unknown')
    // Something to do: no « nothing to do » line, and no « not confirmed » either.
    expect(screen.queryByText(/Aucune intervention en attente/)).toBeNull()
    expect(screen.queryByText(/l'absence d'intervention n'est pas confirmée/)).toBeNull()
  })

  it('shows a complete zero as « 0 Aucune », dimmed, only when the read is complete and empty', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])), loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([])) } }))
    await settled()
    expect(tileText(0)).toBe('Anomalies ouvertes0Aucune')
    expect(tileText(1)).toBe('Prêts en retard0Aucun')
    expect(tiles()[0]?.className).toContain('ag-tile--neutral')
    expect(tiles()[0]?.querySelector('.ag-tile__value--zero')).not.toBeNull()
  })

  it('shows « N+ » and « Lecture incomplète » on a partial loan read, and never confirms the absence', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])), loans: { ACTIVE: ok(pageOf([loan({ id: id(7) })], 150)), RETURN_PENDING: ok(pageOf([])) } }))
    await settled()
    expect(tileText(1)).toBe('Prêts en retard0+Lecture incomplète')
    expect(tiles()[1]?.querySelector('.ag-tile__value--zero')).toBeNull()
    expect(screen.queryByText(/Aucune intervention en attente/)).toBeNull()
  })

  const failing: readonly [string, number, Script, string][] = [
    ['anomalies', 0, { anomalies: problem(500, 'INTERNAL_ERROR') }, "Lecture incomplète : l'état n'est pas confirmé."],
    ['loans', 1, { loans: { ACTIVE: problem(500, 'INTERNAL_ERROR'), RETURN_PENDING: problem(500, 'INTERNAL_ERROR') } }, "Lecture incomplète : l'état n'est pas confirmé."],
    ['locker status', 2, { status: problem(500, 'INTERNAL_ERROR') }, "Lecture incomplète : l'état n'est pas confirmé."],
    ['operations', 3, { operations: Object.fromEntries(IN_PROGRESS_OPERATION_STATUSES.map((status) => [status, problem(500, 'INTERNAL_ERROR')])) }, "Lecture incomplète : l'absence d'intervention n'est pas confirmée."],
    ['reservations', 4, { reservations: problem(500, 'INTERNAL_ERROR') }, "Lecture incomplète : l'absence d'intervention n'est pas confirmée."],
  ]
  it.each(failing)('shows « Indisponible », never 0, when the %s read fails', async (_name, index, script, notConfirmed) => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])), loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([])) }, ...script }))
    await waitFor(() => expect(tileText(index)).toMatch(/Lecture en erreur$/))
    const tile = tiles()[index] as HTMLElement
    expect(plain(tile.querySelector('.ag-tile__value')?.textContent)).toMatch(/ndisponible$/)
    expect(plain(tile.textContent)).not.toMatch(/\d/)
    expect(screen.queryByText(/Aucune intervention en attente/)).toBeNull()
    await waitFor(() => expect(topText()).toContain(notConfirmed))
  })

  it('keeps a stale tile with its value, marks it « Non actualisé », and shows one stale notice with the read time under the band', async () => {
    const user = userEvent.setup()
    const fakes = gateways()
    renderWith(fakes)
    await settled()
    fakes.transactionGateway.listReservations.mockRejectedValue(new Error('network'))
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(tileText(4)).toContain('Non actualisé'))
    expect(tileText(4)).toMatch(/^Réservations actives1/)
    expect(document.querySelectorAll('.ag-band__stale')).toHaveLength(1)
    expect(plain(document.querySelector('.ag-band__stale')?.textContent)).toMatch(/Les données affichées ont été lues à \d+ h \d{2}/)
    expect(tileText(0)).not.toContain('Non actualisé')
  })

  it('shows an offline locker as « Hors ligne », and no « nothing to do » line', async () => {
    renderWith(gateways({ anomalies: ok(anomalyPageOf([])), loans: { ACTIVE: ok(pageOf([])), RETURN_PENDING: ok(pageOf([])) }, status: ok(OFFLINE) }))
    await waitFor(() => expect(tileText(2)).toBe('CasierHors ligneAEGIS-DEMO-01'))
    expect(tiles()[2]?.className).toContain('ag-tile--blocked')
    expect(screen.queryByText(/Aucune intervention en attente/)).toBeNull()
  })

  it('offers « Modifier l’horaire » in the locker block only when the window is closed or has no zone', async () => {
    renderWith(gateways({ status: ok(lockerStatus({ currentWindow: { timeZone: null, open: false, closesAt: null, nextOpensAt: null } })) }))
    await waitFor(() => expect(within(block('Casiers')).getByRole('button', { name: 'Modifier l’horaire' })).toBeDefined())
  })

  it('acknowledges in place with one key per dialog, announces it, folds the row once the server confirms, and updates the tile and the badge', async () => {
    const user = userEvent.setup()
    let acknowledged = false
    const fakes = gateways({ anomalies: async () => ok(anomalyPageOf(acknowledged ? [] : [anomaly()])) })
    let confirm: () => void = () => undefined
    fakes.anomalyGateway.acknowledge.mockImplementation(
      () =>
        new Promise((resolveAck) => {
          confirm = () => {
            acknowledged = true
            resolveAck(ok(must(parseAnomalyView(anomalyView({ compartmentId: A1.id, status: 'ACKNOWLEDGED', acknowledgedAt: '2026-11-10T20:00:00Z', acknowledgementNote: 'Vu sur place' })))))
          }
        }),
    )
    renderWith(fakes)
    await settled()
    expect(tileText(0)).toMatch(/^Anomalies ouvertes1/)

    await user.click(within(block('Anomalies ouvertes')).getByRole('button', { name: /^Reconnaître/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Reconnaître cette anomalie' })
    expect(plain(dialog.textContent)).toContain('cela ne résout pas l’anomalie')
    await user.type(within(dialog).getByLabelText('Note de reconnaissance'), 'Vu sur place')
    await user.click(within(dialog).getByRole('button', { name: 'Reconnaître l’anomalie' }))
    // No fold and no success before the server answers.
    expect(block('Anomalies ouvertes').querySelector('.ag-fold')).toBeNull()
    expect(screen.queryByText("Anomalie reconnue; elle reste ouverte jusqu'à une nouvelle observation.")).toBeNull()
    confirm()

    await waitFor(() => expect(screen.getByText("Anomalie reconnue; elle reste ouverte jusqu'à une nouvelle observation.")).toBeDefined())
    expect(fakes.anomalyGateway.acknowledge).toHaveBeenCalledTimes(1)
    const call = fakes.anomalyGateway.acknowledge.mock.calls[0] as unknown[]
    expect(call[2]).toEqual({ note: 'Vu sur place' })
    expect(typeof call[3]).toBe('string')
    await waitFor(() => expect(tileText(0)).toBe('Anomalies ouvertes0Aucune'))
    await waitFor(() => expect(block('Anomalies ouvertes').querySelector('.ag-fold')).toBeNull())
    expect(blockText('Anomalies ouvertes')).toContain('Aucune anomalie ouverte.')
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Anomalies ouvertes'))
    await waitFor(() => expect(activityEntry().getAttribute('aria-label')).toBe('Activité, 1 point à traiter'))
  })

  it('folds the acknowledged row, inert, while the list is read again', async () => {
    const user = userEvent.setup()
    let acknowledged = false
    let release: () => void = () => undefined
    const fakes = gateways({
      anomalies: () => (acknowledged ? new Promise((resolveRead) => (release = () => resolveRead(ok(anomalyPageOf([]))))) : Promise.resolve(ok(anomalyPageOf([anomaly()])))),
    })
    fakes.anomalyGateway.acknowledge.mockImplementation(async () => {
      acknowledged = true
      return ok(must(parseAnomalyView(anomalyView({ compartmentId: A1.id, status: 'ACKNOWLEDGED', acknowledgedAt: '2026-11-10T20:00:00Z', acknowledgementNote: 'Vu' }))))
    })
    renderWith(fakes)
    await settled()
    await user.click(within(leadCard()).getByRole('button', { name: /^Reconnaître/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Reconnaître cette anomalie' })
    await user.type(within(dialog).getByLabelText('Note de reconnaissance'), 'Vu')
    await user.click(within(dialog).getByRole('button', { name: 'Reconnaître l’anomalie' }))
    await waitFor(() => expect(block('Anomalies ouvertes').querySelector('.ag-fold')).not.toBeNull())
    const folding = block('Anomalies ouvertes').querySelector('.ag-fold') as HTMLElement
    expect(folding.hasAttribute('inert')).toBe(true)
    expect(plain(folding.textContent)).toContain('Équipement attendu non observé')
    release()
    await waitFor(() => expect(block('Anomalies ouvertes').querySelector('.ag-fold')).toBeNull())
    expect(blockText('Anomalies ouvertes')).toContain('Aucune anomalie ouverte.')
  })

  it('marks a new anomaly once when it arrives, never on the first read', async () => {
    const user = userEvent.setup()
    let reads = 0
    const later = anomaly({ id: id(40), detectedAt: '2026-11-10T20:30:00Z' })
    const fakes = gateways({ anomalies: async () => ok(anomalyPageOf(++reads === 1 ? [anomaly()] : [later, anomaly()])) })
    renderWith(fakes)
    await settled()
    expect(document.querySelector('main .ag-signal-new')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(blockText('Anomalies ouvertes')).toContain('2 ouvertes'))
    const rows = within(block('Anomalies ouvertes')).getAllByRole('listitem')
    expect(rows.filter((row) => row.classList.contains('ag-signal-new'))).toHaveLength(1)
    expect(rows[0]?.classList.contains('ag-signal-new')).toBe(true)
    expect(plain(rows[0]?.textContent)).toContain('15 h 30')
    // A read that brings nothing new marks no other row; the one already marked is not marked again.
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(fakes.anomalyGateway.listAnomalies).toHaveBeenCalledTimes(3))
    const after = within(block('Anomalies ouvertes')).getAllByRole('listitem')
    expect(after[1]?.classList.contains('ag-signal-new')).toBe(false)
    expect(after.filter((row) => row.classList.contains('ag-signal-new')).length).toBeLessThanOrEqual(1)
  })
})
