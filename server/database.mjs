import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { promisify } from 'node:util'
import { DatabaseSync } from 'node:sqlite'

const scrypt = promisify(scryptCallback)
const SCRYPT_LENGTH = 64
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

function createSchema(database) {
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL UNIQUE,
      image_file TEXT NOT NULL,
      sort_order INTEGER NOT NULL UNIQUE,
      code_salt TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      recipient_id TEXT REFERENCES participants(id),
      revealed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS login_attempts (
      client_key TEXT PRIMARY KEY,
      window_started_at INTEGER NOT NULL,
      attempt_count INTEGER NOT NULL,
      blocked_until INTEGER NOT NULL DEFAULT 0
    );
  `)
}

export function openDatabase(databasePath = process.env.DATABASE_PATH || '.data/gift-draw.sqlite') {
  const absolutePath = resolve(databasePath)
  mkdirSync(dirname(absolutePath), { recursive: true })
  const database = new DatabaseSync(absolutePath)
  createSchema(database)
  return database
}

async function deriveCodeHash(code, salt) {
  return Buffer.from(await scrypt(code, salt, SCRYPT_LENGTH, SCRYPT_OPTIONS))
}

function validateSeed(participants) {
  if (!Array.isArray(participants) || participants.length < 2) {
    throw new Error('Kurulum dosyasında en az iki katılımcı olmalı.')
  }

  const names = new Set()
  const codes = new Set()

  participants.forEach((participant, index) => {
    for (const key of ['name', 'code', 'recipient', 'image']) {
      if (typeof participant[key] !== 'string' || !participant[key]) {
        throw new Error(`${index + 1}. katılımcının ${key} alanı eksik.`)
      }
    }

    if (participant.code !== participant.code.trim()) {
      throw new Error(`${participant.name} kodunun başında veya sonunda boşluk var.`)
    }
    if (!/^[a-z0-9-]+\.(?:jpeg|jpg|png)$/i.test(participant.image)) {
      throw new Error(`${participant.name} için güvenli bir görsel dosya adı gerekli.`)
    }
    if (names.has(participant.name)) throw new Error(`Tekrarlanan katılımcı: ${participant.name}`)
    if (codes.has(participant.code)) throw new Error(`Tekrarlanan kişisel kod: ${participant.name}`)
    names.add(participant.name)
    codes.add(participant.code)
  })

  for (const participant of participants) {
    if (!names.has(participant.recipient)) {
      throw new Error(`${participant.name} için alıcı bulunamadı: ${participant.recipient}`)
    }
    if (participant.name === participant.recipient) {
      throw new Error(`${participant.name} kendisine atanamaz.`)
    }
  }
}

export async function initializeDatabase(databasePath, participants, { force = false } = {}) {
  validateSeed(participants)
  const database = openDatabase(databasePath)
  const existing = database.prepare('SELECT COUNT(*) AS count FROM participants').get().count

  if (existing && !force) {
    database.close()
    throw new Error('Veritabanı zaten kurulmuş. Yeniden kurmak için --force kullanın.')
  }

  const prepared = await Promise.all(participants.map(async (participant, sortOrder) => {
    const salt = randomBytes(24).toString('hex')
    const hash = await deriveCodeHash(participant.code, salt)
    return {
      id: randomUUID(),
      name: participant.name,
      recipient: participant.recipient,
      image: participant.image,
      sortOrder,
      salt,
      hash: hash.toString('hex'),
    }
  }))

  const idsByName = new Map(prepared.map((participant) => [participant.name, participant.id]))
  const insert = database.prepare(`
    INSERT INTO participants (id, display_name, image_file, sort_order, code_salt, code_hash)
    VALUES (?, ?, ?, ?, ?, ?)
  `)
  const assign = database.prepare('UPDATE participants SET recipient_id = ? WHERE id = ?')

  database.exec('BEGIN IMMEDIATE')
  try {
    if (force) {
      database.exec('DELETE FROM sessions; DELETE FROM login_attempts; DELETE FROM participants;')
    }
    for (const participant of prepared) {
      insert.run(participant.id, participant.name, participant.image, participant.sortOrder, participant.salt, participant.hash)
    }
    for (const participant of prepared) {
      assign.run(idsByName.get(participant.recipient), participant.id)
    }
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    database.close()
    throw error
  }

  database.close()
}

export async function verifyPersonalCode(database, rawCode) {
  const code = rawCode.trim()
  const participants = database.prepare(`
    SELECT id, display_name, image_file, code_salt, code_hash
    FROM participants
    ORDER BY sort_order
  `).all()

  const comparisons = await Promise.all(participants.map(async (participant) => {
    const suppliedHash = await deriveCodeHash(code, participant.code_salt)
    const storedHash = Buffer.from(participant.code_hash, 'hex')
    return storedHash.length === suppliedHash.length && timingSafeEqual(storedHash, suppliedHash)
  }))

  const matchIndex = comparisons.findIndex(Boolean)
  return matchIndex === -1 ? null : participants[matchIndex]
}

export function publicWheel(database) {
  return database.prepare(`
    SELECT display_name AS name, image_file AS image
    FROM participants
    ORDER BY sort_order
  `).all()
}

export function createSession(database, participantId, lifetimeMs) {
  const token = randomBytes(32).toString('base64url')
  const tokenHash = hashSessionToken(token)
  const now = Date.now()
  database.prepare(`
    INSERT INTO sessions (token_hash, participant_id, created_at, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, participantId, now, now + lifetimeMs)
  return token
}

