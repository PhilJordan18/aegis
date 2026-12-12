import type { ReactNode, RefObject } from 'react'
import { Button } from '../../ui/Button'
import { Link } from '../../app/Link'
import { useI18n } from '../../i18n/useI18n'
import { StatusChip } from '../../ui/StatusChip'
import { anomaliesHref, NO_FILTERS as NO_ANOMALY_FILTERS } from '../anomalies/anomalyLocation'
import { anomalyTypeLabel, severityChip, statusChip } from '../anomalies/anomalyPresentation'
import { ChipLabel } from '../anomalies/ChipLabel'
import type { LabelIndex } from '../labels/labelIndex'
import { AssetName } from '../labels/Labels'
import { assetName, cellPart, holderText } from './rowParts'
import { assetLabelOf } from '../labels/labelText'
import type { AnomalyView } from '../anomalies/contract'
import type { LoanView, LockerOperationView, ReservationView, TransactionPage } from '../transactions/contract'
import { NO_FILTERS, transactionHref } from '../transactions/transactionHref'
import { lateChip, loanChip, operationChip, operationTypeLabel, reservationChip, transactionTimes } from '../transactions/transactionPresentation'
import { OverviewModule, PartialNotice } from './OverviewModule'
import { useMediaQuery } from '../landing/useMediaQuery'
import { NARROW_QUERY, NARROW_ROW_LIMIT, ROW_LIMIT, IN_PROGRESS_OPERATION_STATUSES, type AnomalySummary, type BlockRead, type LoanSummary, type OperationSummary } from './overviewModel'

interface BlockProps {
  readonly retrying: boolean
  readonly onRetry: () => void
  /** Place in the page's arrival order (#266). */
  readonly order: number
}

function Rows({ children }: { readonly children: ReactNode }) {
  return <ul className="ag-ov__body">{children}</ul>
}

interface RowProps {
  readonly to: string
  readonly chips: ReactNode
  readonly main: ReactNode
  readonly meta: ReactNode
  readonly action?: ReactNode
  /** Classes of the row's motion: `ag-fold` once handled, `ag-signal-new` when it arrived while the page was open. */
  readonly motion?: string
  /** The row is leaving: it is folded away and out of the tab order. */
  readonly leaving?: boolean
}

function Row({ to, chips, main, meta, action, motion, leaving = false }: RowProps) {
  const className = [action === undefined ? 'ag-ov__line' : 'ag-ov__line ag-ov__item', motion].filter(Boolean).join(' ')
  return (
    <li className={className} inert={leaving || undefined}>
      <Link className="ag-ov__row" to={to}>
        <span className="ag-ov__chips">{chips}</span>
        <span className="ag-ov__main">{main}</span>
        <span className="ag-ov__meta">{meta}</span>
      </Link>
      {action}
    </li>
  )
}

/** « Affichage de 5 sur 12. » when the page behind the link holds more than the block previews. */
/** The rows a module previews at the current width (§8.1). */
function useRowLimit(): number {
  return useMediaQuery(NARROW_QUERY) ? NARROW_ROW_LIMIT : ROW_LIMIT
}

function ShownNote({ shown, total }: { readonly shown: number; readonly total: number }) {
  const { m } = useI18n()
  return total > shown ? <span className="ag-ov__shown">{m.overview.shownOf({ shown, total })}</span> : null
}

function Foot({ to, label, shown, total }: { readonly to: string; readonly label: string; readonly shown: number; readonly total: number }) {
  return (
    <>
      <Link className="ag-link" to={to}>
        {label}
      </Link>
      <ShownNote shown={shown} total={total} />
    </>
  )
}

// ---------------------------------------------------------------- 1. anomalies

interface AnomaliesBlockProps extends BlockProps {
  readonly read: BlockRead<AnomalySummary>
  readonly labels: LabelIndex
  /** Opens the acknowledgement dialog in place (§2.3); the row stays a link to the dossier. */
  readonly onAcknowledge: (anomaly: AnomalyView) => void
  readonly headingRef: RefObject<HTMLHeadingElement | null>
  /**
   * The anomaly the server just confirmed as acknowledged, and its place in the rows: it folds away there (#266), even
   * once the list read again no longer holds it.
   */
  readonly folding: { readonly anomaly: AnomalyView; readonly index: number } | null
  /** Anomalies that arrived while the page was open: one glow each. */
  readonly fresh: ReadonlySet<string>
}

