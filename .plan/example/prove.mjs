import { site } from './support/site.mjs'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { execFile } from 'node:child_process'
import assert from 'node:assert/strict'

const cli = createRequire(import.meta.url).resolve('@playwright/test/cli')
for (const [fault, expected] of [
  ['encoding', 'BUG1 literal title survives submit'],
  ['bookmark', 'BUG1 bookmark restores exact result'],
  ['clear', 'AC1 clear restores catalog'],
  ['fixed', null]
]) {
  const server = site(fault).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const env = { ...process.env, DEMO_URL: 'http://127.0.0.1:' + server.address().port }
    const { error, stdout, stderr } = await new Promise(resolve =>
      execFile(process.execPath, [cli, 'test', '--reporter=json'], { env, timeout: 60000 },
        (error, stdout, stderr) => resolve({ error, stdout, stderr })))
    if (!stdout) throw error || new Error(stderr)
    const report = JSON.parse(stdout)
    const results = report.suites.flatMap(s => s.specs.flatMap(t => t.tests.map(x => x.results[0])))
    const failed = results.filter(r => r.status === 'failed')
    assert.equal(report.errors.length, 0, JSON.stringify(report.errors))
    assert.equal(results.length, 2)
    assert.equal(failed.length, expected ? 1 : 0, JSON.stringify(failed).slice(0,1200))
    if (expected) assert.ok(failed[0].error.message.includes(expected), failed[0].error.message)
    assert.equal(results.filter(r => r.status === 'passed').length, 2 - failed.length)
    assert.equal(error?.code ?? 0, expected ? 1 : 0)
    console.log(fault, expected ? 'caught at ' + expected + ', other spec passed' : 'both passed')
  } finally {
    server.close()
  }
}
