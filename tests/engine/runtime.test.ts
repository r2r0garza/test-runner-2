import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { run } from '@tickettest/platform'
import { pinLocal, PlaywrightRunner } from '@tickettest/runner'

const runner = new PlaywrightRunner()
const cli = resolve('packages/cli/tickettest.mjs')
const specs = ['tests/ado-books-42.spec.ts', 'tests/gh-library-17.spec.ts']
async function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'ticket replay '))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const path of ['package.json', 'package-lock.json', 'playwright.config.ts', 'prove.mjs', 'support', 'tests'])
    cpSync(join('.plan/example', path), join(cwd, path), { recursive: true })
  const install = await run(process.execPath, [process.env.npm_execpath!, 'ci', '--offline',
    '--no-audit', '--ignore-scripts'], { cwd })
  assert.equal(install.code, 0, install.stderr.text)
  return cwd
}

test('plain proof, CLI replay and assertion evidence agree', { skip: !process.env.TICKETTEST_BROWSER }, async t => {
  const cwd = await fixture(t)
  const proof = await run('prove.mjs', [], { cwd, timeoutMs: 180000 })
  assert.equal(proof.code, 0, proof.stderr.text)
  assert.match(proof.stdout.text, /fixed both passed/)
  for (const paths of [[specs[0]!], [specs[1]!], specs]) {
    const result = await run(cli, ['replay', cwd, '--trusted-local', ...paths], { cwd, timeoutMs: 65000 })
    assert.equal(result.code, 0, result.stdout.text)
    const report = JSON.parse(result.stdout.text)
    assert.equal(report.verdict, 'passed')
    assert.equal(report.attempts.length, paths.length)
  }
  const { site } = await import(pathToFileURL(join(cwd, 'support/site.mjs')).href)
  for (const [fault, label, path] of [
    ['encoding', 'BUG1 literal title survives submit', specs[1]],
    ['bookmark', 'BUG1 bookmark restores exact result', specs[1]],
    ['clear', 'AC1 clear restores catalog', specs[0]],
  ] as const) {
    const server = site(fault).listen(0, '127.0.0.1')
    await once(server, 'listening')
    try {
      const url = 'http://127.0.0.1:' + server.address().port
      const report = await runner.run(pinLocal(cwd), { url, build: fault },
        { paths: specs, projects: [], timeoutMs: 60000 })
      assert.equal(report.verdict, 'failed', JSON.stringify(report))
      assert.equal(report.attempts.filter(a => a.status === 'passed').length, 1)
      const failure = report.attempts.find(a => a.status === 'failed')!
      assert.equal(failure.assertion, label)
      assert.equal(failure.location?.file, path)
      assert.equal(failure.retry, 0)
      assert.ok(failure.attachments.some(a => a.name === 'trace' && a.bytes > 0))
    } finally { server.close() }
  }
  assert.ok(!existsSync(join(cwd, '.tickettest')))
})

test('qualification fails closed and gates config imports', async t => {
  const cwd = await fixture(t)
  const path = 'tests/sample[1].spec.ts'
  const config = join(cwd, 'playwright.config.ts')
  writeFileSync(join(cwd, path), '')
  writeFileSync(config, "require('fs').writeFileSync('imported', 'yes')")
  const matrix = { paths: [path], projects: ['first'], timeoutMs: 15000 }
  const target = { build: null }
  const bundle = pinLocal(cwd)
  assert.equal((await run(cli, ['replay', cwd, path], { cwd })).code, 2)
  for (const trust of ['generated', 'unfamiliar'] as const)
    assert.match((await runner.run({ ...bundle, trust }, target, matrix)).errors[0]!, /isolation/)
  assert.ok(!existsSync(join(cwd, 'imported')))
  writeFileSync(config, "export default { retries: 2, projects: [{name:'first'}, {name:'second'}] }")
  const spec = (body: string) => writeFileSync(join(cwd, path),
    "import { test, expect } from '@playwright/test'\n" + body)
  spec("test('ok', () => {})")
  assert.match((await runner.run(bundle, target, matrix)).errors[0]!, /digest/)
  const replay = (overrides = {}) => runner.run(pinLocal(cwd), target, { ...matrix, ...overrides })
  const single = await run(cli, ['replay', cwd, '--trusted-local', '--project=first', path], { cwd })
  assert.equal(single.code, 0)
  assert.equal(JSON.parse(single.stdout.text).attempts.length, 1)
  const both = await replay({ projects: [] })
  assert.equal(both.verdict, 'passed', JSON.stringify(both))
  assert.deepEqual(both.attempts.map(a => a.project).sort(), ['first', 'second'])
  assert.equal((await replay({ projects: ['missing'] })).verdict, 'incomplete')
  for (const body of [
    "test.describe.configure({ retries: 1 }); test('override', () => {})",
    "test(process.argv.includes('--list') ? 'listed' : 'changed', () => {})",
    '', "test.skip('skip', () => {})", "test.fail('expected', () => expect(1).toBe(2))",
    "test.only('focus', () => {})", "test('crash', () => process.exit(3))",
    "test('bad', () => require('fs').appendFileSync(process.env.TICKETTEST_REPORT, 'broken'))",
    "test('unsafe', ({}, info) => { info.attachments.push({name:'a', contentType:'text/plain', path:__filename}) })",
  ]) {
    spec(body)
    const result = await replay()
    assert.equal(result.verdict, 'incomplete', body + JSON.stringify(result))
    assert.ok(result.errors.length)
  }
  spec("test('private', () => expect(false, 'private failure').toBe(true))")
  const red = await run(cli, ['replay', cwd, '--trusted-local', '--project=first', path], { cwd })
  assert.equal(red.code, 1)
  assert.doesNotMatch(red.stdout.text + red.stderr.text, /private failure/)
  spec(`test('first', () => expect(false, 'first failure').toBe(true))
    test('hang', async () => {
      require('fs').writeFileSync('worker.pid', String(process.pid))
      await new Promise(() => {})
    })`)
  const timeout = await replay({ timeoutMs: 6000 })
  assert.equal(timeout.attempts[0]?.assertion, 'first failure')
  const pid = Number(readFileSync(join(cwd, 'worker.pid'), 'utf8'))
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  assert.equal(timeout.verdict, 'incomplete')
  assert.ok(timeout.errors.some(e => e.includes('timed out')))
})
