import type { AssetModelSummary, PlacementSummary, Unrecognized } from '../catalog/contract'

/**
 * Read-only administration of reservations, loans and locker operations (LOAN-01 #48), mirrored from
 * docs/cahier-conception/09-contrats-rest.md §8.3, §8.4, §8.5, §8.8 and §17. These routes never change a state: there is
 * no complete-loan, confirm-operation or force-return route, and the Manager offers none.
 */

export const RESERVATION_STATUSES = ['ACTIVE', 'FULFILLED', 'CANCELLED', 'EXPIRED'] as const
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number]

export const LOAN_STATUSES = ['ACTIVE', 'RETURN_PENDING', 'COMPLETED'] as const
export type LoanStatus = (typeof LOAN_STATUSES)[number]

/** §8.8 `AssetSummary`: no raw RFID value and no readiness. */
export interface AssetSummary {
  readonly id: string
  readonly assetCode: string
  readonly model: AssetModelSummary
  readonly placement: PlacementSummary | null
}

/**
 * G1 (#67 decision): admin reservation and loan reads add the requester or holder as `{id, displayName}`. A server
 * without it yields `null`, and the client then shows the id alone; it never looks a name up.
 */
export interface UserSummary {
  readonly id: string
  readonly displayName: string
}

/** §8.3 read through the admin route: `user` is the G1 summary of `userId`. */
export interface ReservationView {
  readonly id: string
  readonly asset: AssetSummary
  readonly userId: string
  readonly user: UserSummary | null
  readonly status: ReservationStatus | Unrecognized
  readonly reservedFrom: string
  readonly reservedUntil: string
  readonly createdAt: string
  readonly cancelledAt: string | null
  readonly fulfilledAt: string | null
  readonly expiredAt: string | null
  readonly currentOperationId: string | null
  /** Evaluated for the requester (§8.10); kept for completeness, the read-only console never offers them. */
  readonly availableActions: readonly string[]
}

/**
 * §8.4. `overdue` is computed by the server: an overdue loan stays borrowed, and the client neither derives it
 * from `dueAt` nor treats it as a reason to show the asset available.
 */
export interface LoanView {
  readonly id: string
  readonly asset: AssetSummary
  readonly holderUserId: string
  /** G1 summary of `holderUserId`. */
  readonly holder: UserSummary | null
  readonly status: LoanStatus | Unrecognized
  readonly checkedOutAt: string
  readonly dueAt: string
  readonly overdue: boolean
  readonly returnRequestedAt: string | null
  readonly returnedAt: string | null
  readonly checkoutOperationId: string
  /** Set only for a confirmed return (§8.4); a return in progress is followed through `currentOperationId`. */
  readonly returnOperationId: string | null
  readonly currentOperationId: string | null
  readonly availableActions: readonly string[]
}

/** §11.1 envelope; `page` is zero-based. */
export interface TransactionPage<T> {
  readonly items: readonly T[]
  readonly page: number
  readonly size: number
  readonly totalItems: number
  readonly totalPages: number
}

/** §8.5 `LockerOperationStatus` (document 05 §5). A command acknowledgement is not proof of unlocking or opening. */
export const LOCKER_OPERATION_STATUSES = [
  'REQUESTED',
  'AWAITING_LOCAL_PROOF',
  'AUTHORIZED',
  'COMMAND_SENT',
  'COMMAND_ACKNOWLEDGED',
  'DOOR_OPENED',
  'OBSERVATION_RECEIVED',
  'CONFIRMED',
  'FAILED',
  'EXPIRED',
  'ANOMALY',
] as const
export type LockerOperationStatus = (typeof LOCKER_OPERATION_STATUSES)[number]

/** Statuses after which an operation cannot move any more (document 05 §5). */
export const TERMINAL_OPERATION_STATUSES: readonly LockerOperationStatus[] = ['CONFIRMED', 'FAILED', 'EXPIRED', 'ANOMALY']

/** `MANAGER_OPEN`: a Manager's remote opening (ADR-021, 09 §16.3), read by the administration only. */
export const LOCKER_OPERATION_TYPES = ['CHECKOUT', 'RETURN', 'MANAGER_OPEN'] as const
export type LockerOperationType = (typeof LOCKER_OPERATION_TYPES)[number]

export const REQUIRED_ACTIONS = ['SCAN_HUB_QR', 'WAIT', 'NONE'] as const
export type RequiredAction = (typeof REQUIRED_ACTIONS)[number]

/**
 * §8.5. Every step is the instant the server sent, or null: the console never infers a missing step from a later
 * one. The administrative read (§17, R7) adds the summaries of the user and the asset; the locker and the compartment
 * stay ids. The local access
 * challenge is an id and instants, never its token or payload. `failureReason` is free server text, shown as a
 * technical detail and never as the primary label (G12).
 */
export interface LockerOperationView {
  readonly id: string
  readonly type: LockerOperationType | Unrecognized
  /** §17 (ADR-021): the Manager's typed reason for a `MANAGER_OPEN`, null for every other type. */
  readonly reason: string | null
  readonly status: LockerOperationStatus | Unrecognized
  readonly userId: string
  /** R7 (#48): required by the administrative operation, never null; it names `userId`. */
  readonly user: UserSummary
  /** Null only for a `MANAGER_OPEN` on a compartment with no placed asset (ADR-021, exception to R7). */
  readonly assetId: string | null
  /**
   * R7 (#48): names `assetId`, null exactly when it is. Its `placement` is where the asset is NOW (it may be null), not
   * the cell of this operation: that one is `lockerId` and `compartmentId`.
   */
  readonly asset: AssetSummary | null
  readonly lockerId: string
  readonly compartmentId: string
  readonly reservationId: string | null
  readonly loanId: string | null
  readonly createdAt: string
  readonly authorizedAt: string | null
  readonly localAccessChallengeId: string | null
  readonly localProofExpiresAt: string | null
  readonly localProofDisplayedAt: string | null
  readonly localProofValidatedAt: string | null
  readonly requiredAction: RequiredAction | Unrecognized
  readonly expiresAt: string | null
  readonly commandSentAt: string | null
  readonly acknowledgedAt: string | null
  readonly doorOpenedAt: string | null
  readonly observationReceivedAt: string | null
  readonly confirmedAt: string | null
  readonly terminalAt: string | null
  readonly failureReason: string | null
  readonly anomalyId: string | null
}

/** §17 common filters. `from` is inclusive and `to` exclusive; both are RFC 3339 instants. */
export interface TransactionFilters<S extends string> {
  readonly status?: S
  readonly assetId?: string
  readonly userId?: string
  readonly from?: string
  readonly to?: string
}

export interface TransactionListQuery<S extends string> extends TransactionFilters<S> {
  readonly page: number
  readonly size: number
}

export type ReservationListQuery = TransactionListQuery<ReservationStatus>
export type LoanListQuery = TransactionListQuery<LoanStatus>
/** `lockerId` is a §17 filter of the operations only. */
export type LockerOperationListQuery = TransactionListQuery<LockerOperationStatus> & { readonly lockerId?: string }
