import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../api/serverState'
import { App } from '../app/App'
import { unconfiguredAuthGateway, type AuthGateway } from '../features/auth/authGateway'
import { createSessionStore } from '../features/auth/session'
import { adminProfile, problemBody, sessionStubs } from '../features/auth/testFixtures'
import type { CatalogGateway } from '../features/catalog/catalogGateway'
import type { AdminAssetView } from '../features/catalog/contract'
import { parseAdminAssetView } from '../features/catalog/contractParsers'
import { asset, fakeCatalogGateway, MM001, MM002, ok, pageOf } from '../features/catalog/testFixtures'
import type { Locale } from '../i18n/locale'
import { MESSAGES } from '../i18n/messages'
import { installMatchMedia } from '../test/matchMedia'
import { renderWithProviders } from '../test/renderApp'

const authGateway: AuthGateway = { ...unconfiguredAuthGateway, ...sessionStubs, currentProfile: async () => ({ kind: 'ok', value: adminProfile, requestId: null }) }
const plain = (value: string | null | undefined) => (value ?? '').replace(/[\u00A0\u202F]/g, ' ')

function renderEquipment(catalogGateway: CatalogGateway, { locale = 'fr', url = '/equipements' }: { locale?: Locale; url?: string } = {}) {
  const session = createSessionStore()
  session.start({ accessToken: 'token-value', expiresAt: '2026-09-30T15:30:00Z', expiresIn: 3600, profile: adminProfile })
  window.history.replaceState(null, '', url)
  const queryClient = createQueryClient()
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } })
  return renderWithProviders(<App />, { gateway: authGateway, catalogGateway, session, queryClient, locale })
}

/** The unit links of the list panel (the sidebar and the diagnostic reasons are lists too). */
const rows = () => within(document.querySelector('.ag-fleet__grid') as HTMLElement).getAllByRole('link')

const failure = (status: number, code: string, traceId = 'trace-0001') =>
  ({ kind: 'httpProblem', status, problem: problemBody(status, code, { traceId }), retryAfter: null, requestId: 'req-x' }) as const

// Rendering a whole page per test is slower when the suites run in parallel.
configure({ asyncUtilTimeout: 4000 })

beforeEach(() => {
  installMatchMedia(window, false)
})

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

/** The page's own live region (the list and the selection), not the one of « Actualiser ». */
const pageStatus = () => screen.getAllByRole('status').find((node) => !node.closest('.ag-refresh'))

