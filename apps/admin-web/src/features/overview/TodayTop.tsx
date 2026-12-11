import { useId, type CSSProperties, type ReactNode } from 'react'
import { pathOf } from '../../app/routes'
import { FORMAT_LOCALE } from '../../i18n/locale'
import { useI18n, type I18n } from '../../i18n/useI18n'
import { Button, ButtonLink } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import { StatusChip } from '../../ui/StatusChip'
import { anomaliesHref, NO_FILTERS as NO_ANOMALY_FILTERS } from '../anomalies/anomalyLocation'
import { anomalyTypeLabel, severityChip } from '../anomalies/anomalyPresentation'
import type { AnomalyView } from '../anomalies/contract'
import { LAB_TIME_ZONE } from '../catalog/assetPresentation'
import type { AdminLockerView } from '../custody/contract'
import { useCountUp } from '../display/useCountUp'
import type { LabelIndex } from '../labels/labelIndex'
import { AssetName } from '../labels/Labels'
import type { LockerStatus } from '../lockers/contract'
import { connectionChip, windowView } from '../lockers/lockerPresentation'
import { transactionHref } from '../transactions/transactionHref'
import { transactionTimes } from '../transactions/transactionPresentation'
import type { TransactionFailure } from '../transactions/transactionFailure'
import { assetName, cellPart, holderText } from './rowParts'
import type { BlockRead, OperationSummary } from './overviewModel'
import type { AllClear } from './summaryBand'
import { windowTime } from './summaryBand'
import type { Hero, Lead, Missing } from './todayModel'

const order = (index: number) => ({ '--ag-i': index }) as CSSProperties

/**
 * The figure of Today (boards V3, V3 Calme, V3 Dégradé): the points that ask for an intervention. The visible figure
 * counts from the previous value to the new one; assistive technologies read one sentence with the final value at
 * once. A failed or partial read never counts: it is « N+ », or « — » when nothing was counted.
 */
export function TodayHero({ hero, allClear }: { readonly hero: Hero; readonly allClear: AllClear }) {
  const { m, locale } = useI18n()
  const t = m.overview
  const counted = useCountUp(hero.kind === 'complete' ? hero.n : null)
  const number = new Intl.NumberFormat(FORMAT_LOCALE[locale])

  if (hero.kind === 'pending') {
    return (
      <div className="ag-today__hero" aria-hidden="true">
        <span className="ag-sk ag-today__skbig" />
        <span className="ag-today__words">
          <span className="ag-sk ag-today__skhl" />
          <span className="ag-sk ag-today__sksub" />
        </span>
      </div>
    )
  }

  let figure: string
  let headline: string
  let spoken: string | null
  let sub: string | null
  let calm = false
  if (hero.kind === 'complete' && hero.n === 0) {
    figure = number.format(0)
    calm = allClear.kind === 'clear'
    // « Aucune intervention en attente » only when every read is complete and current (§2.2): else the zero is said as a count.
    headline = calm ? t.heroClear : t.heroPoints({ count: 0 })
    spoken = calm ? null : t.heroCount({ count: 0 })
    sub = calm ? t.heroClearNote : allClear.kind === 'notConfirmed' ? t.notConfirmed : null
  } else if (hero.kind === 'complete') {
    figure = number.format(counted ?? hero.n)
    headline = t.heroPoints({ count: hero.n })
    spoken = t.heroCount({ count: hero.n })
    const { anomalies, late, offline } = hero.parts
    const parts = [anomalies > 0 ? t.heroAnomalies({ count: anomalies }) : null, late > 0 ? t.heroLate({ count: late }) : null, offline > 0 ? t.heroOffline({ count: offline }) : null]
    sub = parts.filter((part) => part !== null).join(' · ') || null
  } else if (hero.kind === 'atLeast') {
    figure = t.tileAtLeast({ count: hero.n })
    headline = t.heroAtLeast({ count: hero.n })
    spoken = t.heroAtLeastSpoken({ count: hero.n })
    sub = t.heroIncomplete
  } else {
    figure = '—'
    headline = t.heroUnavailableSpoken
    spoken = null
    sub = t.heroIncomplete
  }

  return (
    <div className="ag-today__hero ag-arrive" style={order(0)}>
      <span className={`ag-today__big${calm ? ' ag-today__big--calm' : ''}`} aria-hidden="true">
        {figure}
      </span>
      <span className="ag-today__words">
        <span className="ag-today__hl" aria-hidden={spoken === null ? undefined : true}>
          {headline}
        </span>
        {spoken !== null && <span className="ag-sr-only">{spoken}</span>}
        {sub !== null && <span className="ag-today__sub">{sub}</span>}
      </span>
    </div>
  )
}

