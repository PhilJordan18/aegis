import { cleanup, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../api/serverState'
import { App } from '../app/App'
import type { AnomalyGateway } from '../features/anomalies/anomalyGateway'
import { anomalyPageOf, fakeAnomalyGateway, OBSERVATION_ID, ok, OPERATION_ID, parsedAnomaly, parsedDetail, SECOND_ID, THIRD_ID } from '../features/anomalies/testFixtures'
import { unconfiguredAuthGateway, type AuthGateway } from '../features/auth/authGateway'
import type { ProblemResponse } from '../features/auth/contract'
import { createSessionStore } from '../features/auth/session'
import { adminProfile, problemBody, sessionStubs } from '../features/auth/testFixtures'
import type { Locale } from '../i18n/locale'
import { installDialogPolyfill } from '../test/dialog'
import { installMatchMedia } from '../test/matchMedia'
import { renderWithProviders } from '../test/renderApp'

const authGateway: AuthGateway = { ...unconfiguredAuthGateway, ...sessionStubs, currentProfile: async () => ({ kind: 'ok', value: adminProfile, requestId: null }) }
const problem = (status: number, code: string, extra: Partial<ProblemResponse> = {}) =>
  ({ kind: 'httpProblem', status, problem: problemBody(status, code, { traceId: 'trace-0001', ...extra }), retryAfter: null, requestId: 'req-x' }) as const
const offline = { kind: 'network', reason: 'offline' } as const

configure({ asyncUtilTimeout: 4000 })
beforeAll(installDialogPolyfill)
beforeEach(() => installMatchMedia(window, false))
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  window.history.replaceState(null, '', '/')
})

const HIGH_OPEN = parsedAnomaly()
const LOW_OPEN = parsedAnomaly({ id: SECOND_ID, severity: 'LOW', type: 'COMMAND_REJECTED', assetId: null, detectedAt: '2026-11-10T18:00:00Z' })
const MEDIUM_ACK = parsedAnomaly({
  id: THIRD_ID,
  severity: 'MEDIUM',
  type: 'DOOR_NOT_CLOSED_BEFORE_EXPIRY',
  status: 'ACKNOWLEDGED',
  acknowledgedAt: '2026-11-10T19:10:00Z',
  acknowledgedBy: { id: '0b1c2d3e-4f50-4a61-8b72-93a4b5c6d7e8', displayName: 'Administrateur de démonstration' },
  acknowledgementNote: 'Inspection planifiée.',
  detectedAt: '2026-11-10T17:00:00Z',
})

/** Detail answers by id: the list's copy plus an empty evidence section, unless a test scripts another. */
function detailsOf(...views: ReturnType<typeof parsedAnomaly>[]): AnomalyGateway['getAnomaly'] {
  return async (_token, id) => {
    const found = views.find((view) => view.id === id)
    return found === undefined ? problem(404, 'RESOURCE_NOT_FOUND') : ok({ ...found, evidence: { items: [], unreadable: 0 } })
  }
}

function renderAnomalies(anomalyGateway: AnomalyGateway, { locale = 'fr', url = '/anomalies' }: { locale?: Locale; url?: string } = {}) {
  const session = createSessionStore()
  session.start({ accessToken: 'token-value', expiresAt: '2026-11-11T20:30:00Z', expiresIn: 3600, profile: adminProfile })
  window.history.replaceState(null, '', url)
  const queryClient = createQueryClient()
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } })
  return renderWithProviders(<App />, { gateway: authGateway, anomalyGateway, session, queryClient, locale })
}

const listEl = () => document.querySelector('.ag-list__items') as HTMLElement
const listOf = (...views: ReturnType<typeof parsedAnomaly>[]) => ok(anomalyPageOf(views))

/** The page's list reads: the navigation badge reads `status=OPEN&size=100` on its own key (contract §1.6). */
const listCalls = (gateway: { listAnomalies: { mock: { calls: unknown[][] } } }) =>
  gateway.listAnomalies.mock.calls.map((call) => call[1]).filter((query) => (query as { size?: number }).size !== 100)

