import { onlyMethod, sendJson } from '../server/vercel-http.mjs'
import { checkPostgresReady } from '../server/postgres-service.mjs'

export default async function handler(request, response) {
  if (!onlyMethod(request, response, 'GET')) return
  try {
    const ready = await checkPostgresReady()
    sendJson(response, ready ? 200 : 503, { ok: ready })
  } catch {
    sendJson(response, 503, { ok: false })
  }
}
