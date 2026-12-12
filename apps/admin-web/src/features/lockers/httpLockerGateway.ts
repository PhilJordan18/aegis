import { createHttpClient, type HttpClientOptions } from '../../api/http'
import { parseLockerOperationView } from '../transactions/contractParsers'
import { parseLockerStatus } from './contractParsers'
import type { LockerGateway } from './lockerGateway'

/** Production adapter: `GET /lockers/{lockerId}/status` (09 §16.1) and the Manager's remote opening (09 §16.3). */
export function createHttpLockerGateway(options?: HttpClientOptions): LockerGateway {
  const http = createHttpClient(options)
  return {
    getStatus(accessToken, lockerId, signal) {
      return http.send({ method: 'GET', path: `/lockers/${encodeURIComponent(lockerId)}/status`, accessToken, signal, parse: parseLockerStatus })
    },
    openCompartment(accessToken, lockerId, compartmentId, request, idempotencyKey) {
      const path = `/admin/lockers/${encodeURIComponent(lockerId)}/compartments/${encodeURIComponent(compartmentId)}/manager-openings`
      return http.send({ method: 'POST', path, body: request, accessToken, idempotencyKey, parse: parseLockerOperationView })
    },
  }
}
