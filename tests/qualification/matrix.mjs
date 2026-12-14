import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

assert.equal(process.env.BROWSER_RESULT, 'success')
assert.equal(process.env.PROVIDER_RESULT, 'success')
const dataset = createHash('sha256').update(readFileSync('tests/qualification/cases.json')).digest('hex')
const required = new Set(
  ['darwin', 'linux', 'win32'].flatMap((os) =>
    ['chromium', 'firefox', 'webkit'].map((browser) => os + '/' + browser),
  ),
)
for (const file of globSync('cells/**/manifest.json')) {
  const run = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(run.commit, process.env.GITHUB_SHA)
  assert.equal(run.dirty, false)
  assert.equal(run.dataset, dataset)
  assert.equal(run.ok, true)
  assert.equal(run.modelCalls, 0)
  assert.ok(run.standalone && run.approvedIntact && run.metrics.ok)
  assert.deepEqual(run.metrics.completeness, { numerator: 5, denominator: 5 })
  assert.deepEqual(run.metrics.sensitivity, { numerator: 3, denominator: 3 })
  for (const job of run.metrics.passed) {
    assert.ok(run.refs[job].bytes > 0)
    assert.match(run.refs[job].digest, /^[a-f0-9]{64}$/)
  }
  assert.deepEqual(run.metrics.passed, ['fixed', 'repeat', 'encoding', 'bookmark', 'clear', 'temporary'])
  assert.ok(required.delete(run.platform + '/' + run.browser), 'Unexpected or duplicate cell')
}
assert.deepEqual([...required], [], 'Missing browser results')