describe('Équipements — list and dossier from the catalog API', () => {
  it('shows the units, selects the first one and reads it from the API with the session token', async () => {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001, MM002]))], units: { [MM001.id]: ok(MM001) } })
    renderEquipment(gateway)

    expect(await screen.findByRole('heading', { level: 2, name: '2 exemplaires' })).toBeDefined()
    const links = rows()
    expect(links).toHaveLength(2)
    expect(plain(links[0]?.textContent)).toContain('Multimètre 1MM-001')
    expect(links[0]?.getAttribute('aria-current')).toBe('true')
    expect(links[1]?.getAttribute('aria-current')).toBeNull()

    expect(gateway.listAssets).toHaveBeenCalledTimes(1)
    expect(gateway.listAssets.mock.calls[0]?.[0]).toBe('token-value')
    expect(gateway.listAssets.mock.calls[0]?.[1]).toEqual({ page: 0, size: 20, sort: 'assetCode,asc' })
    await waitFor(() => expect(gateway.getAsset).toHaveBeenCalledWith('token-value', MM001.id, expect.anything()))
    expect(await screen.findByRole('heading', { level: 2, name: /Multimètre 1 · MM-001/ })).toBeDefined()
  })

  it('invents no readiness and no presence: an empty-looking unit is « unknown », not « Prêt »', async () => {
    renderEquipment(fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM001.id]: ok(MM001) } }))
    await screen.findByRole('heading', { level: 2, name: /Multimètre 1 · MM-001/ })
    const text = plain(document.body.textContent)
    expect(text).not.toMatch(/\bPrêt\b|\bReady\b|READY/)
    expect(text).toContain('État physique inconnu')
    expect(text).toContain('Présence inconnue')
    expect(text).toContain('Aucun placement connu')
    expect(text).toContain('Aucune observation de présence')
    expect(text).not.toMatch(/Présent dans|AEGIS-DEMO/)
  })

  it('says since when a calibration expired and counts blockers', async () => {
    renderEquipment(fakeCatalogGateway({ pages: [ok(pageOf([MM002]))], units: { [MM002.id]: ok(MM002) } }))
    await screen.findByRole('heading', { level: 2, name: /Multimètre 2 · MM-002/ })
    const dossier = screen.getByRole('group', { name: /Multimètre 2/ })
    // The count names the list of blockers; each one is in it.
    expect(within(within(dossier).getByRole('list', { name: '2 empêchements' })).getAllByRole('listitem')).toHaveLength(2)
    expect(plain(dossier.textContent)).toContain('Calibration expirée depuis le 8 sept. 2026, 00 h 00 HAE')
    expect(plain(dossier.textContent)).toContain('Expirée depuis le 8 sept. 2026, 00 h 00 HAE')
    expect(plain(dossier.textContent)).toContain('8 sept. 2026, 00 h 00 HAE')
    expect(plain(dossier.textContent)).toContain('Fuseau du laboratoire : America/Toronto')
  })

  it('marks an archived unit and keeps it in the list', async () => {
    const archived = asset({ id: '9b7e4d2c-3c8a-4f6b-a1d0-2e5f8c7b6a03', assetCode: 'MM-009', archivedAt: '2026-10-03T15:00:00Z', availability: 'UNAVAILABLE', operationalDiagnostic: { evaluatedAt: '2026-10-21T14:30:00Z', reasons: ['NOT_AVAILABLE', 'UNKNOWN_PHYSICAL_STATE'] } })
    renderEquipment(fakeCatalogGateway({ pages: [ok(pageOf([archived]))], units: { [archived.id]: ok(archived) } }))
    expect(await screen.findByText('Archivé')).toBeDefined()
    await waitFor(() => expect(plain(document.body.textContent)).toContain('Archivé le 3 oct. 2026'))
  })

  it('selects a row by link: the address keeps the unit, the dossier changes, and the change is announced', async () => {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001, MM002]))], units: { [MM001.id]: ok(MM001), [MM002.id]: ok(MM002) } })
    renderEquipment(gateway)
    await screen.findByRole('heading', { level: 2, name: '2 exemplaires' })
    const user = userEvent.setup()
    const second = rows()[1] as HTMLElement
    await user.click(second)
    expect(window.location.search).toBe(`?exemplaire=${MM002.id}`)
    expect(second.getAttribute('aria-current')).toBe('true')
    expect(await screen.findByRole('heading', { level: 2, name: /Multimètre 2 · MM-002/ })).toBeDefined()
    expect(plain(document.querySelectorAll('main > [role="status"], main > .ag-sr-only[role="status"]')[1]?.textContent)).toBe('Exemplaire sélectionné : Multimètre 2, MM-002.')
    expect(gateway.getAsset).toHaveBeenCalledWith('token-value', MM002.id, expect.anything())
  })

  it('reads a unit named in the address, even when it is not in the shown page', async () => {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM002.id]: ok(MM002) } })
    renderEquipment(gateway, { url: `/equipements?exemplaire=${MM002.id}` })
    expect(await screen.findByRole('heading', { level: 2, name: /Multimètre 2 · MM-002/ })).toBeDefined()
    expect(rows().map((link) => link.getAttribute('aria-current'))).toEqual([null])
  })

  it('ignores a unit id that is not a UUID instead of putting it in a request path', async () => {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM001.id]: ok(MM001) } })
    renderEquipment(gateway, { url: '/equipements?exemplaire=../auth/me' })
    await screen.findByRole('heading', { level: 2, name: /Multimètre 1 · MM-001/ })
    expect(gateway.getAsset.mock.calls.every((call) => call[1] === MM001.id)).toBe(true)
  })

  it('shows the loading state with a status message, then announces the loaded list', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const gateway = fakeCatalogGateway({ pages: [async () => (await gate, ok(pageOf([MM001])))], units: { [MM001.id]: ok(MM001) } })
    renderEquipment(gateway)
    expect(pageStatus()?.textContent).toBe('Chargement des exemplaires…')
    expect(document.querySelector('.ag-fleet__units .ag-sk')).not.toBeNull()
    act(() => release())
    await waitFor(() => expect(plain(pageStatus()?.textContent)).toBe('Liste chargée : 1 exemplaire, page 1 sur 1.'))
    expect(document.querySelector('.ag-fleet__units .ag-sk')).toBeNull()
  })

  it('shows an empty catalog without a dossier', async () => {
    renderEquipment(fakeCatalogGateway({ pages: [ok(pageOf([]))] }))
    expect(await screen.findByText('Aucun exemplaire.')).toBeDefined()
    expect(screen.getByRole('heading', { level: 2, name: '0 exemplaire' })).toBeDefined()
    expect(screen.queryByRole('group', { name: /·/ })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Pagination des exemplaires' })).toBeNull()
  })
})

