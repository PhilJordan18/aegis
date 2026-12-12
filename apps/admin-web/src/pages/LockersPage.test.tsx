import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '../api/queryKeys'
import { createQueryClient } from '../api/serverState'
import { App } from '../app/App'
import { unconfiguredAuthGateway, type AuthGateway } from '../features/auth/authGateway'
import { createSessionStore } from '../features/auth/session'
import { adminProfile, problemBody, sessionStubs } from '../features/auth/testFixtures'
import type { CatalogGateway } from '../features/catalog/catalogGateway'
import { asset, fakeCatalogGateway, MM001, MM002, ok as catalogOk, pageOf } from '../features/catalog/testFixtures'
import { UNRECOGNIZED } from '../features/catalog/contract'
import type { CustodyGateway } from '../features/custody/custodyGateway'
import { demoLocker, fakeCustodyGateway, okResult as custodyOk } from '../features/custody/testFixtures'
import type { LockerGateway } from '../features/lockers/lockerGateway'
import { A1, A2, compartment, DEMO_LOCKER_ID, fakeLockerGateway, lockerStatus, NEVER_SEEN, OFFLINE, ok } from '../features/lockers/testFixtures'
import { LOCKER_STATUS_REFRESH_MS } from '../features/lockers/useLockerStatus'
import type { Locale } from '../i18n/locale'
import { installDialogPolyfill } from '../test/dialog'
import { installMatchMedia } from '../test/matchMedia'
import { renderWithProviders } from '../test/renderApp'

const authGateway: AuthGateway = { ...unconfiguredAuthGateway, ...sessionStubs, currentProfile: async () => ({ kind: 'ok', value: adminProfile, requestId: null }) }
const plain = (value: string | null | undefined) => (value ?? '').replace(/[\u00A0\u202F]/g, ' ')
const offline = { kind: 'network', reason: 'offline' } as const
const failure = (status: number, code: string, traceId = 'trace-0001') =>
  ({ kind: 'httpProblem', status, problem: problemBody(status, code, { traceId }), retryAfter: null, requestId: 'req-x' }) as const

/** The catalog places one unit in the demo locker, as the live API does once a unit is placed. */
const PLACED = {
  ...MM001,
  placement: { lockerId: DEMO_LOCKER_ID, lockerCode: 'AEGIS-DEMO-01', compartmentId: A1.id, compartmentCode: 'A1' },
}
const placedCatalog = () => fakeCatalogGateway({ pages: [catalogOk(pageOf([PLACED, MM002]))] })

function renderLockers(
  lockerGateway: LockerGateway,
  {
    catalogGateway = placedCatalog(),
    custodyGateway,
    locale = 'fr',
    url = '/casiers',
  }: { catalogGateway?: CatalogGateway; custodyGateway?: CustodyGateway; locale?: Locale; url?: string } = {},
) {
  const session = createSessionStore()
  session.start({ accessToken: 'token-value', expiresAt: '2026-09-30T15:30:00Z', expiresIn: 3600, profile: adminProfile })
  window.history.replaceState(null, '', url)
  const queryClient = createQueryClient()
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } })
  return { catalogGateway, ...renderWithProviders(<App />, { gateway: authGateway, catalogGateway, lockerGateway, custodyGateway, session, queryClient, locale }) }
}

const panel = () => screen.getByRole('region', { name: /AEGIS-DEMO-01/ }) as HTMLElement
const cellList = () => within(panel()).getByRole('list', { name: 'Cellules du casier AEGIS-DEMO-01' })
/** The text lines of one compartment card, in reading order. */
const cellLines = (item: HTMLElement | undefined) => [...(item?.querySelectorAll('p') ?? [])].map((line) => plain(line.textContent))
const signal = () => plain(panel().querySelector('.ag-lk-card__signal')?.textContent)
const SECTION = /Casier de démonstration du laboratoire · AEGIS-DEMO-01/

configure({ asyncUtilTimeout: 4000 })

beforeAll(installDialogPolyfill)

beforeEach(() => {
  installMatchMedia(window, false)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  window.history.replaceState(null, '', '/')
})

