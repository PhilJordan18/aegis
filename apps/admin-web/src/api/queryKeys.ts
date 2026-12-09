/**
 * Every TanStack Query key of the Manager. Invalidation rules:
 * - the whole cache is cleared whenever the access token changes (sign-in,
 *   sign-out, expiry, 401), so no data outlives the session that read it;
 * - feature slices add their keys here and invalidate by prefix.
 */
export const queryKeys = {
  system: {
    /** GET /system/health (09 §10.1), the « État du service » line of the account panel. Public, not session data. */
    health: () => ['system', 'health'] as const,
  },
  anomalies: {
    all: ['anomalies'] as const,
    list: (query: { readonly status?: string; readonly type?: string; readonly severity?: string; readonly page: number; readonly size: number }) =>
      ['anomalies', 'list', query] as const,
    detail: (anomalyId: string) => ['anomalies', 'detail', anomalyId] as const,
  },
  auth: {
    all: ['auth'] as const,
    currentProfile: () => ['auth', 'currentProfile'] as const,
  },
  catalog: {
    all: ['catalog'] as const,
    /** Prefix of every unit read, lists and dossiers: availability and placement are derived from custody facts. */
    assets: ['catalog', 'assets'] as const,
    assetList: (query: { readonly page: number; readonly size: number; readonly sort: string }) => ['catalog', 'assets', 'list', query] as const,
    asset: (assetId: string) => ['catalog', 'assets', 'detail', assetId] as const,
    modelList: (query: { readonly page: number; readonly size: number }) => ['catalog', 'models', 'list', query] as const,
    /** The label index (contract §1.1): outside `assets`, so a custody change does not read 500 units again. */
    labelIndexAll: ['catalog', 'labelIndex'] as const,
    labelIndex: (page: number) => ['catalog', 'labelIndex', page] as const,
  },
  custody: {
    all: ['custody'] as const,
    identifiers: (assetId: string) => ['custody', 'identifiers', assetId] as const,
    lockers: (query: { readonly page: number; readonly size: number }) => ['custody', 'lockers', query] as const,
  },
  transactions: {
    all: ['transactions'] as const,
    reservationList: (query: object) => ['transactions', 'reservations', 'list', query] as const,
    reservation: (id: string) => ['transactions', 'reservations', 'detail', id] as const,
    loanList: (query: object) => ['transactions', 'loans', 'list', query] as const,
    loan: (id: string) => ['transactions', 'loans', 'detail', id] as const,
    operationList: (query: object) => ['transactions', 'operations', 'list', query] as const,
    /** Prefix of every operation list, whatever its filters and page. */
    operationLists: ['transactions', 'operations', 'list'] as const,
    operation: (id: string) => ['transactions', 'operations', 'detail', id] as const,
  },
  /** The Vue d'ensemble reads: one key per block, so a failing route never invalidates another block. */
  overview: {
    all: ['overview'] as const,
    reservations: (query: object) => ['overview', 'reservations', query] as const,
    loans: (query: object) => ['overview', 'loans', query] as const,
    operations: (query: object) => ['overview', 'operations', query] as const,
  },
  audit: {
    all: ['audit'] as const,
    timeline: (filters: object) => ['audit', 'timeline', filters] as const,
  },
  lockers: {
    all: ['lockers'] as const,
    status: (lockerId: string) => ['lockers', 'status', lockerId] as const,
    schedule: (lockerId: string) => ['lockers', 'schedule', lockerId] as const,
  },
} as const
