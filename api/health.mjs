import { onlyMethod, sendJson } from '../server/vercel-http.mjs'

export default function handler(request, response) {
  if (!onlyMethod(request, response, 'GET')) return
  sendJson(response, 200, { ok: true })
}