describe('Équipements — pagination', () => {
  const many = (start: number, count: number) =>
    Array.from({ length: count }, (_, index) => asset({ id: `00000000-0000-4000-8000-${String(start + index).padStart(12, '0')}`, assetCode: `MM-${String(start + index).padStart(3, '0')}` }))

  it('moves between pages through the address and resets the selection', async () => {
    const first = many(1, 20)
    const second = many(21, 5)
    const gateway = fakeCatalogGateway({
      pages: [ok(pageOf(first, { totalItems: 25, totalPages: 2 })), ok(pageOf(second, { page: 1, totalItems: 25, totalPages: 2 }))],
      units: Object.fromEntries([...first, ...second].map((unit) => [unit.id, ok(unit)])),
    })
    renderEquipment(gateway)
    const pager = await screen.findByRole('navigation', { name: 'Pagination des exemplaires' })
    expect(within(pager).getByText('Page 1 sur 2')).toBeDefined()
    expect(within(pager).getByRole('button', { name: 'Précédent' }).getAttribute('aria-disabled')).toBe('true')
    const user = userEvent.setup()
    await user.click(within(pager).getByRole('button', { name: 'Suivant' }))
    await waitFor(() => expect(window.location.search).toBe('?page=2'))
    await waitFor(() => expect(within(screen.getByRole('navigation', { name: 'Pagination des exemplaires' })).getByText('Page 2 sur 2')).toBeDefined())
    expect(gateway.listAssets.mock.calls.map((call) => call[1].page)).toEqual([0, 1])
    expect(rows()).toHaveLength(5)
    const next = screen.getByRole('button', { name: 'Suivant' })
    expect(next.getAttribute('aria-disabled')).toBe('true')
  })

  it('brings a page past the end back to the last page that exists', async () => {
    const only = many(1, 3)
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf(only, { totalItems: 3, totalPages: 1 })), ok(pageOf([], { page: 4, totalItems: 3, totalPages: 1 }))], units: {} })
    gateway.listAssets.mockImplementation(async (_token: string, query: { page: number }) => (query.page === 0 ? ok(pageOf(only, { totalItems: 3, totalPages: 1 })) : ok(pageOf([], { page: query.page, totalItems: 3, totalPages: 1 }))))
    renderEquipment(gateway, { url: '/equipements?page=5' })
    await waitFor(() => expect(window.location.search).toBe(''))
  })

  it('ignores a page the API cannot read and shows the first page', async () => {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM001.id]: ok(MM001) } })
    renderEquipment(gateway, { url: '/equipements?page=2147483649' })
    expect(await screen.findByRole('heading', { level: 2, name: '1 exemplaire' })).toBeDefined()
    expect(gateway.listAssets.mock.calls.map((call) => call[1].page)).toEqual([0])
  })
})

