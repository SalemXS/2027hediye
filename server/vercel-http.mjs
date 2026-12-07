export const cookieName = 'gift_session'

export function setCommonHeaders(response) {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('X-Frame-Options', 'DENY')
}

export function sendJson(response, status, body, extraHeaders = {}) {
  setCommonHeaders(response)
  for (const [key, value] of Object.entries(extraHeaders)) response.setHeader(key, value)
  response.status(status).json(body)
}

export function onlyMethod(request, response, method) {
  if (request.method === method) return true
  sendJson(response, 405, { error: 'Yönteme izin verilmiyor.' }, { Allow: method })
  return false
}

export function readBody(request) {
  if (!request.body) return {}
  if (typeof request.body === 'object') return request.body
  try { return JSON.parse(request.body) } catch { return {} }
}

export function parseCookie(request, name = cookieName) {
  for (const part of (request.headers.cookie || '').split(';')) {
    const separator = part.indexOf('=')
    if (separator === -1) continue
    if (part.slice(0, separator).trim() === name) return decodeURIComponent(part.slice(separator + 1).trim())
  }
  return ''
}

export function sessionCookie(token, maxAge) {
  return `${cookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${maxAge}`
}

export function clientKey(request) {
  const forwarded = request.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim()
  return request.socket?.remoteAddress || 'unknown'
}

export function handleApiError(response, error) {
  console.error(error)
  if (!response.headersSent) sendJson(response, 500, { error: 'Sunucu hatası.' })
}
