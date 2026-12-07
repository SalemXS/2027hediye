import {
  clearPostgresFailedLogins,
  createPostgresSession,
  getPostgresRateLimit,
  getPostgresSessionPayload,
  recordPostgresFailedLogin,
  sessionLifetimeMs,
  verifyPostgresCode,
} from '../server/postgres-service.mjs'
import { clientKey, handleApiError, onlyMethod, readBody, sendJson, sessionCookie } from '../server/vercel-http.mjs'

export default async function handler(request, response) {
  if (!onlyMethod(request, response, 'POST')) return
  try {
    const key = clientKey(request)
    const limit = await getPostgresRateLimit(key)
    if (limit.blocked) {
      return sendJson(response, 429, { error: 'Çok fazla deneme. Lütfen daha sonra tekrar dene.' }, {
        'Retry-After': String(limit.retryAfterSeconds),
      })
    }
    const body = readBody(request)
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    const participant = code ? await verifyPostgresCode(code) : null
    if (!participant) {
      await recordPostgresFailedLogin(key)
      return sendJson(response, 401, { error: 'Kod geçersiz. Tekrar dene.' })
    }
    await clearPostgresFailedLogins(key)
    const token = await createPostgresSession(participant.id)
    const payload = await getPostgresSessionPayload(token)
    sendJson(response, 200, payload, {
      'Set-Cookie': sessionCookie(token, Math.floor(sessionLifetimeMs / 1000)),
    })
  } catch (error) {
    handleApiError(response, error)
  }
}
