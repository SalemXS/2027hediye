import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initializeDatabase } from '../server/database.mjs'

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const args = process.argv.slice(2)
const fileIndex = args.indexOf('--file')
const databaseIndex = args.indexOf('--database')
const force = args.includes('--force')

if (fileIndex === -1 || !args[fileIndex + 1]) {
  console.error('Kullanım: npm run init-db -- --file <git-dışındaki-kurulum.json> [--database <sqlite-yolu>] [--force]')
  process.exit(1)
}

const seedPath = resolve(args[fileIndex + 1])
const databasePath = databaseIndex === -1
  ? resolve(projectRoot, '.data', 'gift-draw.sqlite')
  : resolve(args[databaseIndex + 1])

const participants = JSON.parse(await readFile(seedPath, 'utf8'))
await initializeDatabase(databasePath, participants, { force })
console.log(`Veritabanı ${participants.length} katılımcıyla güvenli biçimde kuruldu.`)