describe('Équipements — adverse states', () => {
  it('network failure: a warning with a way to try again, which reloads the list', async () => {
    const gateway = fakeCatalogGateway({ pages: [{ kind: 'network', reason: 'offline' }] })
    renderEquipment(gateway)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Connexion au service impossible.')
    gateway.listAssets.mockResolvedValueOnce(ok(pageOf([MM001])))
    gateway.getAsset.mockResolvedValue(ok(MM001))
    const user = userEvent.setup()
    await user.click(within(alert).getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByRole('heading', { level: 2, name: '1 exemplaire' })).toBeDefined()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('5xx with a problem body: an error with the trace ID label and value, and never the server detail', async () => {
    renderEquipment(fakeCatalogGateway({ pages: [failure(500, 'INTERNAL_ERROR', 'trace-4242')] }))
    const alert = await screen.findByRole('alert')
    expect(plain(alert.textContent)).toContain("Le service n'a pas pu fournir ces données.")
    expect(plain(alert.textContent)).toContain('Identifiant de suivi : trace-4242')
    expect(alert.textContent).not.toContain('Test detail')
  })

  it('a gateway answer without a problem body is reported as unreachable', async () => {
    renderEquipment(fakeCatalogGateway({ pages: [{ kind: 'httpProblem', status: 502, problem: null, retryAfter: null, requestId: null }] }))
    expect((await screen.findByRole('alert')).textContent).toContain('Connexion au service impossible.')
  })

  it('a 2xx body that breaks the contract is a service error', async () => {
    renderEquipment(fakeCatalogGateway({ pages: [{ kind: 'invalidResponse', status: 200, requestId: 'req-77' }] }))
    expect(plain((await screen.findByRole('alert')).textContent)).toContain('Identifiant de suivi : req-77')
  })

  it('403: access refused, no retry, no data and no dossier', async () => {
    renderEquipment(fakeCatalogGateway({ pages: [failure(403, 'FORBIDDEN')] }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain("Votre compte n'a pas accès aux équipements.")
    expect(within(alert).queryByRole('button')).toBeNull()
    expect(document.querySelector('.ag-fleet__grid')).toBeNull()
    expect(screen.queryByRole('group', { name: /·/ })).toBeNull()
  })

  it.each([
    ['AUTH_TOKEN_EXPIRED', 'Votre session a expiré. Reconnectez-vous.'],
    ['AUTH_TOKEN_INVALID', "Votre session n'est plus valide. Reconnectez-vous."],
  ])('401 %s returns to sign-in through the session handling', async (code, title) => {
    const { session } = renderEquipment(fakeCatalogGateway({ pages: [failure(401, code)] }))
    await waitFor(() => expect(window.location.pathname).toBe('/connexion'))
    expect(session.getAccessToken()).toBeNull()
    expect(document.querySelector('.ag-alert[role="status"]')?.textContent).toContain(title)
  })

  it('a unit that is gone (404) says so in the dossier and offers the way back to the list', async () => {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM002.id]: failure(404, 'RESOURCE_NOT_FOUND') } })
    renderEquipment(gateway, { url: `/equipements?exemplaire=${MM002.id}` })
    expect(await screen.findByText('Exemplaire introuvable.')).toBeDefined()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Retour à la liste' }))
    expect(window.location.search).toBe('')
  })

  it('a failed refresh keeps the data on screen and says it is not up to date', async () => {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM001.id]: ok(MM001) } })
    const { queryClient } = renderEquipment(gateway)
    await screen.findByRole('heading', { level: 2, name: '1 exemplaire' })
    gateway.listAssets.mockResolvedValue({ kind: 'network', reason: 'offline' })
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['catalog', 'assets', 'list'] })
    })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Données non actualisées.')
    expect(plain(alert.textContent)).toMatch(/évaluées à .*\d/)
    expect(rows()).toHaveLength(1)

    gateway.listAssets.mockResolvedValue(ok(pageOf([MM001])))
    const user = userEvent.setup()
    await user.click(within(alert).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(screen.queryByText('Données non actualisées.')).toBeNull())
    // The button that had focus is gone: focus moves to the list title, not to the page body.
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: '1 exemplaire' }))
  })

  it('a refresh answered 403 shows the refusal instead of stale units, and a retry keeps focus in the list', async () => {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM001.id]: ok(MM001) } })
    const { queryClient } = renderEquipment(gateway)
    await screen.findByRole('heading', { level: 2, name: '1 exemplaire' })
    gateway.listAssets.mockResolvedValue({ kind: 'network', reason: 'offline' })
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['catalog', 'assets', 'list'] })
    })
    const notice = await screen.findByRole('alert')

    // A catalog 403 does not end the session: the page itself stops showing what the account may no longer read.
    gateway.listAssets.mockResolvedValue(failure(403, 'FORBIDDEN'))
    const user = userEvent.setup()
    await user.click(within(notice).getByRole('button', { name: 'Réessayer' }))
    expect(plain((await screen.findByRole('alert')).textContent)).toContain("Votre compte n'a pas accès aux équipements.")
    expect(document.querySelector('.ag-fleet__grid')).toBeNull()
    expect(screen.queryByRole('group', { name: /·/ })).toBeNull()
    expect(plain(document.body.textContent)).not.toContain('Données non actualisées.')
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Exemplaires' }))
  })
})

