import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

const databaseIndex = process.argv.indexOf('--database')
const serverEnvironment = databaseIndex === -1
  ? process.env
  : { ...process.env, DATABASE_PATH: resolve(process.argv[databaseIndex + 1]) }
const children = [
  spawn(process.execPath, ['--watch', 'server/server.mjs'], { stdio: 'inherit', env: serverEnvironment }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '0.0.0.0'], { stdio: 'inherit' }),
]

let stopping = false
function stop(exitCode = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) child.kill()
  process.exit(exitCode)
}

for (const child of children) {
  child.on('exit', (code) => {
    if (!stopping && code) stop(code)
  })
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
