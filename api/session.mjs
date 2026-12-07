import { getPostgresSessionPayload } from '../server/postgres-service.mjs'
import { handleApiError, onlyMethod, parseCookie, sendJson } from '../server/vercel-http.mjs'

export default async function handler(request, response) {
  if (!onlyMethod(request, response, 'GET')) return
  try {
    const payload = await getPostgresSessionPayload(parseCookie(request))
    if (!payload) return sendJson(response, 401, { error: 'Oturum bulunamadı.' })
    sendJson(response, 200, payload)
  } catch (error) {
    handleApiError(response, error)
  }
}