/** What the quiet lead card says when nothing waits: the first locker and the operations in progress. */
export interface QuietFacts {
  readonly locker: AdminLockerView | undefined
  readonly status: BlockRead<LockerStatus> | undefined
  readonly more: number
  readonly operations: BlockRead<OperationSummary>
}

interface LeadCardProps {
  readonly lead: Lead
  /** Epoch ms of the oldest read the page shows: « dernière lecture réussie ». */
  readonly readAt: number | null
  readonly labels: LabelIndex
  /** Anomalies that arrived while the page was open: the lead card glows once when it names one. */
  readonly fresh: ReadonlySet<string>
  readonly onAcknowledge: (anomaly: AnomalyView) => void
  /** Reads again what failed. */
  readonly onRetry: () => void
  readonly retrying: boolean
  readonly quiet: QuietFacts
}

/**
 * The lead card: the one item to handle first, or why that cannot be said (an incomplete read), or the locker when
 * nothing waits. Its actions are the ones of the page: « Reconnaître » opens the same dialog as the row, the links open
 * the dossier in the page that owns it.
 */
export function LeadCard(props: LeadCardProps) {
  const { lead } = props
  if (lead.kind === 'pending') {
    return (
      <div className="ag-card ag-card--lead ag-today__lead" aria-hidden="true">
        <span className="ag-today__leadtop">
          <span className="ag-sk ag-today__skchip" />
          <span className="ag-sk ag-today__sktime" />
        </span>
        <span className="ag-today__leadbody">
          <span className="ag-sk ag-today__skmark" />
          <span className="ag-today__leadtext">
            <span className="ag-sk ag-today__skkicker" />
            <span className="ag-sk ag-today__sktitle" />
            <span className="ag-sk ag-today__sksub" />
          </span>
        </span>
        <span className="ag-today__actions">
          <span className="ag-sk ag-today__skbtn" />
          <span className="ag-sk ag-today__skbtn" />
        </span>
      </div>
    )
  }
  return (
    <div className="ag-today__leadslot ag-arrive" style={order(1)}>
      <LeadContent {...props} lead={lead} />
    </div>
  )
}

