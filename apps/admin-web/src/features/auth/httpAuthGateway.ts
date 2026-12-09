import { createHttpClient, type HttpClientOptions } from '../../api/http'
import type { AuthGateway, PasswordChangeRequest, ServiceHealth } from './authGateway'
import type { BrowserLoginRequest } from './contract'
import { parseLoginResponse, parseUserProfile } from './contractParsers'

/**
 * Production adapter: POST /auth/login (09 §10.2), GET /auth/me (09 §10.3) and the browser session
 * routes of ADR-016 (09 §10.4, §10.5). Only those three session calls send the cookie
 * (`same-origin`); GET /auth/me and every other route stay on the bearer token alone.
 */
export function createHttpAuthGateway(options?: HttpClientOptions): AuthGateway {
  const http = createHttpClient(options)
  return {
    signIn({ email, password }, signal) {
      // Exactly the three documented fields: the server rejects unknown ones (09 §3).
      const body: BrowserLoginRequest = { email, password, browserSession: true }
      return http.send({ method: 'POST', path: '/auth/login', body, credentials: 'same-origin', signal, parse: parseLoginResponse })
    },
    currentProfile(accessToken, signal) {
      return http.send({ method: 'GET', path: '/auth/me', accessToken, signal, parse: parseUserProfile })
    },
    refreshSession(signal) {
      return http.send({ method: 'POST', path: '/auth/session/refresh', credentials: 'same-origin', signal, parse: parseLoginResponse })
    },
    revokeSession(signal) {
      return http.send({ method: 'POST', path: '/auth/session/revoke', credentials: 'same-origin', signal, parse: () => true as const })
    },
    changePassword(accessToken, { currentPassword, newPassword }, signal) {
      // Exactly the two documented fields (09 §10.7): no target, no confirmation, no idempotency key.
      const body: PasswordChangeRequest = { currentPassword, newPassword }
      return http.send({ method: 'POST', path: '/auth/password', body, accessToken, signal, parse: () => true as const })
    },
    serviceHealth(signal) {
      return http.send({ method: 'GET', path: '/system/health', signal, parse: parseServiceHealth })
    },
  }
}

/** 09 §10.1: only `status` matters to the Manager; anything but « UP » reads as out of service. */
function parseServiceHealth(body: unknown): ServiceHealth | null {
  if (typeof body !== 'object' || body === null) return null
  const status = (body as { status?: unknown }).status
  return typeof status === 'string' ? { up: status === 'UP' } : null
}
