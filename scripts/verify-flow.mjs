import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initializeDatabase } from '../server/database.mjs'

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const args = process.argv.slice(2)
const fileIndex = args.indexOf('--file')

if (fileIndex === -1 || !args[fileIndex + 1]) {
  console.error('Kullanım: npm run verify-flow -- --file <git-dışındaki-kurulum.json>')
  process.exit(1)
}

const seedPath = resolve(args[fileIndex + 1])
const participants = JSON.parse(await readFile(seedPath, 'utf8'))
const temporaryDirectory = await mkdtemp(join(tmpdir(), 'gift-draw-test-'))
const testDatabase = join(temporaryDirectory, 'test.sqlite')
const port = 32000 + Math.floor(Math.random() * 1000)
const baseUrl = `http://127.0.0.1:${port}`
let server
let serverError = ''
let serverOutput = ''

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function cookieFrom(response) {
  const value = response.headers.get('set-cookie')
  return value ? value.split(';')[0] : ''
}

async function request(path, { cookie = '', body, method = 'GET' } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
}

async function login(code) {
  const response = await request('/api/login', { method: 'POST', body: { code: `  ${code}  ` } })
  assert(response.status === 200, `Giriş başarısız: ${response.status}`)
  return { cookie: cookieFrom(response), payload: await response.json() }
}

try {
  await initializeDatabase(testDatabase, participants)
  server = spawn(process.execPath, ['server/server.mjs'], {
    cwd: projectRoot,
    env: { ...process.env, DATABASE_PATH: testDatabase, HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout.on('data', (chunk) => { serverOutput += chunk.toString() })
  server.stderr.on('data', (chunk) => { serverError += chunk.toString() })
  server.on('error', (error) => { serverError += error.stack || error.message })

  let ready = false
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/health`)
      if (response.ok) { ready = true; break }
    } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 100))
  }
  assert(ready, `Test sunucusu başlamadı. exit=${server.exitCode} stdout=${serverOutput.trim()} stderr=${serverError.trim()}`)

  const first = participants[0]
  const deviceA = await login(first.code)
  const deviceB = await login(first.code)
  assert(deviceA.payload.participant.name === first.name && !deviceA.payload.revealed, 'İlk giriş çark ekranına gitmedi.')

  const [revealA, revealB] = await Promise.all([
    request('/api/reveal', { method: 'POST', cookie: deviceA.cookie, body: { participant: participants[1].name } }),
    request('/api/reveal', { method: 'POST', cookie: deviceB.cookie }),
  ])
  const [resultA, resultB] = await Promise.all([revealA.json(), revealB.json()])
  assert(resultA.result.name === first.recipient, 'Atanmış sonuç yerine istemci parametresi kullanıldı.')
  assert(resultB.result.name === first.recipient, 'Eşzamanlı açma isteği sonucu değiştirdi.')

  const repeat = await request('/api/reveal', { method: 'POST', cookie: deviceA.cookie })
  assert((await repeat.json()).result.name === first.recipient, 'Tekrarlanan açma isteği aynı sonucu vermedi.')
  await request('/api/logout', { method: 'POST', cookie: deviceA.cookie })

  const freshSession = await login(first.code)
  assert(freshSession.payload.revealed, 'Yeni tarayıcı oturumu doğrudan sonuca gitmedi.')
  assert(freshSession.payload.result.name === first.recipient, 'Kalıcı sonuç yeni oturumda değişti.')
  console.log(`✓ ${first.name}: ilk giriş, eşzamanlı açma, çıkış ve kalıcı sonuç`)

  for (const participant of participants.slice(1)) {
    const session = await login(participant.code)
    assert(session.payload.participant.name === participant.name, `${participant.name} kodu yanlış hesabı açtı.`)
    const response = await request('/api/reveal', {
      method: 'POST',
      cookie: session.cookie,
      body: { participant: first.name },
    })
    const payload = await response.json()
    assert(payload.result.name === participant.recipient, `${participant.name} eşleşmesi hatalı.`)
    console.log(`✓ ${participant.name}: atanmış sonuç doğrulandı`)
  }

  const forbidden = await request(`/api/participants/${encodeURIComponent(participants[1].name)}/result`, {
    cookie: freshSession.cookie,
  })
  assert(forbidden.status === 404, 'Başka katılımcının sonucuna yönelik bir API yolu açık.')
  console.log('✓ Başka katılımcının sonucu API parametresiyle alınamıyor')
  console.log(`Tüm ${participants.length} kişisel kod ve eşleşme doğrulandı.`)
} finally {
  if (server && server.exitCode === null) {
    server.kill()
    await Promise.race([
      new Promise((resolveExit) => server.once('exit', resolveExit)),
      new Promise((resolveWait) => setTimeout(resolveWait, 2000)),
    ])
  }
  await rm(temporaryDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
