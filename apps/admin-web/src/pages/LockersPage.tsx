import { useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { queryKeys } from '../api/queryKeys'
import { Link } from '../app/Link'
import { useLocation } from '../app/router'
import { pathOf } from '../app/routes'
import { ManagerShell } from '../app/shell/ManagerShell'
import { PageHead, SectionTabs, type SectionCount } from '../app/shell/PageHead'
import type { UserProfile } from '../features/auth/contract'
import { useSignOut } from '../features/auth/useSignOut'
import { useCurrentAdminProfile } from '../features/auth/useCurrentAdminProfile'
import { CatalogAlert } from '../features/catalog/CatalogAlert'
import { classifyCatalogFailure } from '../features/catalog/catalogFailure'
import { LIST_QUERY_BASE } from '../features/catalog/contract'
import { useAssetList } from '../features/catalog/useCatalogQueries'
import { lockerIdFromSearch, lockerIdsFromPlacements } from '../features/lockers/knownLockers'
import { LockerSkeleton, LockerStatusPanel } from '../features/lockers/LockerStatusPanel'
import { technicalInstantLabel } from '../features/lockers/lockerPresentation'
import { LAB_TIME_ZONE } from '../features/catalog/assetPresentation'
import { useLockerStatuses } from '../features/overview/useOverviewQueries'
import { HelpPanel } from '../features/pageTools/PageHelp'
import { RefreshControl } from '../features/pageTools/RefreshControl'
import { refetchAll } from '../features/pageTools/refetchAll'
import { usePageHelp } from '../features/pageTools/usePageHelp'
import { useI18n } from '../i18n/useI18n'
import '../app/page.css'
import '../features/catalog/equipment.css'
import '../features/lockers/locker-status.css'

// The same first page as Équipements, from the same definition: both screens share one cached request.
const KNOWN_LOCKERS_QUERY = { ...LIST_QUERY_BASE, page: 0 } as const

/**
 * Protected Casiers page (PHY-01 #29), read only: the status of each locker as the server evaluated it.
 * The locker comes from the address (`?casier=`) or, failing that, from the placements of the catalog;
 * there is no list-of-lockers route in P0.
 */
export function LockersPage({ sessionProfile }: { readonly sessionProfile: UserProfile }) {
  const i18n = useI18n()
  const { m } = i18n
  const { search } = useLocation()
  const currentProfile = useCurrentAdminProfile()
  const profile = currentProfile.data ?? sessionProfile

  const named = lockerIdFromSearch(search)
  const catalog = useAssetList(KNOWN_LOCKERS_QUERY, { enabled: named === null })
  const lockerIds = named !== null ? [named] : lockerIdsFromPlacements(catalog.data?.items ?? [])
  const catalogFailure = named === null && catalog.isError && catalog.data === undefined ? classifyCatalogFailure(catalog.error) : null
  const searching = named === null && catalog.isPending
  // The retry button of the catalog alert leaves the page while the request runs: the page takes focus, never the body.
  const mainRef = useRef<HTMLElement>(null)
  function retryCatalog() {
    mainRef.current?.focus()
    void catalog.refetch()
  }

  const statuses = useLockerStatuses(lockerIds)
  const client = useQueryClient()
  const help = usePageHelp('lockers')
  const read = statuses.filter((status) => status.data !== undefined)
  // The oldest locker read shown: the page is as fresh as its least fresh panel.
  const readAt = read.length === 0 || read.length < statuses.length ? null : Math.min(...read.map((status) => status.dataUpdatedAt))
  const refresh = () =>
    refetchAll(client, [
      { queryKey: [...queryKeys.lockers.all, 'status'], type: 'active' },
      { queryKey: queryKeys.custody.all, type: 'active' },
      ...(named === null ? [{ queryKey: queryKeys.catalog.all, type: 'active' as const }] : []),
    ])

  // Server evaluation of the page: the oldest of the lockers shown, as for the read instant.
  const evaluations = read.map((status) => status.data?.evaluatedAt ?? '').filter((instant) => !Number.isNaN(Date.parse(instant)))
  const oldest = evaluations.reduce<string | null>((min, instant) => (min === null || Date.parse(instant) < Date.parse(min) ? instant : min), null)
  const evaluated = technicalInstantLabel(oldest, i18n)

  // Sub-tab counts, only from the reads this page makes anyway. Équipements: the catalog's first page, read to find the
  // lockers. Casiers: the lockers found offline; a locker that could not be read makes it « N+ », or a dot when none is.
  const unavailableUnits: SectionCount = { badge: { kind: 'unavailable' }, tone: 'neutral', speech: m.equipment.unitsCountUnavailable }
  const equipmentCount: SectionCount | undefined =
    named !== null
      ? undefined
      : catalog.data !== undefined
        ? {
            badge: { kind: 'count', n: catalog.data.totalItems, partial: false },
            tone: 'neutral',
            speech: m.equipment.unitsCount({ count: catalog.data.totalItems }),
          }
        : catalogFailure !== null
          ? unavailableUnits
          : undefined
  const lockersCount = ((): SectionCount | undefined => {
    const unavailable: SectionCount = { badge: { kind: 'unavailable' }, tone: 'blocked', speech: m.lockers.offlineCountUnavailable }
    if (named !== null) return undefined
    if (catalogFailure !== null) return unavailable
    if (catalog.data === undefined || statuses.some((status) => status.data === undefined && !status.isError)) return undefined
    const offline = statuses.filter((status) => status.data?.connectionStatus === 'OFFLINE').length
    // The lockers come from the catalog's first page only: with more pages, others may exist.
    const partial = statuses.some((status) => status.data === undefined) || catalog.data.totalPages > 1
    if (offline === 0) return partial ? unavailable : undefined
    const speech = partial ? m.lockers.offlineCountPartial({ count: offline }) : m.lockers.offlineCount({ count: offline })
    return { badge: { kind: 'count', n: offline, partial }, tone: 'blocked', speech }
  })()
  const counts = { ...(equipmentCount && { equipment: equipmentCount }), ...(lockersCount && { lockers: lockersCount }) }

  const signOut = useSignOut()

  return (
    <ManagerShell currentPath={pathOf('lockers')} profile={profile} onSignOut={signOut} help={help}>
      <main id="contenu" className="ag-page" tabIndex={-1} ref={mainRef}>
        <PageHead
          title={m.bar.groups.fleet}
          accent={m.lockers.headingAccent}
          actions={<RefreshControl onRefresh={refresh} readAt={readAt} stale={statuses.some((status) => status.isRefetchError)} />}
        />
        <SectionTabs currentPath={pathOf('lockers')} counts={counts}>
          <span className="ag-lk-legend">{m.lockers.legend}</span>
        </SectionTabs>

        <HelpPanel help={help}>
          <p>{m.pageTools.labHours({ zone: LAB_TIME_ZONE })}</p>
        </HelpPanel>

        {searching && (
          <div className="ag-lockers">
            <section className="ag-card ag-lk-card ag-lk" aria-label={m.lockers.statusLabel} aria-busy="true">
              <p className="ag-sr-only" role="status">
                {m.lockers.loadingLockers}
              </p>
              <LockerSkeleton />
            </section>
          </div>
        )}

        {catalogFailure !== null && (
          <div className="ag-lk__alert">
            <CatalogAlert failure={catalogFailure} onRetry={retryCatalog} />
          </div>
        )}

        {!searching && catalogFailure === null && lockerIds.length === 0 && (
          <section className="ag-card ag-lk-card ag-lk ag-arrive" aria-label={m.lockers.statusLabel}>
            <div className="ag-list__empty">
              <p className="ag-list__empty-title">{m.lockers.emptyTitle}</p>
              <p className="ag-list__empty-body">{m.lockers.emptyBody}</p>
              <p className="ag-lk__empty-action">
                <Link className="ag-link" to={pathOf('equipment')}>
                  {m.lockers.emptyAction}
                </Link>
              </p>
            </div>
          </section>
        )}

        {lockerIds.length > 0 && (
          <div className="ag-lockers">
            {lockerIds.map((lockerId, index) => (
              <LockerStatusPanel key={lockerId} lockerId={lockerId} index={index} />
            ))}
          </div>
        )}

        {read.length > 0 && (
          <p className="ag-lk-pagefoot">
            {evaluated !== null && <span>{m.lockers.evaluatedNote({ time: evaluated })} </span>}
            <span>{m.lockers.readOnlyNote}</span>
          </p>
        )}
      </main>
    </ManagerShell>
  )
}
