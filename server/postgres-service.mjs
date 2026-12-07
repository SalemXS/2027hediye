import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { neon } from '@neondatabase/serverless'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const sessionLifetimeMs = 12 * 60 * 60 * 1000
const scryptOptions = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
let databaseClient

function sqlClient() {
  const connectionUrl = process.env.DATABASE_URL || process.env.STORAGE_URL
  if (!connectionUrl) throw new Error('Neon bağlantı adresi tanımlı değil.')
  databaseClient ||= neon(connectionUrl)
  return databaseClient
}

export async function checkPostgresReady() {
  const sql = sqlClient()
  const [row] = await sql`SELECT EXISTS(SELECT 1 FROM participants) AS ready`
  return row.ready
}

function sessionHash(token) {
  return createHash('sha256').update(token).digest('hex')
}

async function deriveCodeHash(code, salt) {
  return Buffer.from(await scrypt(code, salt, 64, scryptOptions))
}

export async function verifyPostgresCode(rawCode) {
  const sql = sqlClient()
  const participants = await sql`
    SELECT id, display_name, image_file, code_salt, code_hash
    FROM participants
    ORDER BY sort_order
  `
  const code = rawCode.trim()
  const comparisons = await Promise.all(participants.map(async (participant) => {
    const suppliedHash = await deriveCodeHash(code, participant.code_salt)
    const storedHash = Buffer.from(participant.code_hash, 'hex')
    return storedHash.length === suppliedHash.length && timingSafeEqual(storedHash, suppliedHash)
  }))
  const index = comparisons.findIndex(Boolean)
  return index === -1 ? null : participants[index]
}

export async function createPostgresSession(participantId) {
  const sql = sqlClient()
  const token = randomBytes(32).toString('base64url')
  const now = Date.now()
  await sql`
    INSERT INTO sessions (token_hash, participant_id, created_at, expires_at)
    VALUES (${sessionHash(token)}, ${participantId}, ${now}, ${now + sessionLifetimeMs})
  `
  return token
}

export async function deletePostgresSession(token) {
  if (!token) return
  const sql = sqlClient()
  await sql`DELETE FROM sessions WHERE token_hash = ${sessionHash(token)}`
}

export async function getPostgresSessionPayload(token) {
  if (!token) return null
  const sql = sqlClient()
  const now = Date.now()
  const [sessionRows, wheel] = await sql.transaction((tx) => [
    tx`
      SELECT
        participant.display_name AS participant_name,
        participant.revealed_at,
        recipient.display_name AS recipient_name,
        recipient.image_file AS recipient_image
      FROM sessions session
      JOIN participants participant ON participant.id = session.participant_id
      JOIN participants recipient ON recipient.id = participant.recipient_id
      WHERE session.token_hash = ${sessionHash(token)} AND session.expires_at > ${now}
    `,
    tx`
      SELECT display_name AS name, image_file AS image
      FROM participants
      ORDER BY sort_order
    `,
  ])
  const session = sessionRows[0]
  if (!session) return null
  return {
    participant: { name: session.participant_name },
    revealed: Boolean(session.revealed_at),
    result: session.revealed_at ? { name: session.recipient_name, image: session.recipient_image } : null,
    wheel,
  }
}

export async function revealPostgresResult(token) {
  if (!token) return null
  const sql = sqlClient()
  const rows = await sql`
    WITH current_session AS (
      SELECT participant_id
      FROM sessions
      WHERE token_hash = ${sessionHash(token)} AND expires_at > ${Date.now()}
    ), updated AS (
      UPDATE participants participant
      SET revealed_at = COALESCE(participant.revealed_at, NOW())
      FROM current_session session
      WHERE participant.id = session.participant_id
      RETURNING participant.recipient_id
    )
    SELECT recipient.display_name AS name, recipient.image_file AS image
    FROM updated
    JOIN participants recipient ON recipient.id = updated.recipient_id
  `
  return rows[0] || null
}

export async function getPostgresRateLimit(clientKey, now = Date.now()) {
  const sql = sqlClient()
  const rows = await sql`SELECT blocked_until FROM login_attempts WHERE client_key = ${clientKey}`
  const blockedUntil = Number(rows[0]?.blocked_until || 0)
  return blockedUntil > now
    ? { blocked: true, retryAfterSeconds: Math.ceil((blockedUntil - now) / 1000) }
    : { blocked: false, retryAfterSeconds: 0 }
}

export async function recordPostgresFailedLogin(clientKey, now = Date.now()) {
  const sql = sqlClient()
  const windowMs = 15 * 60 * 1000
  const blockMs = 15 * 60 * 1000
  const maxAttempts = 5
  await sql`
    INSERT INTO login_attempts (client_key, window_started_at, attempt_count, blocked_until)
    VALUES (${clientKey}, ${now}, 1, 0)
    ON CONFLICT (client_key) DO UPDATE SET
      attempt_count = CASE
        WHEN ${now} - login_attempts.window_started_at < ${windowMs} THEN login_attempts.attempt_count + 1
        ELSE 1
      END,
      window_started_at = CASE
        WHEN ${now} - login_attempts.window_started_at < ${windowMs} THEN login_attempts.window_started_at
        ELSE ${now}
      END,
      blocked_until = CASE
        WHEN (CASE
          WHEN ${now} - login_attempts.window_started_at < ${windowMs} THEN login_attempts.attempt_count + 1
          ELSE 1
      END) >= ${maxAttempts} THEN ${now + blockMs}::BIGINT
        ELSE 0
      END
  `
}

export async function clearPostgresFailedLogins(clientKey) {
  const sql = sqlClient()
  await sql`DELETE FROM login_attempts WHERE client_key = ${clientKey}`
}

export { sessionLifetimeMs }