export function AnomaliesBlock({ read, labels, retrying, onRetry, onAcknowledge, headingRef, folding, fresh, order }: AnomaliesBlockProps) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.overview
  const summary = read.kind === 'ready' ? read.value : null
  const limit = useRowLimit()
  const rows = summary === null ? [] : summary.rows.slice(0, limit)
  const shown = folding === null || rows.some((row) => row.id === folding.anomaly.id) ? rows : [...rows.slice(0, folding.index), folding.anomaly, ...rows.slice(folding.index)]
  return (
    <OverviewModule
      title={t.anomalies}
      className="ag-ov__mod--anomalies"
      headingRef={headingRef}
      order={order}
      read={read}
      retrying={retrying}
      onRetry={onRetry}
      count={summary === null ? undefined : summary.total > 0 ? { text: t.anomaliesCount({ count: summary.total }) } : { text: t.noneAnomalies, none: true }}
      foot={summary === null ? undefined : <Foot to={anomaliesHref({ filters: { ...NO_ANOMALY_FILTERS, status: 'OPEN' }, page: 0, anomalyId: null })} label={summary.total > 0 ? t.viewAnomaliesCount({ count: summary.total }) : t.viewAnomalies} shown={rows.length} total={summary.total} />}
    >
      {shown.length > 0 && (
        <Rows>
          {shown.map((anomaly) => {
            const leaving = anomaly.id === folding?.anomaly.id
            return <AnomalyRow key={anomaly.id} anomaly={anomaly} labels={labels} onAcknowledge={onAcknowledge} leaving={leaving} motion={leaving ? 'ag-fold' : fresh.has(anomaly.id) ? 'ag-signal-new' : undefined} />
          })}
        </Rows>
      )}
    </OverviewModule>
  )
}

interface AnomalyRowProps {
  readonly anomaly: AnomalyView
  readonly labels: LabelIndex
  readonly onAcknowledge: (anomaly: AnomalyView) => void
  readonly leaving: boolean
  readonly motion: string | undefined
}

function AnomalyRow({ anomaly, labels, onAcknowledge, leaving, motion }: AnomalyRowProps) {
  const i18n = useI18n()
  const severity = severityChip(anomaly.severity, i18n)
  const status = statusChip(anomaly.status, i18n)
  const where = (
    <>
      {cellPart(anomaly.compartmentId, labels, i18n)}
      {anomaly.assetId !== null && (
        <>
          {' · '}
          <AssetName assetId={anomaly.assetId} label={labels.asset(anomaly.assetId)} />
        </>
      )}
    </>
  )
  return (
    <Row
      // Opened by identifier, in every status: the dossier is read by id, whatever the list's filter.
      to={anomaliesHref({ filters: NO_ANOMALY_FILTERS, page: 0, anomalyId: anomaly.id })}
      chips={
        <>
          <StatusChip role={severity.role} icon={severity.icon}>
            <ChipLabel chip={severity} />
          </StatusChip>
          <StatusChip role={status.role} icon={status.icon}>
            {status.label}
          </StatusChip>
        </>
      }
      main={anomalyTypeLabel(anomaly, i18n)}
      leaving={leaving}
      motion={motion}
      action={
        // The server's status decides: only an open anomaly is acknowledged, and acknowledging never resolves it.
        anomaly.status === 'OPEN' ? (
          <Button variant="secondary" size="sm" aria-label={i18n.m.overview.acknowledgeRow({ what: anomalyTypeLabel(anomaly, i18n) })} onClick={() => onAcknowledge(anomaly)}>
            {i18n.m.anomalies.acknowledge}
          </Button>
        ) : undefined
      }
      // The time never breaks across two lines, and stays in the laboratory zone like every other row of this page.
      // Below 560 px it is placed on the chips line (§8.6) but stays last in the DOM: the reading order is unchanged.
      meta={
        <>
          <span className="ag-ov__where">{where}</span>
          <span className="ag-ov__when">
            <span className="ag-ov__when-lead">
              {' · '}
              {i18n.m.anomalies.detectedLead}
            </span>
            <span className="ag-nowrap">{transactionTimes(i18n).short(anomaly.detectedAt)}</span>
          </span>
        </>
      }
    />
  )
}