describe('Anomalies — list and dossier', () => {
  it('opens on « Ouvertes », lists the open anomalies newest first and shows the first one in the dossier', async () => {
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN, LOW_OPEN), getAnomaly: detailsOf(HIGH_OPEN, LOW_OPEN) })
    renderAnomalies(gateway)
    expect(await screen.findByRole('heading', { level: 1, name: 'Activité anomalies' })).toBeDefined()
    await screen.findByText('2 anomalies')
    expect(screen.getByText(/Les plus récentes d’abord, selon l’heure de détection · lu à/)).toBeDefined()
    expect(listCalls(gateway)[0]).toEqual({ status: 'OPEN', page: 0, size: 20 })
    expect((screen.getByRole('combobox', { name: 'Statut' }) as HTMLSelectElement).value).toBe('OPEN')
    const rows = within(listEl()).getAllByRole('link')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.textContent).toContain('Gravité élevée')
    expect(rows[0]?.textContent).toContain('Ouverte')
    expect(rows[0]?.textContent).toContain('Équipement attendu non observé')
    // Identifiers only (G3): shortened in the row, whole in the dossier.
    expect(rows[0]?.textContent).toContain('Cellule 4e5f6071…')
    // §1.3 parity: a cell outside the label index says it is an identifier only, as a unit does.
    expect(rows[0]?.textContent).toContain('Identifiant seulement')
    expect(rows[0]?.getAttribute('aria-current')).toBe('true')
    const dossier = await screen.findByRole('group', { name: 'Équipement attendu non observé' })
    await within(dossier).findByText('Aucune observation n’est référencée par cette anomalie.')
    // Labels unavailable here (no catalogue, no lockers): the identifier, read whole by assistive technologies.
    expect(within(dossier).getAllByText('4e5f6071-8293-4aa4-9bb5-d6e7f8091a2b').length).toBeGreaterThan(0)
    expect(within(dossier).getAllByText('Identifiant seulement').length).toBeGreaterThan(0)
    // The permanent reminder, and never a resolve action.
    expect(screen.getByText(/Une anomalie se résout seulement lorsqu’une nouvelle observation du casier le confirme/)).toBeDefined()
    expect(screen.queryByRole('button', { name: /résoudre|resolve/i })).toBeNull()
    expect(within(dossier).getByRole('button', { name: 'Reconnaître' })).toBeDefined()
    expect(within(dossier).getByText('Ne résout pas l’anomalie.')).toBeDefined()
  })

  it('opens each dossier with its action zone, then its state block (§3.1, §3.8 criterion 1)', async () => {
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: detailsOf(HIGH_OPEN) }))
    let actions = await screen.findByRole('group', { name: 'Actions sur l’anomalie' })
    expect([...actions.querySelectorAll('a, button')].map((control) => control.textContent)).toEqual(['Reconnaître', "Ouvrir l'opération", 'Audit de cette opération'])
    expect(actions.compareDocumentPosition(document.querySelector('.ag-callout') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelector('.ag-callout__lead')?.textContent).toBe('Cette anomalie n’a pas encore été reconnue.')
    cleanup()

    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => listOf(MEDIUM_ACK), getAnomaly: detailsOf(MEDIUM_ACK) }), { url: '/anomalies?statut=reconnues' })
    actions = await screen.findByRole('group', { name: 'Actions sur l’anomalie' })
    expect([...actions.querySelectorAll('a, button')].map((control) => control.textContent)).toEqual(["Ouvrir l'opération", 'Audit de cette opération'])
  })

  it('labels the offline type with the backend summary wording in both languages', async () => {
    const offline = parsedAnomaly({ type: 'DEVICE_OFFLINE_DURING_OPERATION', summary: 'Texte du serveur, jamais affiché pour un type connu.' })
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(offline), getAnomaly: detailsOf(offline) })
    const view = renderAnomalies(gateway)
    await screen.findByText('1 anomalie')
    expect(within(listEl()).getByText("Casier hors ligne ou issue physique indéterminée pendant l'opération")).toBeDefined()
    expect(await screen.findByRole('group', { name: "Casier hors ligne ou issue physique indéterminée pendant l'opération" })).toBeDefined()
    expect(document.body.textContent).not.toContain('pendant une opération')
    view.unmount()
    renderAnomalies(gateway, { locale: 'en' })
    expect(await screen.findByRole('group', { name: 'Locker offline or physical outcome undetermined during the operation' })).toBeDefined()
  })

  it('shows the French server summary as the label of an unknown type, with the raw code in the dossier', async () => {
    const odd = parsedAnomaly({ id: SECOND_ID, type: 'NEW_FAULT_KIND', summary: 'Texte du serveur pour un type inconnu.' })
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN, odd), getAnomaly: detailsOf(HIGH_OPEN, odd) })
    renderAnomalies(gateway)
    await screen.findByText('2 anomalies')
    // A known type stays localized from `type`: its summary is never shown.
    expect(document.body.textContent).not.toContain('Équipement attendu non lu après la fermeture')
    expect(within(listEl()).getByText('Texte du serveur pour un type inconnu.')).toBeDefined()
    await userEvent.click(within(listEl()).getByText('Texte du serveur pour un type inconnu.'))
    const dossier = await screen.findByRole('group', { name: 'Texte du serveur pour un type inconnu.' })
    expect(within(dossier).getByText('NEW_FAULT_KIND')).toBeDefined()
    expect(within(dossier).getByText('Type non reconnu par cette version')).toBeDefined()
  })

  it('shows the raw code of an unknown type in French when the summary is empty or blank', async () => {
    const odd = parsedAnomaly({ id: SECOND_ID, type: 'NEW_FAULT_KIND', summary: '   ' })
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN, odd), getAnomaly: detailsOf(HIGH_OPEN, odd) }))
    await screen.findByText('2 anomalies')
    expect(within(listEl()).getByText('NEW_FAULT_KIND')).toBeDefined()
  })

  it('never shows the server summary in English: an unknown type is its raw code, marked as unrecognized', async () => {
    const odd = parsedAnomaly({ id: SECOND_ID, type: 'NEW_FAULT_KIND', summary: 'Texte du serveur pour un type inconnu.' })
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN, odd), getAnomaly: detailsOf(HIGH_OPEN, odd) }), { locale: 'en' })
    await screen.findByText('2 anomalies')
    expect(within(listEl()).getByText('NEW_FAULT_KIND')).toBeDefined()
    await userEvent.click(within(listEl()).getByText('NEW_FAULT_KIND'))
    const dossier = await screen.findByRole('group', { name: 'NEW_FAULT_KIND' })
    expect(within(dossier).getByText('Type not recognized by this version')).toBeDefined()
    expect(within(dossier).getByText(/not recognized by this version of the application/)).toBeDefined()
    expect(document.body.textContent).not.toContain('Texte du serveur')
    expect(document.body.textContent).not.toContain('Équipement attendu non lu')
  })

  it('shows the acknowledged anomaly as « Reconnue » with its author and note, without an acknowledge button', async () => {
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(MEDIUM_ACK), getAnomaly: detailsOf(MEDIUM_ACK) })
    renderAnomalies(gateway, { url: '/anomalies?statut=reconnues' })
    const dossier = await screen.findByRole('group', { name: 'Porte non refermée avant l’échéance' })
    expect(within(dossier).getAllByText('Reconnue').length).toBeGreaterThan(0)
    // §3.2: the state block says who acknowledged and when; the acknowledgement section says it again with the note.
    expect(within(dossier).getAllByText(/Reconnue le .+ par Administrateur de démonstration\./)).toHaveLength(2)
    expect(dossier.querySelector('.ag-callout__lead')?.textContent).toMatch(/^Reconnue le .+ par Administrateur de démonstration\./)
    expect(within(dossier).getByText('Inspection planifiée.')).toBeDefined()
    expect(within(dossier).queryByRole('button', { name: 'Reconnaître' })).toBeNull()
    expect(within(dossier).getByText(/Non résolue/)).toBeDefined()
  })

  it('states the 50-observation limit and that the evidence is not the complete history, read-only and parsed leniently', async () => {
    const detail = parsedDetail({
      evidence: [
        { observationId: OBSERVATION_ID, type: 'DOOR_CLOSED', compartmentId: null, operationId: OPERATION_ID, observedAt: '2026-11-10T19:01:00Z', receivedAt: '2026-11-10T19:01:02Z' },
        { observationId: 'not-a-uuid' },
      ],
    })
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: async () => ok(detail) })
    renderAnomalies(gateway)
    const dossier = await screen.findByRole('group', { name: 'Équipement attendu non observé' })
    await within(dossier).findByText('DOOR_CLOSED')
    expect(within(dossier).getByText(/Au plus 50 observations, sélectionnées par le serveur : ce n’est pas l’historique complet/)).toBeDefined()
    expect(within(dossier).queryByText(/la limite est atteinte/)).toBeNull()
    expect(document.body.textContent).not.toMatch(/provisoire|non approuvée/i)
    expect(within(dossier).getByText(OBSERVATION_ID)).toBeDefined()
    expect(within(dossier).getByText('1 entrée illisible a été ignorée.')).toBeDefined()
  })

  it('says the limit is reached when exactly 50 observations are shown, in French and English', async () => {
    const evidence = Array.from({ length: 50 }, (_, index) => ({
      observationId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      type: 'DOOR_CLOSED',
      compartmentId: null,
      operationId: null,
      observedAt: '2026-11-10T19:01:00Z',
      receivedAt: null,
    }))
    const detail = parsedDetail({ evidence })
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: async () => ok(detail) })
    const view = renderAnomalies(gateway)
    const dossier = await screen.findByRole('group', { name: 'Équipement attendu non observé' })
    expect(await within(dossier).findByText(/50 observations affichées : la limite est atteinte/)).toBeDefined()
    expect(within(dossier).getByText(/ce n’est pas l’historique complet/)).toBeDefined()
    view.unmount()
    renderAnomalies(gateway, { locale: 'en' })
    const dossierEn = await screen.findByRole('group', { name: 'Expected equipment not observed' })
    expect(await within(dossierEn).findByText(/50 observations shown: the limit is reached/)).toBeDefined()
    expect(within(dossierEn).getByText(/not the complete history/)).toBeDefined()
  })

  it('says evidence is not available when the server sent no section', async () => {
    const detail = { ...parsedDetail(), evidence: null }
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: async () => ok(detail) }))
    expect(await screen.findByText('Preuves non disponibles dans cette version.')).toBeDefined()
  })

  it.each([
    ['fr', /Lu à 10 h 30 HNE/, /lu à 10 h 30 HNE/],
    ['en', /Read at 10:30 a\.m\. EST/, /read at 10:30 a\.m\. EST/],
  ] as const)('shows the updated and read times in the laboratory zone, not UTC or the device zone (%s)', async (locale, updated, read) => {
    // 15:30 UTC is 10:30 in America/Toronto in November, whatever the zone of the machine running the test.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-11T15:30:00Z') })
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: detailsOf(HIGH_OPEN) }), { locale })
    expect(await screen.findByText(updated)).toBeDefined()
    expect(screen.getByText(read)).toBeDefined()
    expect(document.body.textContent).not.toMatch(/UTC/)
  })

  it('renders in English', async () => {
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: detailsOf(HIGH_OPEN) }), { locale: 'en' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Activity anomalies' })).toBeDefined()
    await screen.findByText('1 anomaly')
    expect(screen.getByText(/Newest first, by detection time · read at/)).toBeDefined()
    expect(screen.getByText(/An anomaly is resolved only when a new observation from the locker confirms it/)).toBeDefined()
    expect(await screen.findByRole('button', { name: 'Acknowledge' })).toBeDefined()
    expect(screen.getByText('Does not resolve the anomaly.')).toBeDefined()
    expect(screen.getAllByText('High severity').length).toBeGreaterThan(0)
  })
})