describe('Équipements — stale dossier', () => {
  const detailKey = (id: string) => ['catalog', 'assets', 'detail', id]
  const offline = { kind: 'network', reason: 'offline' } as const

  async function renderLoadedDossier(locale: Locale = 'fr') {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM001.id]: ok(MM001) } })
    const view = renderEquipment(gateway, { locale })
    await screen.findByRole('heading', { level: 2, name: /Multimètre 1 · MM-001/ })
    return { gateway, ...view }
  }

  const dossierOf = () => screen.getByRole('group', { name: /Multimètre 1/ })

  it('says the unit is not up to date after a failed refresh, keeps it on screen, and retries', async () => {
    const { gateway, queryClient } = await renderLoadedDossier()
    expect(within(dossierOf()).queryByRole('alert')).toBeNull()

    gateway.getAsset.mockResolvedValue(offline)
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: detailKey(MM001.id) })
    })
    const notice = await within(dossierOf()).findByRole('alert')
    expect(notice.textContent).toContain('Données non actualisées.')
    expect(plain(notice.textContent)).toMatch(/évaluées à .*\d/)
    // The previous unit stays on screen: nothing is blanked and nothing says « prêt ».
    expect(screen.getByRole('heading', { level: 2, name: /Multimètre 1 · MM-001/ })).toBeDefined()
    expect(plain(dossierOf().textContent)).toContain('Aucune observation de présence')
    expect(plain(dossierOf().textContent)).not.toMatch(/\bPrêt\b/)

    const calls = gateway.getAsset.mock.calls.length
    gateway.getAsset.mockResolvedValueOnce(ok(MM001))
    const user = userEvent.setup()
    await user.click(within(notice).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(within(dossierOf()).queryByRole('alert')).toBeNull())
    expect(gateway.getAsset.mock.calls.length).toBe(calls + 1)
    // The button that had focus is gone: focus moves to the dossier, not to the page body.
    expect(document.activeElement).toBe(dossierOf())
  })

  it('keeps the notice when the retry fails too', async () => {
    const { gateway, queryClient } = await renderLoadedDossier()
    gateway.getAsset.mockResolvedValue(offline)
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: detailKey(MM001.id) })
    })
    let answer: (value: typeof offline) => void = () => {}
    gateway.getAsset.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const user = userEvent.setup()
    const retry = await within(await within(dossierOf()).findByRole('alert')).findByRole('button', { name: 'Réessayer' })
    expect(within(dossierOf()).getByRole('status').textContent).toBe('')
    await user.click(retry)
    // While the retry runs the button says it is busy and keeps focus.
    await waitFor(() => expect(retry.getAttribute('aria-disabled')).toBe('true'))
    expect(document.activeElement).toBe(retry)
    await act(async () => answer(offline))
    expect((await within(dossierOf()).findByRole('alert')).textContent).toContain('Données non actualisées.')
    // The alert does not speak twice, so the status region says the retry failed too.
    await waitFor(() => expect(within(dossierOf()).getByRole('status').textContent).toBe('Données non actualisées.'))
    expect(retry.getAttribute('aria-disabled')).toBeNull()
    expect(document.activeElement).toBe(retry)
  })

  it('shows the refusal, not stale data, when a refresh is answered 404 or 403', async () => {
    const { gateway, queryClient } = await renderLoadedDossier()
    gateway.getAsset.mockResolvedValue(failure(404, 'ASSET_NOT_FOUND'))
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: detailKey(MM001.id) })
    })
    expect(plain((await screen.findByRole('alert')).textContent)).toContain('Exemplaire introuvable.')
    expect(screen.queryByRole('heading', { level: 2, name: /Multimètre 1 · MM-001/ })).toBeNull()
    expect(plain(document.body.textContent)).not.toContain('Données non actualisées.')

    gateway.getAsset.mockResolvedValue(failure(403, 'FORBIDDEN'))
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: detailKey(MM001.id) })
    })
    expect(plain((await screen.findByRole('alert')).textContent)).toContain("Votre compte n'a pas accès aux équipements.")
    expect(plain(document.body.textContent)).not.toContain('Données non actualisées.')
  })

  it.each([
    [404, 'ASSET_NOT_FOUND', 'Exemplaire introuvable.'],
    [403, 'FORBIDDEN', "Votre compte n'a pas accès aux équipements."],
  ])('moves focus to the refusal when a retry from the notice is answered %s', async (status, code, title) => {
    const { gateway, queryClient } = await renderLoadedDossier()
    gateway.getAsset.mockResolvedValue(offline)
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: detailKey(MM001.id) })
    })
    const notice = await within(dossierOf()).findByRole('alert')
    gateway.getAsset.mockResolvedValue(failure(status, code))
    const user = userEvent.setup()
    await user.click(within(notice).getByRole('button', { name: 'Réessayer' }))
    const refusal = await screen.findByRole('alert')
    expect(plain(refusal.textContent)).toContain(title)
    // The refusal replaces the unit in the same place: focus lands on it and it can hold focus, not on the body.
    const focused = document.activeElement as HTMLElement
    expect(focused.contains(refusal)).toBe(true)
    expect(focused.getAttribute('tabindex')).toBe('-1')
  })

  it('says it in English with the same words as the list', async () => {
    const { gateway, queryClient } = await renderLoadedDossier('en')
    gateway.getAsset.mockResolvedValue(offline)
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: detailKey(MM001.id) })
    })
    const notice = await within(screen.getByRole('group', { name: /Multimètre 1/ })).findByRole('alert')
    expect(notice.textContent).toContain('Data not refreshed.')
    expect(within(notice).getByRole('button', { name: 'Try again' })).toBeDefined()
  })

  it('does not show it for an initial failure: that keeps its own error and no unit', async () => {
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM001.id]: failure(500, 'INTERNAL_ERROR', 'trace-9001') } })
    renderEquipment(gateway)
    await screen.findByRole('heading', { level: 2, name: '1 exemplaire' })
    const alert = await screen.findByRole('alert')
    expect(plain(alert.textContent)).toContain("Le service n'a pas pu fournir ces données.")
    expect(plain(alert.textContent)).toContain('Identifiant de suivi : trace-9001')
    expect(plain(document.body.textContent)).not.toContain('Données non actualisées.')
    expect(screen.queryByRole('group', { name: /·/ })).toBeNull()
  })

  it('does not show it on the dossier when only the list refresh failed', async () => {
    const { gateway, queryClient } = await renderLoadedDossier()
    gateway.listAssets.mockResolvedValue(offline)
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['catalog', 'assets', 'list'] })
    })
    const alerts = await screen.findAllByRole('alert')
    expect(alerts).toHaveLength(1)
    expect(within(dossierOf()).queryByRole('alert')).toBeNull()
  })
})