function LeadContent({ lead, readAt, labels, fresh, onAcknowledge, onRetry, retrying, quiet }: LeadCardProps & { readonly lead: Exclude<Lead, { kind: 'pending' }> }) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.overview
  const times = transactionTimes(i18n)
  const sameDay = (instant: string) => dayTime(instant, readAt === null ? null : new Date(readAt).toISOString(), times)
  const notRefreshed = (
    <StatusChip role="unknown" icon="status-clock">
      {m.pageTools.notRefreshed}
    </StatusChip>
  )

  switch (lead.kind) {
    case 'incomplete': {
      const failed = lead.missing.flatMap((gap) => (gap.kind === 'failed' ? [gap.failure] : []))
      const retryable = failed.some((failure) => failure.kind !== 'forbidden' && failure.kind !== 'ended')
      const traceId = failed.flatMap((failure) => (failure.kind === 'serviceError' && failure.traceId ? [failure.traceId] : []))[0]
      const first = failed[0]
      return (
        <LeadFrame
          tone="warn"
          chips={
            <StatusChip role="unknown" icon="status-clock">
              {t.leadIncomplete}
            </StatusChip>
          }
          time={readAt === null ? null : t.leadLastRead({ time: times.clock(new Date(readAt).toISOString()) })}
          title={incompleteTitle(lead.missing, i18n)}
          sub={`${first === undefined ? t.leadPartialBody : failureSentence(first, i18n)} ${t.leadNoZero}`}
          actions={
            (retryable || traceId !== undefined) && (
              <>
                {retryable && (
                  <Button variant="secondary" busy={retrying} onClick={() => !retrying && onRetry()}>
                    {m.equipment.retry}
                  </Button>
                )}
                {traceId !== undefined && (
                  <span className="ag-today__trace">
                    {m.equipment.traceIdLabel} <code>{traceId}</code>
                  </span>
                )}
              </>
            )
          }
        />
      )
    }
    case 'anomaly': {
      const { anomaly } = lead
      const severity = severityChip(anomaly.severity, i18n)
      const what = anomalyTypeLabel(anomaly, i18n)
      return (
        <LeadFrame
          key={anomaly.id}
          tone={anomaly.severity === 'HIGH' ? 'high' : 'plain'}
          signal={fresh.has(anomaly.id)}
          chips={
            <>
              <StatusChip role="neutral" icon="status-info">
                {t.leadFirst}
              </StatusChip>
              {lead.stale && notRefreshed}
            </>
          }
          time={t.leadDetectedAt({ time: sameDay(anomaly.detectedAt) })}
          mark="alert"
          kicker={t.leadAnomalyKicker({ severity: severity.label })}
          title={what}
          sub={
            <>
              {cellPart(anomaly.compartmentId, labels, i18n)}
              {anomaly.assetId !== null && (
                <>
                  {' · '}
                  <AssetName assetId={anomaly.assetId} label={labels.asset(anomaly.assetId)} />
                </>
              )}
            </>
          }
          actions={
            <>
              {anomaly.status === 'OPEN' && (
                <Button variant="primary" aria-label={t.acknowledgeRow({ what })} onClick={() => onAcknowledge(anomaly)}>
                  {m.anomalies.acknowledge}
                </Button>
              )}
              <ButtonLink variant="secondary" to={anomaliesHref({ filters: NO_ANOMALY_FILTERS, page: 0, anomalyId: anomaly.id })}>
                {t.openDossier}
              </ButtonLink>
            </>
          }
        />
      )
    }
    case 'anomalies':
      return (
        <LeadFrame
          tone="plain"
          chips={lead.stale ? notRefreshed : null}
          time={null}
          mark="alert"
          title={t.leadAnomaliesTitle({ count: lead.total })}
          sub={t.leadAnomaliesBody}
          actions={
            <ButtonLink variant="primary" to={anomaliesHref({ filters: { ...NO_ANOMALY_FILTERS, status: 'OPEN' }, page: 0, anomalyId: null })}>
              {t.viewAnomaliesCount({ count: lead.total })}
            </ButtonLink>
          }
        />
      )
    case 'loan':
      return (
        <LeadFrame
          tone="plain"
          chips={
            <>
              <StatusChip role="neutral" icon="status-info">
                {t.leadFirst}
              </StatusChip>
              {lead.stale && notRefreshed}
            </>
          }
          time={m.reservations.lateSince({ time: times.short(lead.loan.dueAt) })}
          mark="status-clock"
          kicker={t.leadLoanKicker}
          title={assetName(lead.loan.asset)}
          sub={holderText(lead.loan.holder, i18n)}
          actions={
            <ButtonLink variant="primary" to={transactionHref({ view: 'loans', selectedId: lead.loan.id })}>
              {t.openLoan}
            </ButtonLink>
          }
        />
      )
    case 'offline':
      return (
        <LeadFrame
          tone="plain"
          chips={
            <>
              <StatusChip role="neutral" icon="status-info">
                {t.leadFirst}
              </StatusChip>
              {lead.stale && notRefreshed}
            </>
          }
          time={lead.status.lastSeenAt === null ? m.lockers.neverSignal : t.tileOfflineSince({ time: times.short(lead.status.lastSeenAt) })}
          mark="status-offline"
          kicker={t.leadOfflineKicker}
          title={<span className="ag-today__mono">{lead.locker.code}</span>}
          sub={t.lastKnown}
          actions={
            <ButtonLink variant="primary" to={pathOf('lockers')}>
              {t.leadSeeLocker}
            </ButtonLink>
          }
        />
      )
    case 'quiet':
      return <QuietLead quiet={quiet} />
  }
}