// -------------------------------------------------------------------- 2. loans

export function LoansBlock({ read, retrying, onRetry, order }: BlockProps & { readonly read: BlockRead<LoanSummary> }) {
  const i18n = useI18n()
  const { m, locale } = i18n
  const t = m.overview
  const times = transactionTimes(i18n)
  const summary = read.kind === 'ready' ? read.value : null
  const limit = useRowLimit()
  const unread = summary?.gaps.find((gap) => gap.kind === 'unread')
  const truncated = summary?.gaps.find((gap) => gap.kind === 'truncated')

  let count: { text: string; none?: boolean } | undefined
  if (summary !== null) {
    const { n, complete } = summary.count
    if (complete) count = n > 0 ? { text: t.loansObserved({ count: n }) } : { text: t.noneLoans, none: true }
    else count = n > 0 ? { text: t.loansObservedAmongRead({ count: n }) } : { text: t.loansNoneAmongRead, none: true }
  }

  const list = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' })
  return (
    <OverviewModule
      title={t.loans}
      className="ag-ov__mod--loans"
      order={order}
      read={read}
      retrying={retrying}
      onRetry={onRetry}
      count={count}
      foot={summary === null ? undefined : <Foot to={transactionHref({ view: 'loans' })} label={t.viewLoans} shown={Math.min(summary.overdue.length, limit)} total={summary.overdue.length} />}
    >
      {summary !== null && summary.overdue.length > 0 && (
        <Rows>
          {summary.overdue.slice(0, limit).map((loan) => (
            <Row
              key={loan.id}
              to={transactionHref({ view: 'loans', selectedId: loan.id })}
              chips={
                <>
                  <LoanStatusChip loan={loan} />
                  <LateChip />
                </>
              }
              main={assetName(loan.asset)}
              meta={
                <>
                  <strong>{m.reservations.lateSince({ time: times.short(loan.dueAt) })}</strong> · {holderText(loan.holder, i18n)} · <span className="ag-ov__open">{t.openLoan}</span>
                </>
              }
            />
          ))}
        </Rows>
      )}
      {unread !== undefined && unread.kind === 'unread' && (
        <PartialNotice title={t.partialTitle} onRetry={onRetry} retrying={retrying}>
          {t.loansUnreadBody({ statuses: list.format(unread.statuses.map((status) => m.reservations.status.loan[status])) })}
        </PartialNotice>
      )}
      {truncated !== undefined && truncated.kind === 'truncated' && <PartialNotice title={t.partialTitle}>{t.loansTruncatedBody({ read: truncated.read, total: truncated.total })}</PartialNotice>}
    </OverviewModule>
  )
}

function LoanStatusChip({ loan }: { readonly loan: LoanView }) {
  const i18n = useI18n()
  const chip = loanChip(loan.status, i18n)
  return (
    <StatusChip role={chip.role} icon={chip.icon}>
      {chip.label}
    </StatusChip>
  )
}

function LateChip() {
  const i18n = useI18n()
  const chip = lateChip(i18n)
  return (
    <StatusChip role={chip.role} icon={chip.icon}>
      {chip.label}
    </StatusChip>
  )
}

// ---------------------------------------------------------------- 4. operations

