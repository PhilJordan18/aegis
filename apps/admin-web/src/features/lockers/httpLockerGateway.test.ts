import { describe, expect, it, vi } from 'vitest'
import { problemBody } from '../auth/testFixtures'
import { createHttpLockerGateway } from './httpLockerGateway'
import { lockerOperationView } from '../transactions/testFixtures'
import { A1, DEMO_LOCKER_ID, lockerStatus } from './testFixtures'

const TOKEN = 'opaque.jwt.value'
const REQUEST_ID = '11111111-2222-4333-8444-555555555555'
const SERVER_REQUEST_ID = '5f4bc22e-66a4-48ef-8bf3-6e7184d71c30'

function json(status: number, body: unknown, type = 'application/json'): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': type, 'X-Request-Id': SERVER_REQUEST_ID } })
}

function gatewayWith(answer: () => Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>(async () => answer())
  return { gateway: createHttpLockerGateway({ fetch: fetchMock, createRequestId: () => REQUEST_ID }), fetchMock }
}

describe('httpLockerGateway', () => {
  it('reads the status with a GET, the bearer token and no body, and nothing else', async () => {
    const { gateway, fetchMock } = gatewayWith(async () => json(200, lockerStatus()))
    const result = await gateway.getStatus(TOKEN, DEMO_LOCKER_ID)

    expect(result).toEqual({ kind: 'ok', value: lockerStatus(), requestId: SERVER_REQUEST_ID })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe(`/api/v1/lockers/${DEMO_LOCKER_ID}/status`)
    expect(init?.method).toBe('GET')
    expect(init?.body).toBeUndefined()
    expect(init?.credentials).toBe('omit')
    expect(init?.headers).toEqual({ Accept: 'application/json, application/problem+json', 'X-Request-Id': REQUEST_ID, Authorization: `Bearer ${TOKEN}` })
  })

  it('exposes one write only, the Manager remote opening (ADR-021, 09 §25)', () => {
    expect(Object.keys(createHttpLockerGateway())).toEqual(['getStatus', 'openCompartment'])
  })

  it('posts a remote opening with the bearer token, the Idempotency-Key and the exact body, and reads the operation', async () => {
    const operation = lockerOperationView({ type: 'MANAGER_OPEN', reason: 'Contrôle visuel de la cellule', status: 'AUTHORIZED', reservationId: null, loanId: null, assetId: null, asset: null })
    const { gateway, fetchMock } = gatewayWith(async () => json(202, operation))
    const result = await gateway.openCompartment(TOKEN, DEMO_LOCKER_ID, A1.id, { reason: 'Contrôle visuel de la cellule', currentPassword: 'secret' }, 'key-1')

    expect(result).toMatchObject({ kind: 'ok', value: { type: 'MANAGER_OPEN', asset: null, reason: 'Contrôle visuel de la cellule' } })
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe(`/api/v1/admin/lockers/${DEMO_LOCKER_ID}/compartments/${A1.id}/manager-openings`)
    expect(init?.method).toBe('POST')
    expect(init?.headers).toMatchObject({ 'Idempotency-Key': 'key-1', Authorization: `Bearer ${TOKEN}` })
    expect(JSON.parse(String(init?.body))).toEqual({ reason: 'Contrôle visuel de la cellule', currentPassword: 'secret' })
  })

  it('does not let an id break out of the path', async () => {
    const { gateway, fetchMock } = gatewayWith(async () => json(404, problemBody(404, 'RESOURCE_NOT_FOUND'), 'application/problem+json'))
    await gateway.getStatus(TOKEN, '../auth/me')
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/lockers/..%2Fauth%2Fme/status')
  })

  it('reports a 2xx body that is not the contract as an invalid response', async () => {
    const { gateway } = gatewayWith(async () => json(200, { lockerId: DEMO_LOCKER_ID }))
    expect(await gateway.getStatus(TOKEN, DEMO_LOCKER_ID)).toEqual({ kind: 'invalidResponse', status: 200, requestId: SERVER_REQUEST_ID })
  })

  it('keeps the problem body of a 404 for the caller', async () => {
    const { gateway } = gatewayWith(async () => json(404, problemBody(404, 'RESOURCE_NOT_FOUND'), 'application/problem+json'))
    expect(await gateway.getStatus(TOKEN, DEMO_LOCKER_ID)).toMatchObject({ kind: 'httpProblem', status: 404, problem: { code: 'RESOURCE_NOT_FOUND' } })
  })

  it('keeps a 401 as an http problem, for the session store to end the session', async () => {
    const { gateway } = gatewayWith(async () => json(401, problemBody(401, 'AUTH_TOKEN_EXPIRED'), 'application/problem+json'))
    expect(await gateway.getStatus(TOKEN, DEMO_LOCKER_ID)).toMatchObject({ kind: 'httpProblem', status: 401, problem: { code: 'AUTH_TOKEN_EXPIRED' } })
  })

  it('maps a network failure to unreachable', async () => {
    const { gateway } = gatewayWith(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await gateway.getStatus(TOKEN, DEMO_LOCKER_ID)).toEqual({ kind: 'network', reason: 'offline' })
  })
})