describe.each<Locale>(['fr', 'en'])('Équipements in %s', (locale) => {
  const m = MESSAGES[locale]

  it('uses the catalog for every label and shows no key path', async () => {
    renderEquipment(fakeCatalogGateway({ pages: [ok(pageOf([MM001, MM002]))], units: { [MM001.id]: ok(MM001), [MM002.id]: ok(MM002) } }), { locale })
    await screen.findByRole('heading', { level: 2, name: plain(m.equipment.listTitle({ count: 2 })) })
    await waitFor(() => expect(plain(document.body.textContent)).toContain(plain(m.equipment.unknownNote)))
    const text = plain(document.body.textContent)
    expect(text).toContain(plain(m.equipment.reason.UNKNOWN_PHYSICAL_STATE))
    expect(text).toContain(plain(m.equipment.presenceInline.UNKNOWN))
    expect(text).toContain(plain(m.equipment.noPlacement))
    expect(text).toContain(plain(m.equipment.calibrationExpiredOn({ date: locale === 'fr' ? '8 sept. 2026, 00 h 00 HAE' : 'Sep 8, 2026, 12:00 a.m. EDT' })))
    expect(text).not.toMatch(/\b(equipment|shell)\.[a-zA-Z]+/)
    expect(screen.getByRole('navigation', { name: m.equipment.viewsLabel })).toBeDefined()
    if (locale === 'en') expect(text).not.toMatch(/Exemplaire|empêchement|Présence|Disponible/)
  })
})