export function OperationsBlock({ read, labels, retrying, onRetry, order }: BlockProps & { readonly read: BlockRead<OperationSummary>; readonly labels: LabelIndex }) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.overview
  const times = transactionTimes(i18n)
  const summary = read.kind === 'ready' ? read.value : null
  const limit = useRowLimit()
  const operationRows = summary === null ? [] : summary.rows.slice(0, limit)

  let count: { text: string; none?: boolean } | undefined
  if (summary !== null) {
    const { n, complete } = summary.count
    if (complete) count = n > 0 ? { text: t.operationsObserved({ count: n }) } : { text: t.noneOperations, none: true }
    else count = n > 0 ? { text: t.operationsObservedAmongRead({ count: n }) } : { text: t.operationsNoneAmongRead, none: true }
  }

  return (
    <OverviewModule
      title={t.operations}
      className="ag-ov__mod--operations"
      order={order}
      read={read}
      retrying={retrying}
      onRetry={onRetry}
      count={count}
      foot={summary === null ? undefined : <Foot to={transactionHref({ view: 'operations' })} label={summary.count.complete && summary.count.n > 0 ? t.viewOperationsCount({ count: summary.count.n }) : t.viewOperations} shown={operationRows.length} total={summary.count.n} />}
    >
      {operationRows.length > 0 && (
        <Rows>
          {operationRows.map((operation) => (
            <OperationRow key={operation.id} operation={operation} labels={labels} expiresAt={operation.expiresAt === null ? null : times.clock(operation.expiresAt)} />
          ))}
        </Rows>
      )}
      {summary !== null && summary.unread.length > 0 && (
        <PartialNotice title={t.partialTitle} onRetry={onRetry} retrying={retrying}>
          {t.operationsUnreadBody({ missing: summary.unread.length, total: IN_PROGRESS_OPERATION_STATUSES.length })}
        </PartialNotice>
      )}
      {summary?.truncated === true && <PartialNotice title={t.partialTitle}>{t.operationsTruncatedBody}</PartialNotice>}
      <p className="ag-ov__note">{t.operationsNote}</p>
    </OverviewModule>
  )
}

function OperationRow({ operation, labels, expiresAt }: { readonly operation: LockerOperationView; readonly labels: LabelIndex; readonly expiresAt: string | null }) {
  const i18n = useI18n()
  const chip = operationChip(operation.status, i18n)
  // ADR-021: a remote opening of an empty compartment names no equipment.
  const asset =
    operation.assetId === null ? i18n.m.reservations.noAssetEmptyCell : <AssetName assetId={operation.assetId} label={assetLabelOf(labels, operation.assetId, operation.asset)} withModel={false} />
  const cell = cellPart(operation.compartmentId, labels, i18n)
  return (
    <Row
      to={transactionHref({ view: 'operations', selectedId: operation.id })}
      chips={
        <StatusChip role={chip.role} icon={chip.icon}>
          {chip.label}
        </StatusChip>
      }
      main={
        <>
          {operationTypeLabel(operation.type, i18n)} · {asset}
        </>
      }
      meta={
        <>
          {cell}
          {expiresAt !== null && ` · ${i18n.m.overview.expiresAt({ time: expiresAt })}`}
        </>
      }
    />
  )
}

// -------------------------------------------------------------- 5. reservations

export function ReservationsBlock({ read, retrying, onRetry, order }: BlockProps & { readonly read: BlockRead<TransactionPage<ReservationView>> }) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.overview
  const times = transactionTimes(i18n)
  const page = read.kind === 'ready' ? read.value : null
  const limit = useRowLimit()
  const items = page === null ? [] : page.items.slice(0, limit)
  const active = { ...NO_FILTERS, status: 'ACTIVE' }
  return (
    <OverviewModule
      title={t.reservations}
      className="ag-ov__mod--reservations"
      order={order}
      read={read}
      retrying={retrying}
      onRetry={onRetry}
      count={page === null ? undefined : page.totalItems > 0 ? { text: t.reservationsCount({ count: page.totalItems }) } : { text: t.noneReservations, none: true }}
      foot={page === null ? undefined : <Foot to={transactionHref({ view: 'reservations', filters: active })} label={page.totalItems > 0 ? t.viewReservationsCount({ count: page.totalItems }) : t.viewReservations} shown={items.length} total={page.totalItems} />}
    >
      {items.length > 0 && (
        <Rows>
          {items.map((reservation) => {
            const chip = reservationChip(reservation.status, i18n)
            return (
              <Row
                key={reservation.id}
                to={transactionHref({ view: 'reservations', selectedId: reservation.id, filters: active })}
                chips={
                  <StatusChip role={chip.role} icon={chip.icon}>
                    {chip.label}
                  </StatusChip>
                }
                main={assetName(reservation.asset)}
                meta={
                  <>
                    {t.untilTime({ time: times.short(reservation.reservedUntil) })} · {holderText(reservation.user, i18n)}
                  </>
                }
              />
            )
          })}
        </Rows>
      )}
    </OverviewModule>
  )
}
