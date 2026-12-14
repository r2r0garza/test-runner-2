import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { exportFile, seal, source } from '@tickettest/trackers'
import { Diagnostics, html } from '@tickettest/report'
import { batch } from '@tickettest/cli/output'
import { heading, spec, write } from './spec-fixture.js'

test('CLI review through promotion, interrupted resume, all exit codes and offline exports', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'offline suite Ñ '))
  const root = join(cwd, 'library')
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const put = (path: string, data: unknown) => write(cwd, path, JSON.stringify(data))
  const read = (path: string) => readFileSync(join(cwd, path), 'utf8')
  const config = {
    version: 1,
    app: 'library',
    suite: 'library',
    projects: ['chromium'],
    targets: { DEV: { baseURL: 'http://127.0.0.1:1/' } },
    publish: 'local-only',
  }
  put('testing/team.json', { version: 1, team: 'demo', apps: ['library'] })
  put('testing/apps/library.json', config)
  put('library/testing/owners.json', ['7'])
  const snapshot = JSON.parse(readFileSync('docs/example/ticket.json', 'utf8')).items[0]
  snapshot.title = 'Restricted <img'
  snapshot.extensions = { private: 'trace contents /Users/private' }
  put('ticket.json', JSON.parse(exportFile([seal(snapshot)])))
  const key = snapshot.ref.canonical
  function run(code: number, command: string, ...args: string[]) {
    const result = spawnSync(
      process.execPath,
      [
        resolve('packages/cli/tickettest.mjs'),
        command,
        '--json',
        '--non-interactive',
        '--app',
        'library',
        ...args,
      ],
      { cwd, encoding: 'utf8', timeout: 30000 },
    )
    const data = JSON.parse(result.stdout)
    assert.equal(result.status, code, result.stderr + result.stdout)
    assert.equal(data.exitCode, code)
    assert.equal(data.app, 'library')
    assert.equal(data.version, 1)
    return data
  }
  put('testing/apps/library.json', {
    ...config,
    targets: { DEV: { baseURL: 'https://user:secret@invalid.test' } },
  })
  const invalid = run(2, 'doctor')
  assert.match(invalid.retry, /library.json.*baseURL/)
  assert.doesNotMatch(JSON.stringify(invalid), /secret/)
  put('testing/apps/library.json', config)
  const file = ['--file', 'ticket.json']
  const ticket = ['--ticket', key]
  run(0, 'work', ...file, '--analyst', 'manual', '--dry-run')
  run(0, 'import', ...file, '--dry-run')
  assert.ok(!existsSync(join(root, '.tickettest')))
  run(0, 'import', ...file)
  put('analysis.json', {
    ...JSON.parse(readFileSync('docs/example/analysis.json', 'utf8')),
    revision: seal(snapshot).revision,
  })
  const analysis = ['--analysis', 'analysis.json']
  const first = run(3, 'work', ...ticket, ...analysis)
  const initial = run(3, 'review', ...ticket)
  assert.ok(first.digest, JSON.stringify(first))
  assert.equal(initial.digest, first.digest)
  assert.match(read('library/' + initial.report), /Restricted &lt;img/)
  assert.equal(initial.criteria[0].notTested, 'Needs decision')
  const { scope } = initial.criteria[0]
  put('decisions.json', [{ scope, owner: '7', source: 'body', answer: 'All titles', observable: 'ui' }])
  const decide = ['--decisions', 'decisions.json', '--digest', initial.digest]
  run(3, 'review', ...ticket, ...decide)
  assert.match(run(3, 'review', ...ticket, ...decide).retry, /Stale/)
  const host = pathToFileURL(resolve('tests/dist/engine/spec-fixture.js')).href
  const proof = pathToFileURL(resolve('tests/dist/engine/proof-fixture.js')).href
  write(
    root,
    'testing/verification.mjs',
    `
    import { host } from '${host}'
    import { fake, planFor } from '${proof}'
    import { readFileSync, appendFileSync } from 'node:fs'
    export default ({snapshot,contract}) => {
      const mode = readFileSync('mode','utf8')
      let i = 0
      const deployment = {app:'library',environment:'DEV',url:'http://127.0.0.1:1/',build:'b1',services:{},tenant:'books',role:'reader',flags:{},fixture:'books'}
      const runtime = fake(() => mode === 'failed' || mode === 'unstable' && i++ === 0)
      return { ...host, ...runtime,
        inputs:{ files:new Map(),current:[],example:'',fixtures:{},observations:[],helpers:[] },
        current:async()=>({deployment,source:snapshot.revision,permitted:true}),
        propose:async({input,entries})=>{
          appendFileSync('calls','1')
          const test={path:entries.create,title:'AC1 catalog'}
          return {input,selections:[{...test,mode:'create',rationale:'new'}],
            bindings:[{...test,claim:contract.claims[0].id,assertion:${JSON.stringify(heading)}}],
            changes:[{path:test.path,base:null,contents:${JSON.stringify(spec(heading))}}]}
        },
        plan:async c=>{
          if(mode==='cancel')process.exit(99)
          return {...planFor(c),deployment,contrast:undefined}
        },
        permit:async()=>mode!=='infra',
        replay:async(bundle,matrix)=>{
          const expected=await host.collect(bundle,matrix)
          const {report}=await runtime.execute({deployment,matrix},{bundle,expected,proposal:{bindings:[{assertion:'ok'}]}})
          return {report,control:true,cleanup:'ok'}
        }
      }
    }`,
  )
  const verify = [...ticket, '--trusted-local', '--against', 'DEV']
  write(cwd, 'mode', 'cancel')
  const cancelled = spawnSync(
    process.execPath,
    [resolve('packages/cli/tickettest.mjs'), 'work', '--app', 'library', ...verify],
    { cwd },
  )
  assert.equal(cancelled.status, 99, cancelled.stdout.toString())
  const state = () => JSON.parse(read('library/' + dirname(initial.report) + '/state.json'))
  const staged = dirname(state().candidate.bundle.root)
  t.after(() => rmSync(staged, { recursive: true, force: true }))
  for (const [mode, code] of [
    ['infra', 4],
    ['failed', 1],
    ['unstable', 5],
    ['passed', 0],
  ] as const) {
    write(cwd, 'mode', mode)
    run(code || 3, 'work', ...verify, '--fresh')
    const review = run(code, 'review', ...ticket)
    assert.equal(review.criteria[0].results.length, mode === 'infra' ? 1 : 3)
    if (mode === 'failed') assert.equal(run(1, 'diagnose', ...ticket).groups[0].cause, 'assertion')
    if (mode === 'passed') {
      const accept = [...verify, '--reviewer', '7', '--digest']
      run(3, 'accept', ...accept, initial.digest)
      const promoted = run(0, 'accept', ...accept, review.digest)
      assert.equal(read('library/' + promoted.paths[0]), spec(heading))
      assert.deepEqual(run(0, 'replay', ...verify, '--dry-run').paths, promoted.paths)
    }
  }
  assert.equal(read('calls'), '1')
  const exported = run(0, 'export', ...ticket, '--out', 'share')
  const bytes = read(exported.file)
  assert.doesNotMatch(bytes, /Restricted|trace contents|library|Users|<script|http:/)
  if (process.env.TICKETTEST_BROWSER) {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ offline: true })
      await page.goto(pathToFileURL(join(cwd, exported.file)).href)
      assert.equal(await page.title(), 'Verification summary')
      assert.match(await page.locator('body').innerText(), /passed/)
      await page.goto(pathToFileURL(join(root, initial.report)).href)
      assert.equal(await page.locator('h1').innerText(), snapshot.title)
      assert.equal(await page.locator('img,script').count(), 0)
    } finally {
      await browser.close()
    }
  }
  for (let i = 0; i < 2; i++) {
    const workplace = run(0, 'export', ...ticket, '--workplace', '--out', 'share')
    const json = read(workplace.file)
    assert.doesNotMatch(json, /Restricted|trace contents|library|Users|https|DEV|All titles/)
    const data = JSON.parse(json)
    assert.deepEqual(Diagnostics.parse(data), workplace.preview)
    assert.throws(() => Diagnostics.parse({ ...data, secret: 'secret' }))
  }
  const other = source({ ...snapshot.ref, sourceId: '43', number: 43 })
  put(
    'both.json',
    JSON.parse(exportFile([seal(snapshot), seal({ ...snapshot, ref: other, title: 'Other' })])),
  )
  const preview = run(0, 'work', '--file', 'both.json', '--preview')
  assert.deepEqual(
    preview.results.map((r: any) => r.ticket),
    [key, other.canonical],
  )
  put('ticket.json', JSON.parse(exportFile([seal({ ...snapshot, title: 'changed' })])))
  run(0, 'refresh', ...file)
  assert.equal(run(3, 'review', ...ticket).resume[3], 'library')
})

test('mixed CI severity and escaped offline markup', () => {
  assert.equal(batch([{ status: 'failed' }, { status: 'blocked' }, { status: 'unstable' }]), 'blocked')
  assert.equal(batch([{ status: 'infrastructure' }, { status: 'invalid_config' }]), 'invalid_config')
  const text = html('<script>', { title: '</pre><img src=x onerror=alert(1)>' })
  assert.doesNotMatch(text, /<script|<img/)
  assert.match(text, /&lt;img/)
})