describe('Casiers — nominal', () => {
  it('finds the locker through the catalog placement and reads its status with the session token', async () => {
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] })
    const { catalogGateway } = renderLockers(gateway)

    expect(await screen.findByRole('heading', { level: 2, name: SECTION })).toBeDefined()
    expect(screen.getByRole('heading', { level: 1, name: 'Parc casiers' })).toBeDefined()
    expect(document.title).toBe('Casiers — Aegis Manager')
    expect(gateway.getStatus).toHaveBeenCalledTimes(1)
    expect(gateway.getStatus.mock.calls[0]?.[0]).toBe('token-value')
    expect(gateway.getStatus.mock.calls[0]?.[1]).toBe(DEMO_LOCKER_ID)
    expect(catalogGateway.listAssets).toHaveBeenCalledTimes(1)
  })

  it('shows the connection chip, the last signal, the evaluation time and the open window in the locker zone', async () => {
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const text = plain(panel().textContent)
    expect(text).toContain('En ligne')
    // The server's instant of the last signal: its time, then its date; never a duration against the device clock.
    expect(signal()).toMatch(/^\d+ h \d\d [A-Z]+dernier signal3 nov\. 2026/)
    expect(plain(screen.getByRole('main').querySelector('.ag-lk-pagefoot')?.textContent)).toMatch(/Évalué par le serveur à 3 nov\. 2026, \d+ h \d\d/)
    // 22:00Z is 17 h in Toronto in November, whatever the device zone.
    expect(text).toContain('Horaire : ouvert jusqu’à 3 nov. 2026, 17 h 00 HNE')
    expect(text).toContain('Fuseau du casier : America/Toronto')
    expect(text).not.toContain('prochaine ouverture')
  })

  it('lists each compartment with enabled, link, reader, door, lock and last observation', async () => {
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const items = within(cellList()).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]?.querySelector('.ag-lk-cell__code')?.textContent).toBe('A1')
    // Code and link, door, lock, expected unit and reader, enabled; the link and the expected unit keep their names for
    // assistive technologies.
    await waitFor(() =>
      expect(cellLines(items[0])).toEqual([
        'A1Liaison Connectée', 'Porte fermée', 'Verrouillée', 'Équipement attendu Placement non lu · lecteur RFID en service', 'cellule activée',
      ]),
    )
    // Both compartments were observed at the same instant: it is written once, beside the count.
    expect(plain(panel().querySelector('.ag-lk-card__cellshead')?.textContent)).toMatch(/^2 cellules.*observée à 3 nov\. 2026, \d+ h \d\d/)
  })

  it('shows the unit each cell holds today, from the placement of /admin/lockers, as « Équipement attendu »', async () => {
    const placed = demoLocker()
    const locker = { ...placed, compartments: [
      { id: A1.id, code: 'A1', enabled: true, currentAsset: { id: 'unit-1', assetCode: 'MM-001' } },
      { id: A2.id, code: 'A2', enabled: true, currentAsset: null },
    ] }
    const custodyGateway = fakeCustodyGateway({ listLockers: async () => custodyOk({ items: [locker], page: 0, size: 100, totalItems: 1, totalPages: 1 }) })
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] }), { custodyGateway })
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const items = within(cellList()).getAllByRole('listitem')
    await waitFor(() => expect(cellLines(items[0])[3]).toBe('Équipement attendu MM-001 · lecteur RFID en service'))
    expect(cellLines(items[1])[3]).toBe('Équipement attendu Aucun équipement placé · lecteur RFID en service')
    expect(custodyGateway.listLockers).toHaveBeenCalledTimes(1)
  })

  it('says a locker with no compartment has none', async () => {
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus({ compartments: [] }))] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    expect(screen.getByText('Aucune cellule déclarée pour ce casier.')).toBeDefined()
    expect(within(panel()).queryByRole('list', { name: /Cellules du casier/ })).toBeNull()
  })

  it('sends no command by itself: its actions are a remote opening per compartment, behind a confirmation, and the schedule editor', async () => {
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] })
    renderLockers(gateway)
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const main = screen.getByRole('main')
    expect(within(main).getAllByRole('button')).toHaveLength(4)
    expect(within(main).getByRole('button', { name: 'Actualiser' })).toBeDefined()
    expect(within(main).getByRole('button', { name: 'Modifier l’horaire' })).toBeDefined()
    expect(within(main).getByRole('button', { name: 'Ouvrir à distance la cellule A1' })).toBeDefined()
    expect(within(main).getByRole('button', { name: 'Ouvrir à distance la cellule A2' })).toBeDefined()
    // The page help moved to the bar; it still opens the page's help panel.
    const help = screen.getByRole('button', { name: 'Aide' })
    expect(help.getAttribute('aria-expanded')).toBe('false')
    await userEvent.setup().click(help)
    expect(help.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(help.getAttribute('aria-controls') ?? '')).not.toBeNull()
    expect(main.querySelectorAll('input, select, textarea, form, [contenteditable], [role="switch"], [role="checkbox"]')).toHaveLength(0)
    expect(within(main).queryByText(/forcer|déverrouiller|débloquer|enregistrer/i)).toBeNull()
    expect(gateway.openCompartment).not.toHaveBeenCalled()
    expect(plain(main.textContent)).toContain("Seule l'ouverture à distance d'une cellule, avec motif et mot de passe, envoie une commande au casier.")
  })

  it('opens a compartment remotely only after its confirmation (ADR-021)', async () => {
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] })
    renderLockers(gateway)
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Ouvrir à distance la cellule A1' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Ouvrir la cellule A1 à distance' })
    expect(plain(dialog.textContent)).toContain('Casier AEGIS-DEMO-01 · cellule A1')
    await user.type(within(dialog).getByLabelText("Motif de l'ouverture"), 'Contrôle visuel de la cellule A1')
    await user.type(within(dialog).getByLabelText('Votre mot de passe actuel'), 'mot-de-passe')
    await user.click(within(dialog).getByRole('button', { name: 'Ouvrir la cellule' }))
    await waitFor(() => expect(gateway.openCompartment).toHaveBeenCalledTimes(1))
    expect(gateway.openCompartment.mock.calls[0]?.slice(0, 4)).toEqual(['token-value', DEMO_LOCKER_ID, A1.id, { reason: 'Contrôle visuel de la cellule A1', currentPassword: 'mot-de-passe' }])
    // The fake answers offline: nothing is assumed opened, the dialog says so and keeps the form.
    expect(plain((await within(dialog).findByRole('alert')).textContent)).toContain('Le serveur est injoignable.')
  })

  it('shows the same screen in English', async () => {
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] }), { locale: 'en' })
    await screen.findByRole('heading', { level: 2, name: /AEGIS-DEMO-01/ })
    const text = plain(document.body.textContent)
    expect(document.title).toBe('Lockers — Aegis Manager')
    expect(screen.getByRole('heading', { level: 1, name: 'Fleet lockers' })).toBeDefined()
    expect(text).toContain('Online')
    expect(signal()).toMatch(/^\d+:\d\d [ap]\.m\. [A-Z]+last signalNov 3, 2026/)
    expect(text).toContain('Schedule: open until Nov 3, 2026, 5:00 p.m. EST')
    expect(text).toContain('Locker time zone: America/Toronto')
    expect(text).toContain('RFID reader working')
    expect(text).not.toMatch(/En ligne|Dernier signal|dernier signal|Horaire|Cellule|Last signal/)
  })
})