export function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function getSession(database, token) {
  if (!token) return null
  const now = Date.now()
  database.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now)
  return database.prepare(`
    SELECT
      s.token_hash,
      p.id AS participant_id,
      p.display_name AS participant_name,
      p.revealed_at,
      recipient.display_name AS recipient_name,
      recipient.image_file AS recipient_image
    FROM sessions s
    JOIN participants p ON p.id = s.participant_id
    JOIN participants recipient ON recipient.id = p.recipient_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(hashSessionToken(token), now) || null
}

export function deleteSession(database, token) {
  if (!token) return
  database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token))
}

export function revealForSession(database, token) {
  const session = getSession(database, token)
  if (!session) return null

  database.exec('BEGIN IMMEDIATE')
  try {
    database.prepare(`
      UPDATE participants
      SET revealed_at = COALESCE(revealed_at, ?)
      WHERE id = ?
    `).run(new Date().toISOString(), session.participant_id)

    const result = database.prepare(`
      SELECT recipient.display_name AS name, recipient.image_file AS image
      FROM participants participant
      JOIN participants recipient ON recipient.id = participant.recipient_id
      WHERE participant.id = ?
    `).get(session.participant_id)
    database.exec('COMMIT')
    return result
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export function getRateLimit(database, clientKey, now = Date.now()) {
  const row = database.prepare('SELECT * FROM login_attempts WHERE client_key = ?').get(clientKey)
  if (!row) return { blocked: false, retryAfterSeconds: 0 }
  if (row.blocked_until > now) {
    return { blocked: true, retryAfterSeconds: Math.ceil((row.blocked_until - now) / 1000) }
  }
  return { blocked: false, retryAfterSeconds: 0 }
}

export function recordFailedLogin(database, clientKey, { windowMs, maxAttempts, blockMs }, now = Date.now()) {
  const current = database.prepare('SELECT * FROM login_attempts WHERE client_key = ?').get(clientKey)
  const inCurrentWindow = current && now - current.window_started_at < windowMs
  const attemptCount = inCurrentWindow ? current.attempt_count + 1 : 1
  const windowStartedAt = inCurrentWindow ? current.window_started_at : now
  const blockedUntil = attemptCount >= maxAttempts ? now + blockMs : 0

  database.prepare(`
    INSERT INTO login_attempts (client_key, window_started_at, attempt_count, blocked_until)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(client_key) DO UPDATE SET
      window_started_at = excluded.window_started_at,
      attempt_count = excluded.attempt_count,
      blocked_until = excluded.blocked_until
  `).run(clientKey, windowStartedAt, attemptCount, blockedUntil)
}

export function clearFailedLogins(database, clientKey) {
  database.prepare('DELETE FROM login_attempts WHERE client_key = ?').run(clientKey)
}
