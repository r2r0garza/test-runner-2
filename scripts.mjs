import { cpSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

if (process.argv[2] === 'build') {
  cpSync('packages/core/src/migrations', 'packages/core/dist/migrations', { recursive: true })
} else {
  const dir = 'tests/dist/engine'
  if (process.argv[2] === 'browser') process.env.TICKETTEST_BROWSER = '1'
  const files = readdirSync(dir)
    .filter((name) => process.argv[2] === 'browser' ? ['dashboard.test.js', 'ci.test.js', 'cli.test.js', 'runtime.test.js', 'discovery.test.js', 'helpers.test.js', 'authoring.test.js', 'proof.test.js', 'maintenance.test.js'].includes(name) : name.endsWith('.test.js'))
    .map((name) => join(dir, name))
  if (!files.length) throw new Error('No tests compiled')
  const run = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' })
  process.exitCode = run.status ?? 1
}