describe('Casiers — where the locker comes from', () => {
  it('reads the locker named in the address and does not read the catalog', async () => {
    const other = '11111111-2222-4333-8444-555555555555'
    const gateway = fakeLockerGateway({ [other]: [ok(lockerStatus({ lockerId: other }))] })
    const { catalogGateway } = renderLockers(gateway, { url: `/casiers?casier=${other.toUpperCase()}` })
    await screen.findByRole('heading', { level: 2, name: SECTION })
    expect(gateway.getStatus.mock.calls.map((call) => call[1])).toEqual([other])
    expect(catalogGateway.listAssets).not.toHaveBeenCalled()
  })

  it('ignores an address that is not a UUID instead of putting it in a request path', async () => {
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] })
    renderLockers(gateway, { url: '/casiers?casier=../auth/me' })
    await screen.findByRole('heading', { level: 2, name: SECTION })
    expect(gateway.getStatus.mock.calls.every((call) => call[1] === DEMO_LOCKER_ID)).toBe(true)
  })

  it('shows each placed locker once, however many units are in it', async () => {
    const second = { ...MM002, placement: { lockerId: DEMO_LOCKER_ID, lockerCode: 'AEGIS-DEMO-01', compartmentId: A2.id, compartmentCode: 'A2' } }
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] })
    renderLockers(gateway, { catalogGateway: fakeCatalogGateway({ pages: [catalogOk(pageOf([PLACED, second]))] }) })
    await screen.findByRole('heading', { level: 2, name: SECTION })
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
    expect(gateway.getStatus).toHaveBeenCalledTimes(1)
  })

  it('says no locker was found among the placed units, points to the existing Équipements page, and reads no status', async () => {
    const gateway = fakeLockerGateway()
    renderLockers(gateway, { catalogGateway: fakeCatalogGateway({ pages: [catalogOk(pageOf([asset({ id: 'x', assetCode: 'X-1' })]))] }) })
    expect(await screen.findByText('Aucun casier trouvé parmi les équipements placés.')).toBeDefined()
    // An instruction and an existing page, never a raw address as the way forward.
    expect(plain(document.body.textContent)).not.toContain('?casier=')
    const action = screen.getByRole('link', { name: 'Ouvrir Équipements' })
    expect(action.getAttribute('href')).toBe('/equipements')
    expect(gateway.getStatus).not.toHaveBeenCalled()
  })

  it('reports an unreachable catalog with a retry that finds the locker', async () => {
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] })
    const catalogGateway = fakeCatalogGateway({ pages: [offline] })
    renderLockers(gateway, { catalogGateway })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Connexion au service impossible.')
    catalogGateway.listAssets.mockResolvedValueOnce(catalogOk(pageOf([PLACED])))
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByRole('heading', { level: 2, name: SECTION })).toBeDefined()
  })
})