describe('Anomalies — arrivals (#266)', () => {
  it('marks an anomaly that arrives while the page is open once, never the first read nor a row already shown', async () => {
    const user = userEvent.setup()
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(LOW_OPEN), getAnomaly: detailsOf(HIGH_OPEN, LOW_OPEN) })
    renderAnomalies(gateway)
    await screen.findByText('1 anomalie')
    expect(listEl().querySelectorAll('.ag-signal-new')).toHaveLength(0)

    gateway.listAnomalies.mockImplementation(async () => listOf(HIGH_OPEN, LOW_OPEN))
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    await screen.findByText('2 anomalies')
    const rows = within(listEl()).getAllByRole('link')
    expect(rows[0]?.classList.contains('ag-signal-new')).toBe(true)
    expect(rows[1]?.classList.contains('ag-signal-new')).toBe(false)

    // The next arrival is the only one marked: the previous one was new once.
    const later = parsedAnomaly({ id: THIRD_ID, detectedAt: '2026-11-10T19:30:00Z' })
    gateway.listAnomalies.mockImplementation(async () => listOf(later, HIGH_OPEN, LOW_OPEN))
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    await screen.findByText('3 anomalies')
    expect(within(listEl()).getAllByRole('link').map((row) => row.classList.contains('ag-signal-new'))).toEqual([true, false, false])
  })
})