function QuietLead({ quiet: { locker, status, more, operations } }: { readonly quiet: QuietFacts }) {
  const i18n = useI18n()
  const { m } = i18n
  const t = m.overview
  const times = transactionTimes(i18n)
  const live = status?.kind === 'ready' ? status.value : null
  const running = operations.kind === 'ready' && operations.value.count.complete ? operations.value.count.n : 0
  const firstOperation = operations.kind === 'ready' ? operations.value.rows[0] : undefined
  if (locker === undefined || live === null) {
    return (
      <LeadFrame
        tone="plain"
        chips={null}
        time={null}
        title={t.noLockers}
        sub={null}
        actions={
          <ButtonLink variant="secondary" to={pathOf('lockers')}>
            {t.viewLocker}
          </ButtonLink>
        }
      />
    )
  }
  const chip = connectionChip(live.connectionStatus, i18n)
  const window = windowView(live.currentWindow, i18n)
  const { closesAt, nextOpensAt, timeZone } = live.currentWindow
  const title =
    window.kind === 'open'
      ? t.leadQuietOpen({ time: closesAt === null ? '' : windowTime(closesAt, live.evaluatedAt, timeZone, i18n) })
      : window.kind === 'closed'
        ? nextOpensAt === null
          ? t.leadQuietClosedNoNext
          : t.leadQuietClosed({ time: windowTime(nextOpensAt, live.evaluatedAt, timeZone, i18n) })
        : m.lockers.noSchedule
  return (
    <LeadFrame
      tone="plain"
      chips={
        <>
          <StatusChip role={chip.role} icon={chip.icon}>
            {chip.label}
          </StatusChip>
          {running > 0 && (
            <StatusChip role="progress" icon="status-clock">
              {t.leadOperations({ count: running })}
            </StatusChip>
          )}
          {status?.kind === 'ready' && status.stale && (
            <StatusChip role="unknown" icon="status-clock">
              {m.pageTools.notRefreshed}
            </StatusChip>
          )}
        </>
      }
      time={live.lastSeenAt === null ? m.lockers.neverSignal : t.leadSignalAt({ time: dayTime(live.lastSeenAt, live.evaluatedAt, times) })}
      title={title}
      sub={
        <>
          <span className="ag-today__mono">{locker.code}</span>
          {more > 0 && ` · ${t.tileMoreLockers({ count: more })}`}
        </>
      }
      actions={
        <>
          {firstOperation !== undefined && (
            <ButtonLink variant="secondary" to={transactionHref({ view: 'operations', selectedId: firstOperation.id })}>
              {t.leadFollowOperation}
            </ButtonLink>
          )}
          <ButtonLink variant="secondary" to={pathOf('lockers')}>
            {t.leadSeeLocker}
          </ButtonLink>
        </>
      }
    />
  )
}

const LAB_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: LAB_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })

/**
 * The time alone on the lab day of the reference read; otherwise the date and time, never a bare weekday that could
 * be any week, and never a duration against the client clock (contrat Web §9.7 point 2).
 */
function dayTime(instant: string, reference: string | null, times: ReturnType<typeof transactionTimes>): string {
  return reference !== null && LAB_DAY.format(new Date(instant)) === LAB_DAY.format(new Date(reference)) ? times.clock(instant) : times.short(instant)
}

interface LeadFrameProps {
  readonly tone: 'high' | 'warn' | 'plain'
  readonly signal?: boolean
  readonly chips: ReactNode
  readonly time: string | null
  readonly mark?: IconName
  readonly kicker?: string
  readonly title: ReactNode
  readonly sub: ReactNode
  readonly actions: ReactNode
}

function LeadFrame({ tone, signal = false, chips, time, mark, kicker, title, sub, actions }: LeadFrameProps) {
  const titleId = useId()
  const toneClass = tone === 'high' ? ' ag-card--sev-high' : tone === 'warn' ? ' ag-card--warn' : ''
  return (
    <article className={`ag-card ag-card--lead ag-today__lead${toneClass}${signal ? ' ag-signal-new' : ''}`} aria-labelledby={titleId}>
      <div className="ag-today__leadtop">
        <span className="ag-today__chips">{chips}</span>
        {time !== null && <span className="ag-today__time ag-tnum">{time}</span>}
      </div>
      <div className="ag-today__leadbody">
        {mark !== undefined && (
          <span className="ag-today__mark" aria-hidden="true">
            <Icon name={mark} />
          </span>
        )}
        <div className="ag-today__leadtext">
          {kicker !== undefined && <p className="ag-today__kicker">{kicker}</p>}
          <p className={`ag-today__title${mark === undefined ? ' ag-today__title--quiet' : ''}`} id={titleId}>
            {title}
          </p>
          {sub !== null && <p className="ag-today__leadsub">{sub}</p>}
        </div>
      </div>
      {actions !== false && actions !== null && <div className="ag-today__actions">{actions}</div>}
    </article>
  )
}

function incompleteTitle(missing: readonly Missing[], { m }: I18n): string {
  const t = m.overview
  const subjects = new Set(missing.map((gap) => gap.subject))
  const gap = missing[0]
  if (subjects.size !== 1 || gap === undefined) return t.leadUnreadSeveral
  if (gap.kind === 'partial') return t.leadPartialLoans
  return gap.subject === 'anomalies' ? t.leadUnreadAnomalies : gap.subject === 'loans' ? t.leadUnreadLoans : t.leadUnreadLocker
}

/** The catalog's sentence for a failure; the server's own text is never shown. */
function failureSentence(failure: TransactionFailure, { m }: I18n): string {
  switch (failure.kind) {
    case 'unreachable':
      return m.equipment.unreachableTitle
    case 'forbidden':
      return m.overview.forbiddenTitle
    case 'ended':
    case 'notFound':
    case 'serviceError':
      return m.equipment.serviceErrorTitle
  }
}