describe('Casiers — states of the connection', () => {
  it('OFFLINE as the server sends it: the cells keep the last heartbeat values, shown as the last known state and never as current health', async () => {
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(OFFLINE)] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const text = plain(panel().textContent)
    expect(text).toContain('Hors ligne')
    expect(text).toContain("Le casier n'envoie plus de signal valide.")
    expect(signal()).toMatch(/^\d+ h 32 [A-Z]+dernier signal3 nov\. 2026$/)
    expect(text).not.toContain('En ligne')
    // The server's values stay visible, exactly...
    for (const value of ['Connectée', 'lecteur RFID en service', 'Porte fermée', 'Verrouillée']) expect(text).toContain(value)
    // ...under a note that says they are a memory, and without any chip that would present them as health or fault.
    expect(text).toContain('dernier état connu, pas l’état actuel')
    const list = cellList()
    expect(list.querySelectorAll('.ag-chip')).toHaveLength(0)
    expect(list.querySelectorAll('.ag-lk-cell--stale')).toHaveLength(2)
    expect(list.getAttribute('aria-describedby')).toBe(panel().querySelector('.ag-lk__lastknown')?.id)
  })

  it('OFFLINE with a faulted or open cell: still the last known value, neutral, and the value is not hidden', async () => {
    const status = lockerStatus({
      ...OFFLINE,
      compartments: [compartment({ ...A1, doorState: 'OPEN', rfidReaderStatus: 'FAULTED', lastObservedAt: '2026-11-03T14:31:50Z' }), A2],
    })
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(status)] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const list = cellList()
    expect(list.querySelectorAll('.ag-chip')).toHaveLength(0)
    expect(plain(list.textContent)).toContain('lecteur RFID en défaut')
    expect(plain(list.textContent)).toContain('Porte ouverte')
  })

  it('ONLINE: no last-known note, and an exception keeps its chip', async () => {
    const status = lockerStatus({ compartments: [compartment({ ...A1, doorState: 'OPEN' })] })
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(status)] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    expect(panel().querySelector('.ag-lk__lastknown')).toBeNull()
    expect(cellList().querySelectorAll('.ag-chip')).toHaveLength(1)
    expect(cellList().querySelectorAll('.ag-lk-cell--stale')).toHaveLength(0)
  })

  it('UNKNOWN (never seen): says no signal was ever received, and shows no compartment as healthy', async () => {
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(NEVER_SEEN)] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const text = plain(panel().textContent)
    expect(text).toContain('État inconnu')
    expect(text).toContain('Aucun signal reçu')
    expect(text).toContain("Aucun signal valide n'a encore été reçu")
    expect(text).toContain('Aucune observation')
    expect(text).not.toMatch(/En ligne|Connectée|en service|Porte fermée|Verrouillée/)
    // Nothing was ever observed, so there is no last known state to describe: the cells keep their own unknown chips.
    expect(text).not.toContain('dernier état connu')
    expect(panel().querySelector('.ag-lk__lastknown')).toBeNull()
    expect(cellList().querySelectorAll('.ag-chip').length).toBeGreaterThan(0)
  })

  it('never derives ONLINE from the timestamps: the status field is the only authority', async () => {
    const old = lockerStatus({ connectionStatus: 'ONLINE', lastSeenAt: '2020-01-01T00:00:00Z' })
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(old)] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    expect(plain(panel().textContent)).toContain('En ligne')
    cleanup()
    const recent = lockerStatus({ connectionStatus: 'OFFLINE', lastSeenAt: '2026-11-03T14:59:59Z' })
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(recent)] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    expect(plain(panel().textContent)).toContain('Hors ligne')
    expect(plain(panel().textContent)).not.toContain('En ligne')
  })

  it('an unrecognized value is an unavailable state with a note, never a healthy one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const gateway = fakeLockerGateway({
      [DEMO_LOCKER_ID]: [{ kind: 'ok', requestId: 'r', value: lockerStatus({ connectionStatus: UNRECOGNIZED, compartments: [{ ...A1, doorState: UNRECOGNIZED }, A2] }) }],
    })
    renderLockers(gateway)
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const text = plain(panel().textContent)
    expect(text).not.toContain('En ligne')
    expect(text).toContain('État indisponible')
    expect(text).toContain('Une valeur envoyée par le serveur')
    expect(text).toContain('Porte : état indisponible')
    // The other compartment still reads normally.
    expect(cellLines(within(cellList()).getAllByRole('listitem')[1])[1]).toBe('Porte fermée')
  })

  it('open door and unlocked lock are shown as facts, with their own text', async () => {
    const status = lockerStatus({ compartments: [compartment({ ...A1, doorState: 'OPEN', lockState: 'UNLOCKED', rfidReaderStatus: 'FAULTED', enabled: false })] })
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(status)] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const text = plain(panel().textContent)
    expect(text).toContain('Porte ouverte')
    expect(text).toContain('Déverrouillée')
    expect(text).toContain('lecteur RFID en défaut')
    expect(text).toContain('cellule désactivée')
  })
})

