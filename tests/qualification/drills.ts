import assert from 'node:assert/strict'
import { run } from '@tickettest/platform'

const required = [
  'kill before every checkpoint',
  'kill after every checkpoint',
  'SQLite page limit',
  'unsupported roles, wrong identities',
  'parallel leases isolate',
  'lost create responses',
  'manual export, strict scope',
  'unexpected capabilities stop',
  'CLI review through promotion',
  'promotion checks late edits',
  'recovery between replacements',
  'API contract, optional refund',
  'GitHub pages',
  'Azure saved query',
  'Azure credential process',
  'scoped ADO preview',
  'leased search, cache',
  'codex projects the same job',
  'claude projects the same job',
  'copilot projects the same job',
  'missing, duplicate, foreign',
  'missing, mismatched and corrupt videos',
  'copied journal',
  'qualification rejects',
]

export async function drills() {
  const files = [
    'recovery',
    'targets',
    'sessions',
    'cli',
    'proof',
    'trackers',
    'ci',
    'discovery',
    'qualification',
  ]
  const env = { ...process.env, TICKETTEST_BROWSER: '1' }
  for (const key of Object.keys(env)) if (key.startsWith('TICKETTEST_LIVE_')) Reflect.deleteProperty(env, key)
  const result = await run(
    process.execPath,
    [
      '--test',
      '--test-reporter=tap',
      '--test-name-pattern=^(' + required.join('|') + ')',
      ...files.map((f) => 'tests/dist/engine/' + f + '.test.js'),
    ],
    { env, timeoutMs: 240000, supervise: true },
  )
  const tap = result.stdout.text
  assert.equal(result.code, 0, 'Required drill failed. Run the engine and browser suites locally.')
  const passed = tap.split('\n').filter((line) => /^ok \d+ - /.test(line) && !/# (SKIP|TODO)/i.test(line))
  for (const name of required)
    assert.ok(
      passed.some((line) => line.includes(' - ' + name)),
      name + ' missing',
    )
  return required
}
