import { deletePostgresSession } from '../server/postgres-service.mjs'
import { handleApiError, onlyMethod, parseCookie, sendJson, sessionCookie } from '../server/vercel-http.mjs'

export default async function handler(request, response) {
  if (!onlyMethod(request, response, 'POST')) return
  try {
    await deletePostgresSession(parseCookie(request))
    sendJson(response, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) })
  } catch (error) {
    handleApiError(response, error)
  }
}
