import { randomBytes, randomUUID, scrypt as scryptCallback } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { neon } from '@neondatabase/serverless'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const args = process.argv.slice(2)
const fileIndex = args.indexOf('--file')
const sqliteIndex = args.indexOf('--sqlite')
const force = args.includes('--force')

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL tanımlı değil. Önce Neon bağlantısını Vercel projesine bağlayın.')
  process.exit(1)
}
if ((fileIndex === -1) === (sqliteIndex === -1) || !args[Math.max(fileIndex, sqliteIndex) + 1]) {
  console.error('Kullanım: npm run init-vercel-db -- --sqlite <sqlite-dosyası> veya --file <git-dışındaki-kurulum.json>')
  process.exit(1)
}

function readSqliteParticipants(path) {
  const database = new DatabaseSync(resolve(path), { readOnly: true })
  try {
    return database.prepare(`
      SELECT id, display_name AS name, image_file AS image, sort_order AS sortOrder,
        code_salt AS salt, code_hash AS hash, recipient_id AS recipientId, revealed_at AS revealedAt
      FROM participants ORDER BY sort_order
    `).all()
  } finally {
    database.close()
  }
}

async function prepareSeed(path) {
  const participants = JSON.parse(await readFile(resolve(path), 'utf8'))
  const ids = new Map(participants.map(({ name }) => [name, randomUUID()]))
  for (const participant of participants) {
    if (!participant.name || !participant.code || !participant.recipient || !participant.image) {
      throw new Error('Kurulum kaydında name, code, recipient ve image alanları zorunlu.')
    }
    if (!ids.has(participant.recipient) || participant.recipient === participant.name) {
      throw new Error(`${participant.name} için alıcı geçersiz.`)
    }
  }

  return Promise.all(participants.map(async ({ name, code, recipient, image }, sortOrder) => {
    const salt = randomBytes(24).toString('hex')
    const hash = Buffer.from(await scrypt(code, salt, 64, {
      N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024,
    })).toString('hex')
    return { id: ids.get(name), name, image, sortOrder, salt, hash, recipientId: ids.get(recipient), revealedAt: null }
  }))
}

const prepared = sqliteIndex === -1
  ? await prepareSeed(args[fileIndex + 1])
  : readSqliteParticipants(args[sqliteIndex + 1])
const participantIds = new Set(prepared.map(({ id }) => id))
if (prepared.length < 2 || prepared.some(({ id, recipientId }) => id === recipientId || !participantIds.has(recipientId))) {
  throw new Error('Kaynakta en az iki katılımcı ve geçerli eşleşmeler olmalı.')
}

const sql = neon(process.env.DATABASE_URL)
await sql.transaction((tx) => [
  tx`CREATE TABLE IF NOT EXISTS participants (
    id UUID PRIMARY KEY,
    display_name TEXT NOT NULL UNIQUE,
    image_file TEXT NOT NULL,
    sort_order INTEGER NOT NULL UNIQUE,
    code_salt TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    recipient_id UUID REFERENCES participants(id),
    revealed_at TIMESTAMPTZ
  )`,
  tx`CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL
  )`,
  tx`CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at)`,
  tx`CREATE TABLE IF NOT EXISTS login_attempts (
    client_key TEXT PRIMARY KEY,
    window_started_at BIGINT NOT NULL,
    attempt_count INTEGER NOT NULL,
    blocked_until BIGINT NOT NULL DEFAULT 0
  )`,
])

const existing = await sql`SELECT COUNT(*)::INTEGER AS count FROM participants`
if (existing[0].count && !force) {
  throw new Error('Neon veritabanı zaten kurulmuş. Yeniden kurmak için --force kullanın.')
}

await sql.transaction((tx) => [
  ...(force ? [tx`DELETE FROM sessions`, tx`DELETE FROM login_attempts`, tx`DELETE FROM participants`] : []),
  ...prepared.map((participant) => tx`
    INSERT INTO participants (id, display_name, image_file, sort_order, code_salt, code_hash, revealed_at)
    VALUES (${participant.id}, ${participant.name}, ${participant.image}, ${participant.sortOrder}, ${participant.salt}, ${participant.hash}, ${participant.revealedAt})
  `),
  ...prepared.map((participant) => tx`
    UPDATE participants SET recipient_id = ${participant.recipientId} WHERE id = ${participant.id}
  `),
])

console.log(`Neon Postgres ${prepared.length} katılımcıyla güvenli biçimde kuruldu.`)
