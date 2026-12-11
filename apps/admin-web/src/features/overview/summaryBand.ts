import type { UseQueryResult } from '@tanstack/react-query'
import { FORMAT_LOCALE } from '../../i18n/locale'
import type { I18n } from '../../i18n/useI18n'
import type { StatusRole } from '../../ui/StatusChip'
import type { AdminLockerPage } from '../custody/contract'
import type { LockerStatus } from '../lockers/contract'
import { connectionChip } from '../lockers/lockerPresentation'
import type { ReservationView, TransactionPage } from '../transactions/contract'
import { NO_FILTERS, transactionHref } from '../transactions/transactionHref'
import { operationChip, operationTypeLabel, transactionTimes } from '../transactions/transactionPresentation'
import { anomaliesHref, NO_FILTERS as NO_ANOMALY_FILTERS } from '../anomalies/anomalyLocation'
import { pathOf } from '../../app/routes'
import { LAB_TIME_ZONE } from '../catalog/assetPresentation'
import { isComplete, readOf, type AnomalySummary, type BlockRead, type LoanSummary, type OperationSummary } from './overviewModel'
import type { AnomalyView } from '../anomalies/contract'

/**
 * The summary band of Today (contrat-web-manager §2.1, board V3 « Résumé »): one tile per question, each a link to the
 * page that answers it. A tile never shows a zero it did not read: a failed read is a word (« Indisponible »), a
 * partial one « N+ ». A zero that was read in full is « 0 », drawn quieter, with « Aucune » under it.
 */
export type TileIcon = 'alert' | 'status-clock' | 'locker' | 'arrow' | 'calendar'

export type Tile =
  | { readonly key: string; readonly overline: string; readonly icon: TileIcon; readonly href: string; readonly state: 'pending' }
  | { readonly key: string; readonly overline: string; readonly icon: TileIcon; readonly href: string; readonly state: 'failed'; readonly unavailable: string }
  | {
      readonly key: string
      readonly overline: string
      readonly icon: TileIcon
      readonly href: string
      readonly state: 'ready'
      readonly value: string
      /** The value is a word (« Hors ligne »), drawn smaller than a number. */
      readonly word: boolean
      /** A complete read of nothing: « 0 », drawn quieter. */
      readonly zero: boolean
      /** `neutral` at zero: nothing to do, nothing coloured. */
      readonly role: StatusRole
      /** A code said first in the detail line, never broken inside (« AEGIS-DEMO-01 », §8.1). */
      readonly code?: string
      readonly detail: string | null
      /** « Lecture incomplète »: the value is a count among the rows read. */
      readonly partial: boolean
      readonly readAt: number
      readonly stale: boolean
    }

type ReadyTile = Extract<Tile, { state: 'ready' }>

export interface BandInputs {
  readonly anomalies: BlockRead<AnomalySummary>
  /** The open-anomaly page itself: its rows give the severities when it holds the whole population. */
  readonly anomalyPage: TransactionPage<AnomalyView> | undefined
  readonly loans: BlockRead<LoanSummary>
  readonly lockers: BlockRead<AdminLockerPage>
  readonly statuses: ReadonlyMap<string, UseQueryResult<LockerStatus, Error>>
  readonly operations: BlockRead<OperationSummary>
  readonly reservations: BlockRead<TransactionPage<ReservationView>>
}

type Base = { readonly key: string; readonly overline: string; readonly icon: TileIcon; readonly href: string }
type Shown = Pick<ReadyTile, 'value' | 'role' | 'detail' | 'partial'> & Partial<Pick<ReadyTile, 'word' | 'zero' | 'code'>>

function fromRead<T>(base: Base, read: BlockRead<T>, unavailable: string, ready: (value: T) => Shown): Tile {
  if (read.kind === 'pending') return { ...base, state: 'pending' }
  if (read.kind === 'failed') return { ...base, state: 'failed', unavailable }
  return { word: false, zero: false, ...base, state: 'ready', ...ready(read.value), readAt: read.readAt, stale: read.stale }
}