describe('Casiers — operating window', () => {
  it('closed: says so with the next opening in the locker zone', async () => {
    const status = lockerStatus({ currentWindow: { timeZone: 'America/Toronto', open: false, closesAt: null, nextOpensAt: '2026-11-04T13:00:00Z' } })
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(status)] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const text = plain(panel().textContent)
    expect(text).toContain('Horaire : fermé, prochaine ouverture 4 nov. 2026, 08 h 00 HNE')
    expect(text).not.toContain('ouvert jusqu')
  })

  it('no schedule: « Aucun horaire d\'ouverture », and no invented instant or zone', async () => {
    const status = lockerStatus({ currentWindow: { timeZone: null, open: false, closesAt: null, nextOpensAt: null } })
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(status)] }))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    const text = plain(panel().textContent)
    expect(text).toContain("Aucun horaire d'ouverture")
    expect(text).not.toMatch(/Horaire :|prochaine ouverture|Fuseau du casier|ouvert jusqu/)
  })
})

describe('Casiers — loading and failures', () => {
  it('loading: a status message and a skeleton, then the announcement of the connection state', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [async () => (await gate, ok(lockerStatus()))] }))
    await waitFor(() => expect(screen.getAllByRole('status').map((status) => status.textContent)).toContain('Chargement du statut du casier…'))
    expect(document.querySelector('.ag-lk-sk .ag-sk')).not.toBeNull()
    act(() => release())
    await waitFor(() => expect(screen.getAllByRole('status').map((status) => plain(status.textContent))).toContain('Casier AEGIS-DEMO-01 : En ligne.'))
    expect(document.querySelector('.ag-lk-sk')).toBeNull()
  })

  it('404: says the locker is not found and offers no retry', async () => {
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [failure(404, 'RESOURCE_NOT_FOUND')] }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Casier introuvable.')
    expect(within(alert).queryByRole('button')).toBeNull()
  })

  it('403: says the account has no access', async () => {
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [failure(403, 'FORBIDDEN')] }))
    expect((await screen.findByRole('alert')).textContent).toContain("Votre compte n'a pas accès au statut des casiers.")
  })

  it('network error before any data: a warning with a retry that loads the status', async () => {
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [offline] })
    renderLockers(gateway)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Connexion au service impossible.')
    gateway.getStatus.mockResolvedValueOnce(ok(lockerStatus()))
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByRole('heading', { level: 2, name: SECTION })).toBeDefined()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a malformed 2xx body is a service error with the trace id, never a guessed state', async () => {
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [{ kind: 'invalidResponse', status: 200, requestId: 'req-bad-body' }] }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain("Le service n'a pas pu fournir ces données.")
    expect(alert.textContent).toContain('req-bad-body')
    expect(document.body.textContent).not.toMatch(/En ligne|Hors ligne/)
  })

  it.each([
    ['AUTH_TOKEN_EXPIRED', 'Votre session a expiré. Reconnectez-vous.'],
    ['AUTH_TOKEN_INVALID', "Votre session n'est plus valide. Reconnectez-vous."],
  ])('401 %s returns to sign-in through the session handling', async (code, title) => {
    const { session } = renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [failure(401, code)] }))
    await waitFor(() => expect(window.location.pathname).toBe('/connexion'))
    expect(session.getAccessToken()).toBeNull()
    expect(document.querySelector('.ag-alert[role="status"]')?.textContent).toContain(title)
  })

  it('without a session the page is not shown and the sign-in page takes over', async () => {
    window.history.replaceState(null, '', '/casiers')
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] })
    renderWithProviders(<App />, { gateway: authGateway, lockerGateway: gateway })
    await waitFor(() => expect(window.location.pathname).toBe('/connexion'))
    expect(gateway.getStatus).not.toHaveBeenCalled()
  })
})

