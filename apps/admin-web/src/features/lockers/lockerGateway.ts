import type { GatewayResult } from '../auth/authGateway'
import type { LockerOperationView } from '../transactions/contract'
import type { LockerStatus } from './contract'

/** 09 §16.3 body. The password is sent once and never kept beyond the dialog that typed it. */
export interface ManagerOpeningRequest {
  readonly reason: string
  readonly currentPassword: string
}

/**
 * Boundary between the Manager UI and the locker status route (09 §16.1). Same rules as the other
 * gateways: bearer token, `X-Request-Id`, timeout, `signal`, problem+json parsed into `problem`,
 * never log or echo the token. The one command is the Manager's remote opening (ADR-021, 09 §16.3, §25).
 */
export interface LockerGateway {
  /** `GET /api/v1/lockers/{lockerId}/status`; 404 `RESOURCE_NOT_FOUND` for an unknown locker. */
  getStatus(accessToken: string, lockerId: string, signal?: AbortSignal): Promise<GatewayResult<LockerStatus>>
  /** `POST /api/v1/admin/lockers/{lockerId}/compartments/{compartmentId}/manager-openings`, 202 with the created operation. */
  openCompartment(accessToken: string, lockerId: string, compartmentId: string, request: ManagerOpeningRequest, idempotencyKey: string): Promise<GatewayResult<LockerOperationView>>
}

/** Context default when no adapter is provided: every call honestly fails as unreachable. */
export const unconfiguredLockerGateway: LockerGateway = {
  getStatus: async () => ({ kind: 'network', reason: 'notConfigured' }),
  openCompartment: async () => ({ kind: 'network', reason: 'notConfigured' }),
}
