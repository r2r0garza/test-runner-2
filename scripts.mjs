import { cpSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

if (process.argv[2] === 'build') {
  cpSync('packages/core/src/migrations', 'packages/core/dist/migrations', { recursive: true })
} else if (process.argv[2] === 'copilot') {
  const { copilot, SessionError } = await import('@tickettest/sessions')
  const { resolveProgram } = await import('@tickettest/platform')
  try {
    const [, prefix] = resolveProgram('copilot', process.cwd(), '@github/copilot')
    console.log('Checking Copilot startup via', prefix.length ? 'npm' : 'executable', '(90 minute limit)…')
    const { version } = await copilot().probe()
    console.log('Copilot', version, prefix.length ? '(npm)' : '(executable)', '— startup checks passed. No prompt sent.')
  } catch (error) {
    console.error(error instanceof SessionError ? error.message : 'Check Copilot installation and PATH')
    process.exitCode = 1
  }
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
