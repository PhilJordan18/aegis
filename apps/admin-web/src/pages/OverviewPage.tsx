import { useEffect, useRef, useState } from 'react'
import { pathOf } from '../app/routes'
import { ManagerShell } from '../app/shell/ManagerShell'
import { PageHead } from '../app/shell/PageHead'
import type { UserProfile } from '../features/auth/contract'
import { useSignOut } from '../features/auth/useSignOut'
import { useCurrentAdminProfile } from '../features/auth/useCurrentAdminProfile'
import { LAB_TIME_ZONE } from '../features/catalog/assetPresentation'
import { LockerConnectionBanners, LockersBlock } from '../features/overview/LockersModule'
import { ModuleAlert } from '../features/overview/OverviewModule'
import { AnomaliesBlock, LoansBlock, OperationsBlock, ReservationsBlock } from '../features/overview/OverviewBlocks'
import { oldestRead, readOf, summarizeAnomalies, summarizeLoans, summarizeOperations, type BlockRead } from '../features/overview/overviewModel'
import { useActiveReservations, useInProgressOperationReads, useLockerStatuses, useOpenAnomalies, useOpenLoanReads, useOverviewLockers, useOverviewRefresh } from '../features/overview/useOverviewQueries'
import { LeadCard, TodayHero } from '../features/overview/TodayTop'
import { heroOf, leadOf } from '../features/overview/todayModel'
import { useLabelIndex } from '../features/labels/useLabelIndex'
import { LabelIndexNotice } from '../features/labels/LabelIndexNotice'
import { HelpPanel } from '../features/pageTools/PageHelp'
import { RefreshControl } from '../features/pageTools/RefreshControl'
import { usePageHelp } from '../features/pageTools/usePageHelp'
import { AcknowledgeDialog } from '../features/anomalies/AcknowledgeDialog'
import type { AnomalyView } from '../features/anomalies/contract'
import { useNewArrivals } from '../features/anomalies/useNewArrivals'
import type { LockerStatus } from '../features/lockers/contract'
import { SummaryBand } from '../features/overview/SummaryBand'
import { allClearOf, bandTiles } from '../features/overview/summaryBand'
import { useI18n } from '../i18n/useI18n'
import { Alert } from '../ui/Alert'
import '../app/page.css'
import '../features/catalog/equipment.css'
import '../features/overview/overview.css'
import '../features/transactions/transactions.css'

/** The product's name, the same in every language: the title reads « Aegis aujourd'hui » (board V3). */
const PRODUCT = 'Aegis'

/** A little beyond `--ag-motion-ack` (320 ms): the folded row leaves the list once its fold has ended. */
const FOLD_MS = 360

/** Arrival order (#266): the figure, the lead card, the five tiles left to right, the blocks, the lockers last. */
const ARRIVAL = { band: 2, anomalies: 7, loans: 8, operations: 9, reservations: 10, lockers: 11 } as const

/**
 * Today (« Aujourd'hui », #159, restyled by #266 to boards V3, V3 Calme, V3 Dégradé and V3 Chargement): what needs an
 * administrator's attention. On top, the figure of the points to handle and the one to handle first; under them the
 * summary band, linked to the filtered pages; then the blocks in the order of sections.md §5.1 (open anomalies,
 * overdue loans, locker, operations in progress, active reservations), read only. Each block reads its own routes
 * and keeps its own loading, error, stale and empty states: a route that fails is an error in its block, never a
 * zero, and never a reason to hide another block. Counts are the server's; a count the contract cannot give is a
 * minimum, said as such. The only actions here are the acknowledgement of an open anomaly, with the dialog of the
 * Anomalies page, and the locker's schedule when it is closed or has no zone.
 */