describe('Équipements — unknown enumeration values (09 §3)', () => {
  it('renders the page with one unit in an unavailable state, and the other units untouched', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const odd = { ...MM002, operationalStatus: 'RETIRED', operationalDiagnostic: { evaluatedAt: MM002.operationalDiagnostic.evaluatedAt, reasons: ['QUARANTINED', 'UNKNOWN_PHYSICAL_STATE'] } }
    // Through the real parser, as the HTTP gateway would deliver it.
    const parsedOdd = parseAdminAssetView(JSON.parse(JSON.stringify(odd))) as AdminAssetView
    const gateway = fakeCatalogGateway({ pages: [ok(pageOf([MM001, parsedOdd]))], units: { [MM001.id]: ok(MM001), [MM002.id]: ok(parsedOdd) } })
    renderEquipment(gateway, { url: `/equipements?exemplaire=${MM002.id}` })
    const dossier = await screen.findByRole('group', { name: /Multimètre 2/ })
    expect(plain(dossier.textContent)).toContain('État indisponible')
    expect(plain(dossier.textContent)).toContain('Une valeur envoyée par le serveur')
    expect(plain(dossier.textContent)).not.toContain('RETIRED')
    expect(plain(dossier.textContent)).not.toContain('QUARANTINED')
    expect(rows()).toHaveLength(2)
    expect(plain(rows()[0]?.textContent)).toContain('Multimètre 1MM-001')
    expect(warn).toHaveBeenCalled()
  })
})

describe('Équipements — commands', () => {
  it('offers only explicit commands; readiness, availability and presence are never controls', async () => {
    renderEquipment(fakeCatalogGateway({ pages: [ok(pageOf([MM001]))], units: { [MM001.id]: ok(MM001) } }))
    await screen.findByRole('heading', { level: 2, name: /Multimètre 1 · MM-001/ })
    const main = screen.getByRole('main')
    expect(within(main).getAllByRole('button').map((button) => plain(button.textContent)).slice(0, 7)).toEqual([
      'Actualiser',
      'Nouvel exemplaire',
      'Ajouter un exemplaire',
      'Modifier',
      'Modifier le placement',
      'Attribuer un identifiant',
      'Archiver',
    ])
    // §3.1: one action zone under the title, the destructive command last.
    expect(within(screen.getByRole('group', { name: 'Actions sur l’exemplaire' })).getAllByRole('button').map((button) => plain(button.textContent))).toEqual(['Modifier', 'Modifier le placement', 'Attribuer un identifiant', 'Archiver'])
    // The only text input is the search, which filters the list and sets nothing.
    expect(within(main).queryAllByRole('textbox')).toEqual([])
    expect(within(main).getAllByRole('searchbox').map((input) => input.getAttribute('id') !== null)).toEqual([true])
    expect(within(main).queryAllByRole('combobox')).toEqual([])
  })
})