describe('Anomalies — address, filters and pagination', () => {
  it('reads the filters from the address and sends only those', async () => {
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(MEDIUM_ACK), getAnomaly: detailsOf(MEDIUM_ACK) })
    renderAnomalies(gateway, { url: '/anomalies?statut=reconnues&gravite=moyenne&type=DOOR_NOT_CLOSED_BEFORE_EXPIRY&page=1' })
    await screen.findByText('1 anomalie')
    expect(listCalls(gateway)[0]).toEqual({ status: 'ACKNOWLEDGED', type: 'DOOR_NOT_CLOSED_BEFORE_EXPIRY', severity: 'MEDIUM', page: 0, size: 20 })
    expect((screen.getByRole('combobox', { name: 'Gravité' }) as HTMLSelectElement).value).toBe('MEDIUM')
  })

  it('filters by equipment from `?equipement=<uuid>`, the parameter Réservations et prêts uses (§1.3)', async () => {
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(MEDIUM_ACK), getAnomaly: detailsOf(MEDIUM_ACK) })
    renderAnomalies(gateway, { url: '/anomalies?equipement=7C9E6679-7425-40DE-944B-E07FC1F90AE7' })
    await screen.findByText('1 anomalie')
    expect(listCalls(gateway)[0]).toEqual({ status: 'OPEN', assetId: '7c9e6679-7425-40de-944b-e07fc1f90ae7', page: 0, size: 20 })
    expect(screen.getByRole('combobox', { name: 'Équipement' })).toBeDefined()
  })

  it('ignores unusable values and lists every status when the address names an anomaly', async () => {
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(MEDIUM_ACK), getAnomaly: detailsOf(MEDIUM_ACK) })
    renderAnomalies(gateway, { url: `/anomalies?anomalie=${THIRD_ID}&gravite=critique&type=X&page=zéro` })
    await screen.findByText('1 anomalie')
    expect(listCalls(gateway)[0]).toEqual({ page: 0, size: 20 })
    expect(gateway.getAnomaly.mock.calls[0]?.[1]).toBe(THIRD_ID)
  })

  it('applies each filter on selection, resets the page and writes the address (§3.4)', async () => {
    const user = userEvent.setup()
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: detailsOf(HIGH_OPEN) })
    renderAnomalies(gateway, { url: '/anomalies?page=3' })
    await screen.findByText('1 anomalie')
    expect(screen.queryByRole('button', { name: 'Filtrer' })).toBeNull()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Gravité' }), 'HIGH')
    expect(window.location.search).toBe('?gravite=elevee')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Statut' }), '')
    expect(window.location.search).toBe('?statut=toutes&gravite=elevee')
    await waitFor(() => expect(gateway.listAnomalies.mock.calls.at(-1)?.[1]).toEqual({ severity: 'HIGH', page: 0, size: 20 }))
    const chips = screen.getByRole('group', { name: 'Filtres actifs' })
    await user.click(within(chips).getByRole('button', { name: 'Retirer le filtre Gravité' }))
    expect(window.location.search).toBe('?statut=toutes')
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Statut' }))
  })

  it('shows the filtered empty state with « Effacer les filtres », never « no record » under a filter', async () => {
    const user = userEvent.setup()
    const gateway = fakeAnomalyGateway({
      listAnomalies: async (_token, query) => ok(anomalyPageOf(query.severity === undefined && query.status === undefined ? [HIGH_OPEN] : [])),
      getAnomaly: detailsOf(HIGH_OPEN),
    })
    renderAnomalies(gateway, { url: '/anomalies?gravite=faible' })
    expect(await screen.findByText('Aucune anomalie pour ces filtres.')).toBeDefined()
    expect(screen.queryByText('Aucune anomalie n’est enregistrée.')).toBeNull()
    await user.click(within(document.querySelector('.ag-list__empty') as HTMLElement).getByRole('button', { name: 'Effacer les filtres' }))
    await screen.findByText('1 anomalie')
    expect(window.location.search).toBe('?statut=toutes')
  })

  it('says there is none only when nothing is filtered', async () => {
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => listOf() }), { url: '/anomalies?statut=toutes' })
    expect(await screen.findByText('Aucune anomalie n’est enregistrée.')).toBeDefined()
  })

  it('pages with Précédent and Suivant, one-based in the address', async () => {
    const user = userEvent.setup()
    const gateway = fakeAnomalyGateway({
      listAnomalies: async (_token, query) => ok(anomalyPageOf(query.page === 0 ? [HIGH_OPEN] : [LOW_OPEN], { page: query.page, totalItems: 22, totalPages: 2 })),
      getAnomaly: detailsOf(HIGH_OPEN, LOW_OPEN),
    })
    renderAnomalies(gateway)
    await screen.findByText('22 anomalies')
    expect(screen.getByText('Page 1 sur 2')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Précédent' }).getAttribute('aria-disabled')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    await screen.findByText('Page 2 sur 2')
    expect(window.location.search).toBe('?page=2')
    expect(gateway.listAnomalies.mock.calls.at(-1)?.[1]).toEqual({ status: 'OPEN', page: 1, size: 20 })
  })

  it('goes back to the last page when the address is past the end', async () => {
    const gateway = fakeAnomalyGateway({
      listAnomalies: async (_token, query) => ok(anomalyPageOf(query.page === 0 ? [HIGH_OPEN] : [], { page: query.page, totalItems: 1, totalPages: 1 })),
      getAnomaly: detailsOf(HIGH_OPEN),
    })
    renderAnomalies(gateway, { url: '/anomalies?page=9' })
    await waitFor(() => expect(window.location.search).toBe(''))
  })

  it('selects with a link, keeps the filters in the address, and follows back and a direct URL', async () => {
    const user = userEvent.setup()
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN, LOW_OPEN), getAnomaly: detailsOf(HIGH_OPEN, LOW_OPEN) })
    renderAnomalies(gateway)
    await screen.findByText('2 anomalies')
    const second = within(listEl()).getAllByRole('link')[1] as HTMLAnchorElement
    expect(second.getAttribute('href')).toBe(`/anomalies?statut=ouvertes&anomalie=${SECOND_ID}`)
    await user.click(second)
    expect(window.location.search).toBe(`?statut=ouvertes&anomalie=${SECOND_ID}`)
    await screen.findByRole('group', { name: 'Commande rejetée' })
    expect(second.getAttribute('aria-current')).toBe('true')
    // Side by side, focus stays on the row and a live region announces the dossier.
    expect(document.activeElement).toBe(second)
    expect(screen.getByText(/Anomalie sélectionnée.*Commande rejetée/)).toBeDefined()
    window.history.back()
    await waitFor(() => expect(screen.getByRole('group', { name: 'Équipement attendu non observé' })).toBeDefined())
  })

  it('moves focus to the dossier on a stacked layout', async () => {
    installMatchMedia(window, true)
    const user = userEvent.setup()
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN, LOW_OPEN), getAnomaly: detailsOf(HIGH_OPEN, LOW_OPEN) })
    renderAnomalies(gateway)
    await screen.findByText('2 anomalies')
    await user.click(within(listEl()).getAllByRole('link')[1] as HTMLElement)
    const dossier = await screen.findByRole('group', { name: 'Commande rejetée' })
    await waitFor(() => expect(document.activeElement).toBe(dossier))
  })
})