describe('Casiers — focus never falls to the body', () => {
  it('after « Réessayer » in the first-load alert, while the retry runs and after it answers', async () => {
    let answer: (value: ReturnType<typeof ok>) => void = () => {}
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [offline] })
    renderLockers(gateway)
    const alert = await screen.findByRole('alert')
    gateway.getStatus.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Réessayer' }))
    // The button is gone (the skeleton replaced the alert): the panel holds focus.
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Statut du casier' }))
    await act(async () => answer(ok(lockerStatus())))
    await screen.findByRole('heading', { level: 2, name: SECTION })
    expect(document.activeElement).not.toBe(document.body)
  })

  it('after a retry of the stale notice that is answered 404 or 403, the panel holds focus', async () => {
    for (const [status, code] of [[404, 'RESOURCE_NOT_FOUND'], [403, 'FORBIDDEN']] as const) {
      const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] })
      const { queryClient, unmount } = renderLockers(gateway)
      await screen.findByRole('heading', { level: 2, name: SECTION })
      gateway.getStatus.mockResolvedValue(offline)
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: queryKeys.lockers.status(DEMO_LOCKER_ID) })
      })
      const notice = await within(panel()).findByRole('alert')
      gateway.getStatus.mockResolvedValueOnce(failure(status, code))
      await userEvent.setup().click(within(notice).getByRole('button', { name: 'Réessayer' }))
      await waitFor(() => expect(screen.queryByRole('list', { name: /Cellules du casier/ })).toBeNull())
      expect(screen.getByRole('alert')).toBeDefined()
      expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Statut du casier' }))
      unmount()
    }
  })

  it('after « Réessayer » in the catalog alert, the page holds focus while the catalog loads', async () => {
    const catalogGateway = fakeCatalogGateway({ pages: [offline] })
    renderLockers(fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] }), { catalogGateway })
    const alert = await screen.findByRole('alert')
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    catalogGateway.listAssets.mockImplementationOnce(async () => (await gate, catalogOk(pageOf([PLACED]))))
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(document.activeElement).toBe(screen.getByRole('main'))
    act(() => release())
    expect(await screen.findByRole('heading', { level: 2, name: SECTION })).toBeDefined()
  })
})

