import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  clearFailedLogins,
  createSession,
  deleteSession,
  getRateLimit,
  getSession,
  openDatabase,
  publicWheel,
  recordFailedLogin,
  revealForSession,
  verifyPersonalCode,
} from './database.mjs'

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const databasePath = process.env.DATABASE_PATH || join(projectRoot, '.data', 'gift-draw.sqlite')
const distDirectory = join(projectRoot, 'dist')
const port = Number(process.env.PORT || 3001)
const host = process.env.HOST || '0.0.0.0'
const sessionLifetimeMs = 12 * 60 * 60 * 1000
const cookieName = 'gift_session'
const database = openDatabase(databasePath)
const participantCount = database.prepare('SELECT COUNT(*) AS count FROM participants').get().count

if (!participantCount) {
  database.close()
  throw new Error('Veritabanı kurulmamış. Önce npm run init-db -- --file <özel-dosya> komutunu çalıştırın.')
}

const loginLimit = {
  windowMs: 15 * 60 * 1000,
  maxAttempts: 5,
  blockMs: 15 * 60 * 1000,
}

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

function commonHeaders() {
  return {
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  }
}

function json(response, status, body, extraHeaders = {}) {
  response.writeHead(status, {
    ...commonHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  })
  response.end(JSON.stringify(body))
}

function parseCookies(request) {
  const cookies = {}
  for (const part of (request.headers.cookie || '').split(';')) {
    const separator = part.indexOf('=')
    if (separator === -1) continue
    cookies[part.slice(0, separator).trim()] = decodeURIComponent(part.slice(separator + 1).trim())
  }
  return cookies
}

function sessionCookie(token, maxAge = Math.floor(sessionLifetimeMs / 1000)) {
  const secure = process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production'
  return `${cookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
}

function clientKey(request) {
  if (process.env.TRUST_PROXY === '1') {
    const forwarded = request.headers['x-forwarded-for']
    if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim()
  }
  return request.socket.remoteAddress || 'unknown'
}

async function readJson(request) {
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (Buffer.byteLength(body) > 4096) throw new Error('PAYLOAD_TOO_LARGE')
  }
  if (!body) return {}
  try {
    return JSON.parse(body)
  } catch {
    throw new Error('INVALID_JSON')
  }
}

function resultFromSession(session) {
  if (!session.revealed_at) return null
  return { name: session.recipient_name, image: session.recipient_image }
}

function sessionPayload(session) {
  return {
    participant: { name: session.participant_name },
    revealed: Boolean(session.revealed_at),
    result: resultFromSession(session),
    wheel: publicWheel(database),
  }
}

async function handleApi(request, response, url) {
  if (request.method === 'GET' && url.pathname === '/api/health') {
    return json(response, 200, { ok: true })
  }

  if (request.method === 'POST' && url.pathname === '/api/login') {
    const key = clientKey(request)
    const limit = getRateLimit(database, key)
    if (limit.blocked) {
      return json(response, 429, { error: 'Çok fazla deneme. Lütfen daha sonra tekrar dene.' }, {
        'Retry-After': String(limit.retryAfterSeconds),
      })
    }

    const body = await readJson(request)
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    const participant = code ? await verifyPersonalCode(database, code) : null

    if (!participant) {
      recordFailedLogin(database, key, loginLimit)
      return json(response, 401, { error: 'Kod geçersiz. Tekrar dene.' })
    }

    clearFailedLogins(database, key)
    const token = createSession(database, participant.id, sessionLifetimeMs)
    const session = getSession(database, token)
    return json(response, 200, sessionPayload(session), { 'Set-Cookie': sessionCookie(token) })
  }

  const token = parseCookies(request)[cookieName]
  const session = getSession(database, token)

  if (request.method === 'GET' && url.pathname === '/api/session') {
    if (!session) return json(response, 401, { error: 'Oturum bulunamadı.' })
    return json(response, 200, sessionPayload(session))
  }

  if (request.method === 'POST' && url.pathname === '/api/reveal') {
    if (!session) return json(response, 401, { error: 'Oturum bulunamadı.' })
    const result = revealForSession(database, token)
    return json(response, 200, { result })
  }

  if (request.method === 'POST' && url.pathname === '/api/logout') {
    deleteSession(database, token)
    return json(response, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) })
  }

  return json(response, 404, { error: 'Bulunamadı.' })
}

function serveStatic(response, url) {
  if (!existsSync(distDirectory)) {
    return json(response, 404, { error: 'İstemci derlemesi bulunamadı. npm run build çalıştırın.' })
  }

  const pathname = decodeURIComponent(url.pathname)
  const requested = pathname === '/' ? 'index.html' : pathname.slice(1)
  const candidate = resolve(distDirectory, normalize(requested))
  const insideDist = candidate === distDirectory || candidate.startsWith(`${distDirectory}\\`) || candidate.startsWith(`${distDirectory}/`)
  const filePath = insideDist && existsSync(candidate) && statSync(candidate).isFile()
    ? candidate
    : join(distDirectory, 'index.html')

  response.writeHead(200, {
    ...commonHeaders(),
    'Cache-Control': filePath.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
    'Content-Type': mimeTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
  })
  createReadStream(filePath).pipe(response)
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(request, response, url)
    } else if (request.method === 'GET' || request.method === 'HEAD') {
      serveStatic(response, url)
    } else {
      json(response, 405, { error: 'Yönteme izin verilmiyor.' }, { Allow: 'GET, HEAD' })
    }
  } catch (error) {
    if (error.message === 'PAYLOAD_TOO_LARGE') return json(response, 413, { error: 'İstek çok büyük.' })
    if (error.message === 'INVALID_JSON') return json(response, 400, { error: 'Geçersiz istek.' })
    console.error(error)
    if (!response.headersSent) json(response, 500, { error: 'Sunucu hatası.' })
    else response.destroy()
  }
})

server.listen(port, host, () => {
  console.log(`Hediyeleşme sunucusu http://${host}:${port} adresinde hazır.`)
})

function shutdown() {
  server.close(() => {
    database.close()
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
