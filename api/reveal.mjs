import { revealPostgresResult } from '../server/postgres-service.mjs'
import { handleApiError, onlyMethod, parseCookie, sendJson } from '../server/vercel-http.mjs'

export default async function handler(request, response) {
  if (!onlyMethod(request, response, 'POST')) return
  try {
    const result = await revealPostgresResult(parseCookie(request))
    if (!result) return sendJson(response, 401, { error: 'Oturum bulunamadı.' })
    sendJson(response, 200, { result })
  } catch (error) {
    handleApiError(response, error)
  }
}