describe('Anomalies — failure states', () => {
  it('shows skeleton rows with a busy list while loading', async () => {
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: () => new Promise(() => undefined) }))
    const status = await screen.findByText('Chargement des anomalies…')
    expect(status).toBeDefined()
    expect(document.querySelector('.ag-list[aria-busy="true"]')).not.toBeNull()
    // The page title's accent word names the section; no count, empty state or zero is said while loading.
    expect(screen.queryAllByText(/anomalies?$/).filter((node) => node.closest('.ag-v3-head') === null)).toEqual([])
  })

  it('reports an unreachable service as a warning with « Réessayer » and no trace ID', async () => {
    const user = userEvent.setup()
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => offline })
    renderAnomalies(gateway)
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Connexion au service impossible.')).toBeDefined()
    expect(screen.queryByText(/Identifiant de suivi/)).toBeNull()
    gateway.listAnomalies.mockImplementation(async () => listOf(HIGH_OPEN))
    gateway.getAnomaly.mockImplementation(detailsOf(HIGH_OPEN))
    await user.click(within(alert).getByRole('button', { name: 'Réessayer' }))
    await screen.findByText('1 anomalie')
  })

  it('shows the trace ID of a service error, selectable, and never an empty list', async () => {
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => problem(500, 'INTERNAL_ERROR') }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Le service n’a pas pu fournir ces données.')).toBeDefined()
    expect(within(alert).getByText('trace-0001').tagName).toBe('CODE')
    expect(screen.queryByText(/Aucune anomalie/)).toBeNull()
  })

  it('treats a 404 on the list as a traced service error, never as empty or « not available yet »', async () => {
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => problem(404, 'RESOURCE_NOT_FOUND') }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Le service n’a pas pu fournir ces données.')).toBeDefined()
    expect(within(alert).getByText('trace-0001')).toBeDefined()
    expect(screen.queryByText(/Aucune anomalie|pas encore disponible|bientôt/i)).toBeNull()
  })

  it('refuses in place on a 403, with no retry', async () => {
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => problem(403, 'FORBIDDEN') }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Votre compte n’a pas accès aux anomalies.')).toBeDefined()
    expect(within(alert).queryByRole('button')).toBeNull()
    expect(screen.queryAllByRole('group', { name: /./ }).filter((group) => group.closest('.ag-an-filters') === null)).toEqual([])
  })

  it('leaves the session to the store on a 401: no data, no alert', async () => {
    const { session } = renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => problem(401, 'AUTH_TOKEN_EXPIRED') }))
    await waitFor(() => expect(session.getAccessToken()).toBeNull())
    expect(screen.queryByText('1 anomalie')).toBeNull()
  })

  it('keeps the list and says it is stale when a refresh fails', async () => {
    const user = userEvent.setup()
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: detailsOf(HIGH_OPEN) })
    renderAnomalies(gateway)
    await screen.findByText('1 anomalie')
    gateway.listAnomalies.mockImplementation(async () => offline)
    await user.click(screen.getByRole('button', { name: 'Actualiser' }))
    const notice = await screen.findByText('Données non actualisées.')
    expect(notice).toBeDefined()
    expect(screen.getByText(/Les données affichées ont été lues à/)).toBeDefined()
    expect(within(listEl()).getAllByRole('link')).toHaveLength(1)
  })

  it('shows « Dossier introuvable » for an unknown anomaly and leaves the list usable', async () => {
    const user = userEvent.setup()
    const missing = '00000000-0000-4000-8000-000000000000'
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: detailsOf(HIGH_OPEN) })
    renderAnomalies(gateway, { url: `/anomalies?anomalie=${missing}` })
    expect(await screen.findByText('Dossier introuvable.')).toBeDefined()
    expect(within(listEl()).getAllByRole('link')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Retour à la liste' }))
    await waitFor(() => expect(window.location.search).toBe('?statut=toutes'))
  })

  it('keeps the list fields when only the detail fails (partial), with a retry of the detail', async () => {
    const user = userEvent.setup()
    const gateway = fakeAnomalyGateway({ listAnomalies: async () => listOf(HIGH_OPEN), getAnomaly: async () => problem(500, 'INTERNAL_ERROR') })
    renderAnomalies(gateway)
    const dossier = await screen.findByRole('group', { name: 'Équipement attendu non observé' })
    const alert = await within(dossier).findByRole('alert')
    expect(within(alert).getByText('Le détail (preuves) n’a pas pu être chargé.')).toBeDefined()
    expect(within(alert).getByText('trace-0001')).toBeDefined()
    // The list fields are still there, and the one action stays available.
    // Labels unavailable here (no catalogue, no lockers): the identifier, read whole by assistive technologies.
    expect(within(dossier).getAllByText('4e5f6071-8293-4aa4-9bb5-d6e7f8091a2b').length).toBeGreaterThan(0)
    gateway.getAnomaly.mockImplementation(detailsOf(HIGH_OPEN))
    await user.click(within(alert).getByRole('button', { name: 'Réessayer' }))
    await within(dossier).findByText('Aucune observation n’est référencée par cette anomalie.')
  })

  it('does not treat an unknown severity or status as a known one', async () => {
    const odd = parsedAnomaly({ severity: 'CRITICAL', status: 'ARCHIVED' })
    renderAnomalies(fakeAnomalyGateway({ listAnomalies: async () => listOf(odd), getAnomaly: detailsOf(odd) }), { url: '/anomalies?statut=toutes' })
    const dossier = await screen.findByRole('group', { name: 'Équipement attendu non observé' })
    expect(within(dossier).getByText('Gravité non reconnue')).toBeDefined()
    expect(within(dossier).getByText('Statut non reconnu')).toBeDefined()
    expect(within(dossier).queryByRole('button', { name: 'Reconnaître' })).toBeNull()
    expect(within(dossier).queryByText(/Non résolue/)).toBeNull()
  })
})