describe('Casiers — stale data and refresh', () => {
  async function renderLoaded(locale: Locale = 'fr') {
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus())] })
    const view = renderLockers(gateway, { locale })
    await screen.findByRole('heading', { level: 2, name: /AEGIS-DEMO-01/ })
    return { gateway, ...view }
  }
  const refresh = (queryClient: { refetchQueries: (filters: { queryKey: readonly unknown[] }) => Promise<void> }) =>
    act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.lockers.status(DEMO_LOCKER_ID) })
    })

  it('keeps the last good data, says it is not up to date, and retries', async () => {
    const { gateway, queryClient } = await renderLoaded()
    expect(within(panel()).queryByRole('alert')).toBeNull()
    gateway.getStatus.mockResolvedValue(offline)
    await refresh(queryClient)

    const notice = await within(panel()).findByRole('alert')
    expect(notice.textContent).toContain('Données non actualisées.')
    expect(plain(notice.textContent)).toMatch(/évaluées à .*\d/)
    // The last good state stays on screen, with its compartments; nothing is blanked.
    expect(screen.getByRole('heading', { level: 2, name: SECTION })).toBeDefined()
    expect(within(cellList()).getAllByRole('listitem')).toHaveLength(2)
    expect(plain(panel().textContent)).toContain('En ligne')

    gateway.getStatus.mockResolvedValueOnce(ok(lockerStatus({ connectionStatus: 'OFFLINE' })))
    await userEvent.setup().click(within(notice).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(within(panel()).queryByRole('alert')).toBeNull())
    expect(plain(panel().textContent)).toContain('Hors ligne')
    // The button that had focus is gone: focus moves to the locker title, not to the page body.
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: SECTION }))
  })

  it('a refresh answered 404 shows the refusal instead of stale data', async () => {
    const { gateway, queryClient } = await renderLoaded()
    gateway.getStatus.mockResolvedValue(failure(404, 'RESOURCE_NOT_FOUND'))
    await refresh(queryClient)
    expect((await screen.findByRole('alert')).textContent).toContain('Casier introuvable.')
    expect(screen.queryByRole('list', { name: /Cellules du casier/ })).toBeNull()
  })

  it('announces the connection state once and again only when it changes', async () => {
    const { gateway, queryClient } = await renderLoaded()
    const announcement = () => screen.getAllByRole('status').map((status) => plain(status.textContent)).filter((text) => text.startsWith('Casier '))
    expect(announcement()).toEqual(['Casier AEGIS-DEMO-01 : En ligne.'])

    // A refresh that changes nothing leaves the live region's text untouched: nothing new to read.
    const region = screen.getAllByRole('status').find((status) => status.textContent?.startsWith('Casier '))
    const before = region?.textContent
    gateway.getStatus.mockResolvedValue(ok(lockerStatus({ evaluatedAt: '2026-11-03T15:00:15Z' })))
    await refresh(queryClient)
    expect(region?.textContent).toBe(before)

    gateway.getStatus.mockResolvedValue(ok(OFFLINE))
    await refresh(queryClient)
    await waitFor(() => expect(announcement()).toEqual(['Casier AEGIS-DEMO-01 : Hors ligne.']))
  })

  it('asks again on a modest interval, and only to read', async () => {
    expect(LOCKER_STATUS_REFRESH_MS).toBeGreaterThanOrEqual(10_000)
    expect(LOCKER_STATUS_REFRESH_MS).toBeLessThanOrEqual(30_000)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const gateway = fakeLockerGateway({ [DEMO_LOCKER_ID]: [ok(lockerStatus()), ok(OFFLINE)] })
    renderLockers(gateway)
    await screen.findByRole('heading', { level: 2, name: /AEGIS-DEMO-01/ })
    expect(gateway.getStatus).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LOCKER_STATUS_REFRESH_MS + 100)
    })
    await waitFor(() => expect(gateway.getStatus).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(plain(panel().textContent)).toContain('Hors ligne'))
  })
})