export function bandTiles(inputs: BandInputs, i18n: I18n): readonly Tile[] {
  const { m } = i18n
  const t = m.overview
  const times = transactionTimes(i18n)
  const number = new Intl.NumberFormat(FORMAT_LOCALE[i18n.locale])
  /** A count read in full or among the rows read: « 0 » quiet with its « Aucune », « N », or « N+ ». */
  const counted = (n: number, complete: boolean, none: string): Pick<Shown, 'value' | 'zero' | 'detail' | 'partial'> =>
    !complete ? { value: t.tileAtLeast({ count: n }), detail: null, partial: true } : { value: number.format(n), zero: n === 0, detail: n === 0 ? none : null, partial: false }

  const anomalies = fromRead({ key: 'anomalies', overline: t.anomalies, icon: 'alert', href: anomaliesHref({ filters: { ...NO_ANOMALY_FILTERS, status: 'OPEN' }, page: 0, anomalyId: null }) }, inputs.anomalies, t.tileUnavailable, ({ total }) => {
    const page = inputs.anomalyPage
    // Severities are counted only over the whole population: a part would call its own mix « the » mix.
    const severities =
      total > 0 && page !== undefined && isComplete(page)
        ? t.tileSeverity({
            high: page.items.filter((item) => item.severity === 'HIGH').length,
            medium: page.items.filter((item) => item.severity === 'MEDIUM').length,
            low: page.items.filter((item) => item.severity === 'LOW').length,
          }) || null
        : null
    const shown = counted(total, true, t.tileNone)
    return { ...shown, detail: shown.detail ?? severities, role: total > 0 ? 'anomaly' : 'neutral' }
  })

  const loans = fromRead({ key: 'loans', overline: t.loans, icon: 'status-clock', href: transactionHref({ view: 'loans', filters: { ...NO_FILTERS, status: 'ACTIVE' } }) }, inputs.loans, t.tileUnavailable, ({ overdue, count: { n, complete } }) => {
    const oldest = overdue[0]
    const shown = counted(n, complete, t.tileNoneLoans)
    return { ...shown, detail: shown.detail ?? (oldest === undefined ? null : t.tileLateSince({ day: times.day(oldest.dueAt) })), role: n > 0 ? 'unknown' : 'neutral' }
  })

  const operations = fromRead({ key: 'operations', overline: t.operations, icon: 'arrow', href: transactionHref({ view: 'operations' }) }, inputs.operations, t.tileUnavailable, ({ count: { n, complete }, rows }) => {
    const first = rows[0]
    const shown = counted(n, complete, t.tileNone)
    const detail = shown.detail ?? (first === undefined ? null : `${operationTypeLabel(first.type, i18n)} · ${operationChip(first.status, i18n).label}`)
    return { ...shown, detail, role: n > 0 ? 'progress' : 'neutral' }
  })

  const reservations = fromRead(
    { key: 'reservations', overline: t.reservations, icon: 'calendar', href: transactionHref({ view: 'reservations', filters: { ...NO_FILTERS, status: 'ACTIVE' } }) },
    inputs.reservations,
    t.tileUnavailable,
    ({ totalItems }) => ({ ...counted(totalItems, true, t.tileNone), role: totalItems > 0 ? 'info' : 'neutral' }),
  )

  return [anomalies, loans, lockerTile(inputs, i18n), operations, reservations]
}

/** P0 has one locker: its connection, its code, and « +N » toward Casiers when the list holds more. */
function lockerTile({ lockers, statuses }: BandInputs, i18n: I18n): Tile {
  const t = i18n.m.overview
  const base = { key: 'locker', overline: t.locker, icon: 'locker', href: pathOf('lockers') } as const
  if (lockers.kind !== 'ready') return fromRead(base, lockers, t.tileLockerUnavailable, () => ({ value: '', role: 'neutral', detail: null, partial: false }))
  const first = lockers.value.items[0]
  if (first === undefined) return { ...base, state: 'ready', value: t.tileNoLocker, word: true, zero: true, role: 'neutral', detail: null, partial: false, readAt: lockers.readAt, stale: lockers.stale }
  const query = statuses.get(first.id)
  const read: BlockRead<LockerStatus> = query === undefined ? { kind: 'pending' } : readOf(query)
  const more = lockers.value.items.length - 1
  return fromRead(base, read, t.tileLockerUnavailable, (live) => {
    const chip = connectionChip(live.connectionStatus, i18n)
    return { value: chip.label, word: true, role: chip.role, code: first.code, detail: more > 0 ? t.tileMoreLockers({ count: more }) : null, partial: false }
  })
}

/**
 * §2.2 and §2.6 criterion 3: the line under the band. `clear` only when there are no open anomalies and no overdue
 * loans, and every tile was read in full and is fresh: one failed, partial or stale read and the absence is not
 * confirmed. An offline locker shows no line (its tile says it).
 */
export type AllClear = { readonly kind: 'none' } | { readonly kind: 'clear'; readonly readAt: number } | { readonly kind: 'notConfirmed' }

export function allClearOf(anomalies: BlockRead<AnomalySummary>, loans: BlockRead<LoanSummary>, tiles: readonly Tile[], lockerOffline: boolean): AllClear {
  if (anomalies.kind === 'pending' || loans.kind === 'pending') return { kind: 'none' }
  // Something to do is shown by the band itself.
  if ((anomalies.kind === 'ready' && anomalies.value.total > 0) || (loans.kind === 'ready' && loans.value.count.n > 0)) return { kind: 'none' }
  if (tiles.some((tile) => tile.state === 'pending')) return { kind: 'none' }
  if (lockerOffline) return { kind: 'none' }
  const complete = tiles.every((tile) => tile.state === 'ready' && !tile.stale && !tile.partial)
  if (!complete || anomalies.kind !== 'ready' || loans.kind !== 'ready') return { kind: 'notConfirmed' }
  return { kind: 'clear', readAt: Math.min(...tiles.map((tile) => (tile.state === 'ready' ? tile.readAt : Infinity))) }
}

/**
 * §8.1: the tile names a time, never the full date: « 17 h 00 » on the lab day of the evaluation, « lun. 17 h 00 » on
 * another day. Read in the locker's own zone, as the window is.
 */
export function windowTime(instant: string, evaluatedAt: string, zone: string | null, { locale }: Pick<I18n, 'locale'>): string {
  const timeZone = zone ?? LAB_TIME_ZONE
  const at = new Date(instant)
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const time = new Intl.DateTimeFormat(FORMAT_LOCALE[locale], { timeZone, hour: 'numeric', minute: '2-digit' }).format(at)
  const text = day.format(at) === day.format(new Date(evaluatedAt)) ? time : `${new Intl.DateTimeFormat(FORMAT_LOCALE[locale], { timeZone, weekday: 'short' }).format(at)} ${time}`
  return text.replace(/ /g, '\u00A0')
}