export function OverviewPage({ sessionProfile }: { readonly sessionProfile: UserProfile }) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.overview
  const currentProfile = useCurrentAdminProfile()
  const profile = currentProfile.data ?? sessionProfile

  const anomaliesQuery = useOpenAnomalies()
  const loanQueries = useOpenLoanReads()
  const operationQueries = useInProgressOperationReads()
  const reservationsQuery = useActiveReservations()
  const lockersQuery = useOverviewLockers()
  const refresh = useOverviewRefresh()
  const help = usePageHelp('overview')

  const anomalies = summarizeAnomalies(readOf(anomaliesQuery))
  const loans = summarizeLoans(loanQueries.map(readOf))
  const operations = summarizeOperations(operationQueries.map(readOf))
  const reservations = readOf(reservationsQuery)
  const lockers = readOf(lockersQuery)

  const lockerPage = lockers.kind === 'ready' ? lockers.value : undefined
  const statusQueries = useLockerStatuses(lockerPage?.items.map((locker) => locker.id) ?? [])
  const statuses = new Map<string, (typeof statusQueries)[number]>()
  lockerPage?.items.forEach((locker, index) => {
    const query = statusQueries[index]
    if (query !== undefined) statuses.set(locker.id, query)
  })
  const statusReads = new Map<string, BlockRead<LockerStatus>>([...statuses].map(([id, query]) => [id, readOf(query)]))
  const labels = useLabelIndex()

  const reads: readonly BlockRead<unknown>[] = [anomalies, loans, operations, reservations, lockers]
  const readAt = oldestRead(reads)

  // Every block failed the same way: one alert says it once, instead of five copies of the same sentence (states §2).
  const failures = reads.flatMap((read) => (read.kind === 'failed' ? [read.failure] : []))
  const firstFailure = failures[0]
  const sameFailure = failures.length === reads.length && firstFailure !== undefined && firstFailure.kind !== 'ended' && failures.every((failure) => failure.kind === firstFailure.kind)

  const signOut = useSignOut()

  const anomaliesHeadingRef = useRef<HTMLHeadingElement>(null)
  const sessions = useRef(0)
  const focusTitleAfterClose = useRef(false)
  const [acknowledging, setAcknowledging] = useState<{ readonly session: number; readonly open: boolean; readonly anomaly: AnomalyView } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [folding, setFolding] = useState<{ readonly anomaly: AnomalyView; readonly index: number; readonly readAt: number; readonly done: boolean } | null>(null)
  useEffect(() => {
    if (acknowledging?.open !== false || !focusTitleAfterClose.current) return
    focusTitleAfterClose.current = false
    // The row and its button leave the block once the list is read again: the block's title takes focus.
    anomaliesHeadingRef.current?.focus()
  }, [acknowledging])
  const openAcknowledgement = (anomaly: AnomalyView) => {
    sessions.current += 1
    focusTitleAfterClose.current = false
    setAnnouncement('')
    setAcknowledging({ session: sessions.current, open: true, anomaly })
  }
  const closeAcknowledgement = () => setAcknowledging((current) => (current === null ? null : { ...current, open: false }))
  /** The server confirmed: the row folds where it stands, then leaves once its fold ended and the list was read again. */
  const foldAway = (anomaly: AnomalyView) => {
    const index = anomalies.kind === 'ready' ? anomalies.value.rows.findIndex((row) => row.id === anomaly.id) : -1
    if (index < 0) return
    setFolding({ anomaly, index, readAt: anomaliesQuery.dataUpdatedAt, done: false })
    window.setTimeout(() => setFolding((current) => (current?.anomaly.id === anomaly.id ? { ...current, done: true } : current)), FOLD_MS)
  }
  const fold = folding !== null && !(folding.done && (anomaliesQuery.dataUpdatedAt !== folding.readAt || anomaliesQuery.isError)) ? folding : null

  const fresh = useNewArrivals('overview', anomaliesQuery.data?.items)

  const lockerOffline = [...statuses.values()].some((query) => query.data?.connectionStatus === 'OFFLINE')
  const tiles = bandTiles({ anomalies, anomalyPage: anomaliesQuery.data, loans, lockers, statuses, operations, reservations }, i18n)
  const allClear = allClearOf(anomalies, loans, tiles, lockerOffline)
  const today = { anomalies, loans, lockers, statuses: statusReads }
  const hero = heroOf(today)
  const lead = leadOf(hero, { ...today, anomalyPage: anomaliesQuery.data })
  const firstLocker = lockerPage?.items[0]
  const allQueries = [anomaliesQuery, ...loanQueries, ...operationQueries, reservationsQuery, lockersQuery, ...statusQueries]
  const leadQueries = [anomaliesQuery, ...loanQueries, lockersQuery, ...statusQueries]

  const refetchFailed = (queries: readonly { isError: boolean; refetch: () => unknown }[]) => () => queries.forEach((query) => query.isError && void query.refetch())
  const retryAll = () => {
    refetchFailed([anomaliesQuery, ...loanQueries, ...operationQueries, reservationsQuery, lockersQuery])()
  }

  return (
    <ManagerShell currentPath={pathOf('overview')} profile={profile} onSignOut={signOut} help={help}>
      <main id="contenu" className="ag-page ag-today" tabIndex={-1}>
        <PageHead title={PRODUCT} accent={t.headingAccent} actions={<RefreshControl onRefresh={refresh} readAt={readAt} stale={reads.some((read) => read.kind === 'ready' && read.stale)} />} />

        <HelpPanel help={help}>
          <p>{t.lead}</p>
          <p>{t.successiveReadsNote}</p>
          <p>{m.pageTools.labHours({ zone: LAB_TIME_ZONE })}</p>
          {labels.health === 'partial' && <p>{m.labels.partial}</p>}
        </HelpPanel>

        {!sameFailure && <LabelIndexNotice health={labels.health} onRetry={labels.retry} />}

        {sameFailure ? (
          <div className="ag-ov__pageerr">
            {firstFailure.kind === 'forbidden' ? (
              <Alert kind="error" icon="status-error" title={t.forbiddenPageTitle}>
                <p>{m.equipment.forbiddenBody}</p>
              </Alert>
            ) : (
              <ModuleAlert failure={firstFailure} onRetry={retryAll} retrying={anomaliesQuery.isFetching} />
            )}
          </div>
        ) : (
          <>
            <LockerConnectionBanners lockers={lockerPage} statuses={statuses} />
            <section className="ag-today__top" aria-label={t.topLabel} aria-busy={hero.kind === 'pending' || undefined}>
              <TodayHero hero={hero} allClear={allClear} />
              <LeadCard
                lead={lead}
                readAt={readAt}
                labels={labels}
                fresh={fresh}
                onAcknowledge={openAcknowledgement}
                onRetry={refetchFailed(leadQueries)}
                retrying={leadQueries.some((query) => query.isFetching)}
                quiet={{ locker: firstLocker, status: firstLocker === undefined ? undefined : statusReads.get(firstLocker.id), more: Math.max(0, (lockerPage?.items.length ?? 0) - 1), operations }}
              />
            </section>
            <SummaryBand tiles={tiles} order={ARRIVAL.band} onRetryStale={() => void refresh()} retrying={allQueries.some((query) => query.isFetching)} />
            <div className="ag-ov">
              <AnomaliesBlock
                read={anomalies}
                labels={labels}
                order={ARRIVAL.anomalies}
                retrying={anomaliesQuery.isFetching}
                onRetry={refetchFailed([anomaliesQuery])}
                onAcknowledge={openAcknowledgement}
                headingRef={anomaliesHeadingRef}
                folding={fold}
                fresh={fresh}
              />
              <LoansBlock read={loans} order={ARRIVAL.loans} retrying={loanQueries.some((query) => query.isFetching)} onRetry={refetchFailed(loanQueries)} />
              <LockersBlock read={lockers} statuses={statuses} order={ARRIVAL.lockers} retrying={lockersQuery.isFetching} onRetry={refetchFailed([lockersQuery])} />
              <OperationsBlock read={operations} labels={labels} order={ARRIVAL.operations} retrying={operationQueries.some((query) => query.isFetching)} onRetry={refetchFailed(operationQueries)} />
              <ReservationsBlock read={reservations} order={ARRIVAL.reservations} retrying={reservationsQuery.isFetching} onRetry={refetchFailed([reservationsQuery])} />
            </div>
          </>
        )}
        <p className="ag-sr-only" role="status">
          {announcement}
        </p>
        {acknowledging !== null && (
          <AcknowledgeDialog
            key={`acknowledge-${acknowledging.session}`}
            open={acknowledging.open}
            anomaly={acknowledging.anomaly}
            onClose={() => {
              // After a refusal the list is read again behind the dialog, and the row may be gone with its button.
              closeAcknowledgement()
            }}
            onAcknowledged={() => {
              focusTitleAfterClose.current = true
              foldAway(acknowledging.anomaly)
              setAnnouncement(t.acknowledgedAnnounce)
              closeAcknowledgement()
            }}
            onRefused={() => {
              focusTitleAfterClose.current = true
            }}
          />
        )}
      </main>
    </ManagerShell>
  )
}
