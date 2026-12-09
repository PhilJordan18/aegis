import type { AnomalyView } from '../anomalies/contract'
import type { AdminLockerPage, AdminLockerView } from '../custody/contract'
import type { LockerStatus } from '../lockers/contract'
import type { LoanView, TransactionPage } from '../transactions/contract'
import type { TransactionFailure } from '../transactions/transactionFailure'
import { isComplete, type AnomalySummary, type BlockRead, type LoanSummary } from './overviewModel'

/**
 * The top of Today (#266, boards V3, V3 Calme, V3 Dégradé): one figure, the points that ask for an intervention, and
 * one lead card, the most urgent of them. Both are taken from the reads the blocks already show; nothing is read for
 * them and nothing is derived beyond adding the server's counts. The figure never states a total it did not read:
 * a failed read makes it « N+ », or « — » when nothing was counted, and a partial read makes it « N+ ».
 */

/** A read the figure depends on and could not count in full. */
export type Missing =
  | { readonly subject: 'anomalies' | 'loans' | 'locker'; readonly kind: 'failed'; readonly failure: TransactionFailure }
  | { readonly subject: 'loans'; readonly kind: 'partial' }

export interface HeroParts {
  readonly anomalies: number
  readonly late: number
  readonly offline: number
}

export type Hero =
  | { readonly kind: 'pending' }
  | { readonly kind: 'complete'; readonly n: number; readonly parts: HeroParts }
  /** `n` is what the successful reads counted; the population may be larger. */
  | { readonly kind: 'atLeast'; readonly n: number; readonly missing: readonly Missing[] }
  /** Nothing was counted and a read failed: no figure at all, never a zero. */
  | { readonly kind: 'unavailable'; readonly missing: readonly Missing[] }

export interface TodayInputs {
  readonly anomalies: BlockRead<AnomalySummary>
  readonly loans: BlockRead<LoanSummary>
  readonly lockers: BlockRead<AdminLockerPage>
  /** The status read of each locker of the list, by locker id. */
  readonly statuses: ReadonlyMap<string, BlockRead<LockerStatus>>
}

export function heroOf({ anomalies, loans, lockers, statuses }: TodayInputs): Hero {
  if (anomalies.kind === 'pending' || loans.kind === 'pending' || lockers.kind === 'pending') return { kind: 'pending' }
  const lockerReads = lockers.kind === 'ready' ? lockers.value.items.map((locker) => statuses.get(locker.id) ?? ({ kind: 'pending' } as const)) : []
  if (lockerReads.some((read) => read.kind === 'pending')) return { kind: 'pending' }

  const missing: Missing[] = []
  if (anomalies.kind === 'failed') missing.push({ subject: 'anomalies', kind: 'failed', failure: anomalies.failure })
  if (loans.kind === 'failed') missing.push({ subject: 'loans', kind: 'failed', failure: loans.failure })
  else if (!loans.value.count.complete) missing.push({ subject: 'loans', kind: 'partial' })
  if (lockers.kind === 'failed') missing.push({ subject: 'locker', kind: 'failed', failure: lockers.failure })
  const statusFailure = lockerReads.find((read) => read.kind === 'failed')
  if (statusFailure?.kind === 'failed') missing.push({ subject: 'locker', kind: 'failed', failure: statusFailure.failure })

  const parts: HeroParts = {
    anomalies: anomalies.kind === 'ready' ? anomalies.value.total : 0,
    late: loans.kind === 'ready' ? loans.value.count.n : 0,
    offline: lockerReads.filter((read) => read.kind === 'ready' && read.value.connectionStatus === 'OFFLINE').length,
  }
  const n = parts.anomalies + parts.late + parts.offline
  if (missing.length === 0) return { kind: 'complete', n, parts }
  const failed = missing.some((gap) => gap.kind === 'failed')
  return n > 0 || !failed ? { kind: 'atLeast', n, missing } : { kind: 'unavailable', missing }
}

/** The lead card: what to do first, or why that cannot be said, or, when nothing waits, the locker. */
export type Lead =
  | { readonly kind: 'pending' }
  | { readonly kind: 'incomplete'; readonly missing: readonly Missing[] }
  /** The most urgent open anomaly: highest severity, then most recent, over the whole population. */
  | { readonly kind: 'anomaly'; readonly anomaly: AnomalyView; readonly stale: boolean }
  /** More open anomalies than one page: their order of urgency is not known, so none is named first. */
  | { readonly kind: 'anomalies'; readonly total: number; readonly stale: boolean }
  /** The longest overdue loan, by the server's `overdue` flag. */
  | { readonly kind: 'loan'; readonly loan: LoanView; readonly stale: boolean }
  | { readonly kind: 'offline'; readonly locker: AdminLockerView; readonly status: LockerStatus; readonly stale: boolean }
  | { readonly kind: 'quiet' }

export function leadOf(hero: Hero, inputs: TodayInputs & { readonly anomalyPage: TransactionPage<AnomalyView> | undefined }): Lead {
  if (hero.kind === 'pending') return { kind: 'pending' }
  if (hero.kind !== 'complete') return { kind: 'incomplete', missing: hero.missing }
  const { anomalies, loans, lockers, statuses, anomalyPage } = inputs
  if (anomalies.kind === 'ready' && anomalies.value.total > 0) {
    const first = anomalies.value.rows[0]
    if (first !== undefined && anomalyPage !== undefined && isComplete(anomalyPage)) return { kind: 'anomaly', anomaly: first, stale: anomalies.stale }
    return { kind: 'anomalies', total: anomalies.value.total, stale: anomalies.stale }
  }
  const loan = loans.kind === 'ready' ? loans.value.overdue[0] : undefined
  if (loan !== undefined && loans.kind === 'ready') return { kind: 'loan', loan, stale: loans.stale }
  if (lockers.kind === 'ready') {
    for (const locker of lockers.value.items) {
      const read = statuses.get(locker.id)
      if (read?.kind === 'ready' && read.value.connectionStatus === 'OFFLINE') return { kind: 'offline', locker, status: read.value, stale: read.stale }
    }
  }
  return { kind: 'quiet' }
}
