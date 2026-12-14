import { spawnSync } from 'node:child_process'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { CapabilityRequest, HelperDescriptor, TargetConfig } from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { chromium } from '@playwright/test'
import { discover, inventory } from '@tickettest/discovery'
import { approved } from './discovery-fixture.js'
import {
  affected,
  author,
  catalog,
  resolveCapability,
  stage,
  withSeed,
  type Workshop,
} from '@tickettest/helpers'
import { Broker, FakeSession } from '@tickettest/sessions'
import { ApplicationTarget } from '@tickettest/targets'
import { run } from '@tickettest/platform'

function workspace(t: TestContext, parent = tmpdir()) {
  const root = mkdtempSync(join(parent, 'workshop-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
const specs = ['tests/ado-books-42.spec.ts', 'tests/gh-library-17.spec.ts']
const original = 'support/library.ts'
const example = new Map([...specs, original].map((p) => [p, readFileSync(join('.plan/example', p), 'utf8')]))
const request = CapabilityRequest.parse({
  suite: 'books',
  app: 'library',
  role: 'reader',
  build: 'b1',
  action: 'submit literal title',
  args: [
    { name: 'page', type: 'Page' },
    { name: 'title', type: 'string' },
  ],
  preconditions: [],
  effects: ['navigation'],
  cleanup: 'context',
  callers: specs,
})
const path = 'tests/support/search.ts'
const contents = example
  .get(original)!
  .replace('title: string) {', 'title: string): Promise<void> {')
  .replaceAll("{ name: '", "{ exact: true, name: '")
const cases = {
  example: "search(page, 'Atlas')",
  positive: 'Atlas is submitted',
  failure: 'Closed page rejects',
}
const patch = { path, base: null, contents, ...cases }
function workshop(root: string): Workshop {
  return {
    root,
    path,
    request,
    locators: [
      { operation: 'fill', locator: { frame: [], role: 'textbox', name: 'Title' } },
      { operation: 'click', locator: { frame: [], role: 'button', name: 'Search' } },
    ],
    routes: ['/'],
    suite: { files: example, specs },
    bind: (entry, _, text) =>
      text
        .replace('../support/library', './' + entry.path.slice(6, -3))
        .replace('{ search }', '{ ' + entry.name + ' as search }'),
    run: async () => true,
  }
}

test('two tickets resolve the same verified action by behavior, scope, API and focused call', async () => {
  const { callers, complexSetup, ...action } = request
  const descriptor = HelperDescriptor.parse({
    ...action,
    ...catalog(example)[0],
    observed: 'Literal title submitted',
  })
  const focus = async () => true
  for (const caller of callers) {
    const result = await resolveCapability({ ...request, callers: [caller] }, example, [descriptor], focus)
    assert.equal(result.decision, 'reuse')
    assert.equal(result.candidate?.name, 'search')
  }
  for (const changes of [
    { role: 'editor' },
    { action: 'edit title' },
    { build: 'b2' },
    { app: 'other' },
    { effects: [] },
  ]) {
    const result = await resolveCapability({ ...request, ...changes }, example, [descriptor], async () =>
      assert.fail(),
    )
    assert.equal(result.decision, 'author')
    assert.match(result.reasons[0]!, /mismatch|effect/)
  }
  assert.equal(
    (await resolveCapability(request, example, [descriptor], async () => false)).decision,
    'author',
  )
  assert.equal(
    (await resolveCapability({ ...request, callers: [specs[0]!, specs[0]!] }, example, [], focus)).decision,
    'inline',
  )
  assert.equal(
    (await resolveCapability({ ...request, callers: [specs[0]!], complexSetup: true }, example, [], focus))
      .decision,
    'author',
  )
  const changed = new Map(example).set(original, contents.replace('title: string', 'title: number'))
  assert.match((await resolveCapability(request, changed, [descriptor], focus)).reasons[0]!, /stale/)
  assert.deepEqual(affected({ files: changed, specs }, original), { all: false, specs })
})

test('reverse imports include barrels, literal dynamic imports and fixture edges, widening for unknowns', () => {
  const files = new Map(example)
    .set('support/barrel.ts', "export * from './library.js'")
    .set('lazy.spec.ts', "throw Error('never execute'); import('./support/barrel')")
    .set('fixture.spec.ts', '')
    .set('other.spec.ts', '')
  const suite = {
    files,
    specs: [...specs, 'lazy.spec.ts', 'fixture.spec.ts', 'other.spec.ts'],
    fixtures: [{ caller: 'fixture.spec.ts', dependency: 'support/barrel.ts' }],
  }
  assert.deepEqual(affected(suite, original), { all: false, specs: suite.specs.slice(0, -1) })
  files.set('other.spec.ts', 'import(path)')
  assert.deepEqual(affected(suite, original), { all: true, specs: suite.specs })
})

test('broker limits the job, concurrent drafts bind the winner and preserve the checkout', async (t) => {
  const root = workspace(t)
  const job = workshop(root)
  const session = new FakeSession()
  session.propose = async (job) => {
    assert.equal(job.role, 'helper-author')
    assert.deepEqual(job.allowedWrites, [path])
    assert.match(JSON.stringify(job.inputs), /textbox/)
    return {
      protocol: 1,
      role: job.role,
      schema: job.schema,
      inputDigest: job.inputDigest,
      findings: [{ text: JSON.stringify(cases), citations: ['capability'] }],
      changes: [{ path, contents, claims: [] }],
      questions: [],
    }
  }
  await assert.rejects(
    author(root, new Broker(root, {}), 'one', { ...job, request: { ...request, callers: [specs[0]!] } }),
    /inline/,
  )
  await assert.rejects(stage({ ...job, bind: (_, __, source) => source }, patch), /binding/)
  const proposal = await author(root, new Broker(root, { 'helper-author': session }), 'books42', job)
  const [a, b] = await Promise.all([
    stage(job, proposal),
    stage(job, { ...patch, contents: contents.replace('function search', 'function other') }),
  ])
  assert.equal(a.decision, 'staged')
  assert.equal(b.decision, 'reuse')
  assert.equal(b.descriptor.name, 'search')
  assert.equal(b.files.get(path), contents)
  assert.match(b.files.get(specs[1]!)!, /await search\(/)
  assert.equal(existsSync(join(root, path)), false)
})

test('widening cannot establish a caller binding or turn an unused import into a call', async (t) => {
  const job = workshop(workspace(t))
  job.suite = {
    specs: [...specs, 'other.spec.ts'],
    files: new Map(example).set('other.spec.ts', 'import(variable)'),
  }
  const bind = job.bind
  for (const invalid of [
    (text: string) => text.replace('./support/search', '../support/library'),
    (text: string) => text.replace('await search(', 'await unrelated('),
    (text: string) => text.replace('await search(', 'const search=async()=>{}; await search('),
  ]) {
    await assert.rejects(
      stage(
        {
          ...job,
          bind: (entry, caller, text) =>
            caller === specs[0] ? invalid(bind(entry, caller, text)) : bind(entry, caller, text),
          run: async () => assert.fail(),
        },
        patch,
      ),
      /binding/,
    )
  }
  const result = await stage(job, patch)
  assert.equal(result.all, true)
  assert.deepEqual(result.specs, job.suite.specs)
})

test('two proposed paths for one action converge and a crashed writer releases both reservations', async (t) => {
  const root = workspace(t)
  const job = workshop(root)
  const worker = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import {stage} from '@tickettest/helpers'
    const input=JSON.parse(process.argv[1])
    input.suite.files=new Map(input.suite.files)
    input.bind=(_,__,text)=>text.replace('../support/library','./support/search')
    input.run=async()=>process.exit(42)
    await stage(input,JSON.parse(process.argv[2]))
  `,
      JSON.stringify({ ...job, suite: { specs, files: [...example] } }),
      JSON.stringify(patch),
    ],
    { encoding: 'utf8', timeout: 5000 },
  )
  assert.equal(worker.status, 42, worker.stderr)
  const other = 'tests/support/find.ts'
  const [first, second] = await Promise.all([
    stage(job, patch),
    stage(
      {
        ...job,
        path: other,
        request: { ...request, args: [request.args[0]!, { name: 'query', type: 'string' }] },
      },
      {
        ...patch,
        path: other,
        contents: contents.replace('function search', 'function find').replaceAll('title', 'query'),
      },
    ),
  ])
  assert.equal(first.decision, 'staged')
  assert.equal(second.decision, 'reuse')
  assert.equal(second.patch.path, path)
  assert.equal(second.files.has(other), false)
  assert.equal(
    readdirSync(join(root, '.tickettest/helpers')).filter((name) => name.endsWith('.json')).length,
    1,
  )
})

test('rejects unsafe patches, stale bases and failed transitive callers without changing approval', async (t) => {
  const root = workspace(t)
  const job = workshop(root)
  mkdirSync(join(root, 'tests/support'), { recursive: true })
  const approved = example.get(original)!
  writeFileSync(join(root, path), approved)
  await assert.rejects(stage(job, patch), /Stale/)
  const change = { ...patch, base: digest(approved) }
  for (const line of [
    "expect(title).toBe('Atlas')",
    'await page.waitForTimeout(1)',
    'try {} catch {}',
    'globalThis.test = true',
    "await page.goto('/admin')",
    "await page.getByRole('textbox',{name:'Title',exact:true}).click()",
    "await page.getByRole('button',{name:'Delete',exact:true}).click()",
  ]) {
    await assert.rejects(
      stage(job, { ...change, contents: contents.replace('await page.goto', line + '\nawait page.goto') }),
      /Unsupported/,
    )
  }
  await assert.rejects(stage(job, { ...change, path: 'package.json' }))
  const files = new Map(example)
    .set('tests/barrel.ts', "export * from './support/search'")
    .set('tests/third.spec.ts', "import './barrel'")
  job.suite = { files, specs: [...specs, 'tests/third.spec.ts'] }
  const calls: string[] = []
  job.run = async (check, snapshot) => {
    assert.equal(snapshot.get(path), contents)
    const id = check.kind === 'spec' ? check.path : check.kind
    calls.push(id)
    return id !== 'tests/third.spec.ts'
  }
  await assert.rejects(stage(job, change), /third.spec/)
  assert.deepEqual(calls, ['positive', 'failure', ...job.suite.specs])
  assert.equal(readFileSync(join(root, path), 'utf8'), approved)
  assert.equal((await stage({ ...job, run: async () => true }, change)).decision, 'staged')
})

test('seed selection respects locks, rechecks state and isolates fallback with cleanup receipts', async (t) => {
  const root = workspace(t)
  const server = createServer((_, res) => res.end('ok')).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const binding = { app: 'library', suite: 'books', role: 'editor' }
  const config = TargetConfig.parse({
    baseURL: 'http://127.0.0.1:' + addr.port,
    mode: 'isolated-writes',
    tenant: 'demo',
    disposable: true,
    fixtureModule: './fixture.ts',
    capabilities: ['early', 'late', 'api'],
  })
  mkdirSync(join(root, 'testing'))
  writeFileSync(
    join(root, 'testing/project.json'),
    JSON.stringify({
      version: 1,
      app: binding.app,
      targets: { preview: config },
      roles: ['editor'],
      projects: ['desktop'],
      publish: 'local-only',
    }),
  )
  writeFileSync(
    join(root, 'testing/identities.local.json'),
    JSON.stringify({ version: 1, targets: { preview: { editor: { account: 'test' } } } }),
  )
  writeFileSync(
    join(root, 'fixture.ts'),
    "throw Error('never execute'); export function early(){} export function late(){}",
  )
  const early = {
    file: 'fixture.ts',
    helper: 'early',
    state: 'two',
    view: ['two'],
    edit: ['two'],
    locks: [],
    cleanup: 'deleteOwned',
  }
  const late = { ...early, helper: 'late', state: 'four', locks: ['two'] }
  const hints = inventory(binding, config, [
    { ...binding, root, paths: ['fixture.ts'], seeds: [early, late] },
  ])
  const owned = new Map<string, string>()
  const created: string[] = []
  const target = new ApplicationTarget(root, 'preview', () => ({
    login: async () => ({}),
    identify: async () => ({ account: 'test', tenant: 'demo', role: 'editor', expires: Date.now() + 60000 }),
    data: {
      async create({ id }, kind) {
        created.push(kind)
        owned.set(id, kind)
      },
      async lookup({ id }) {
        return owned.has(id) ? 'owned' : 'absent'
      },
      async deleteOwned({ id }) {
        owned.delete(id)
      },
    },
  }))
  const plan = {
    ...binding,
    states: ['two', 'four'],
    view: ['two'],
    edit: [],
    project: 'desktop',
    run: 'books',
  }
  const setup = {
    target,
    hints,
    inspect: async ({ id }: { id: string }) => (owned.get(id) === 'late' ? late : early),
  }
  const read = await withSeed(plan, setup, async ({ id }) => id)
  assert.deepEqual(created, ['late'])
  const edit = { ...plan, edit: ['two'] }
  const result = await withSeed(
    edit,
    {
      ...setup,
      fallback: [{ ...early, helper: 'api', via: 'api' }],
      inspect: async ({ id }) => (owned.get(id) === 'early' ? { ...early, locks: ['two'] } : early),
    },
    async ({ id, lease }) => {
      assert.notEqual(id, read.value)
      assert.deepEqual(target.activeSession(lease).records, [id])
      return 'performed'
    },
  )
  assert.deepEqual(created, ['late', 'early', 'api'])
  assert.equal(result.value, 'performed')
  assert.equal(result.receipts.length, 2)
  assert.ok(result.receipts.every((r) => r.clean))
  assert.equal(owned.size, 0)
  const failed = await withSeed(
    edit,
    {
      ...setup,
      inspect: async () => {
        throw Error('Missing title grant token=PRIVATE_MARKER\nprivate stack')
      },
    },
    async () => assert.fail(),
  )
  assert.match(failed.gaps.join(), /early two permission and state inspection failed Missing title grant/)
  assert.doesNotMatch(failed.gaps.join(), /PRIVATE_MARKER|private stack/)
  assert.equal(failed.receipts[0]?.clean, true)
  const gap = await withSeed({ ...edit, edit: ['one'] }, setup, async () => assert.fail())
  assert.match(gap.gaps.join(), /edit one/)
  await assert.rejects(
    withSeed({ ...edit, role: 'reader' }, setup, async () => assert.fail()),
    /scope/,
  )
  await assert.rejects(
    withSeed(edit, setup, async () => {
      throw Error('failed AC')
    }),
    (e: Error & { receipts: { clean: boolean }[] }) =>
      e.receipts[0]?.clean === true && (e.cause as Error).message === 'failed AC',
  )
  assert.equal(owned.size, 0)
})

function browserChecks(t: TestContext, root: string, baseURL: string): Workshop['run'] {
  return async (check, files) => {
    const cwd = workspace(t, root)
    for (const [name, text] of files) {
      mkdirSync(dirname(join(cwd, name)), { recursive: true })
      writeFileSync(join(cwd, name), text)
    }
    const spec = check.kind === 'spec' ? check.path : 'tests/focus.spec.ts'
    if (check.kind !== 'spec')
      writeFileSync(
        join(cwd, spec),
        `
      import {test,expect} from '@playwright/test'
      import {search} from './support/search'
      test('focus',async({page})=>{
        ${
          check.kind === 'positive'
            ? "await search(page,'Atlas'); await expect(page.getByRole('heading')).toHaveText('Results for Atlas')"
            : "await page.close(); await expect(search(page,'Atlas')).rejects.toThrow(/closed/)"
        }
      })`,
      )
    writeFileSync(join(cwd, 'playwright.config.ts'), "export default { use: { baseURL: '" + baseURL + "' } }")
    const outcome = await run(
      process.execPath,
      [resolve('node_modules/@playwright/test/cli.js'), 'test', spec, '--reporter=list'],
      { cwd, timeoutMs: 60000 },
    )
    assert.equal(outcome.code, 0, outcome.stdout.text + outcome.stderr.text)
    assert.match(outcome.stdout.text, /1 passed/)
    return true
  }
}

test(
  'reviewed miniature helper passes focused checks and both independent Chromium tickets',
  { skip: !process.env.TICKETTEST_BROWSER },
  async (t) => {
    const root = workspace(t, process.cwd())
    const { site } = await import(pathToFileURL(resolve('.plan/example/support/site.mjs')).href)
    const server = site().listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      server.close()
    })
    const job = workshop(root)
    job.run = browserChecks(t, root, 'http://127.0.0.1:' + server.address().port)
    const result = await stage(job, patch)
    assert.deepEqual(result.specs, specs)
    assert.equal(result.all, false)
  },
)

test(
  'Chromium discovery supplies a missing action, both callers and a focused reuse check',
  { skip: !process.env.TICKETTEST_BROWSER },
  async (t) => {
    const root = workspace(t, process.cwd())
    const server = createServer((_, res) => {
      res.setHeader('x-build-id', 'discovered-build')
      res.setHeader('content-type', 'text/html')
      res.end(
        `<label>Title<input></label><button onclick="document.querySelector('h1').textContent='Results for '+document.querySelector('input').value">Search</button><h1></h1>`,
      )
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      server.close()
    })
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const baseURL = 'http://127.0.0.1:' + address.port
    mkdirSync(join(root, 'testing'))
    writeFileSync(
      join(root, 'testing/project.json'),
      JSON.stringify({
        version: 1,
        app: 'library',
        publish: 'local-only',
        projects: ['chromium'],
        targets: { test: { baseURL } },
      }),
    )
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const contract = approved('public', 42, 'ui')
    const [result] = await discover({
      root,
      browser,
      contract,
      target: new ApplicationTarget(root, 'test'),
      plans: [
        {
          app: 'library',
          suite: 'books',
          role: 'public',
          project: 'chromium',
          claim: contract.coverage[0]!.claim,
          routes: ['/'],
          controls: [
            { frame: [], role: 'textbox', name: 'Title', fill: 'query' },
            { frame: [], role: 'button', name: 'Search', click: true },
          ],
          handles: new Map([['query', 'Atlas']]),
          goal: { frame: [], role: 'heading', name: 'Results for Atlas' },
          recording: [
            { op: 'fill-from-handle', element: 'e0', handle: 'query' },
            { op: 'click', element: 'e1' },
          ],
        },
      ],
    })
    assert.ok(result && 'entry' in result)
    assert.equal(result.gap, null)
    const { actions, observations, scope } = result.entry
    assert.ok(scope.build)
    const job = workshop(root)
    job.request = { ...request, ...result.hints.binding, build: scope.build, effects: [] }
    job.locators = []
    job.routes = []
    for (const [i, action] of actions.entries()) {
      if (action.op === 'navigate') job.routes.push(action.route)
      if (action.op === 'click' || action.op === 'fill-from-handle') {
        const locator = observations[i]?.locator
        assert.ok(locator)
        job.locators.push({ locator, operation: action.op === 'click' ? 'click' : 'fill' })
      }
    }
    const titles = ['Atlas', 'C++ & Me']
    job.suite = {
      specs,
      files: new Map(
        specs.map((file, i) => [
          file,
          `
    import {test,expect} from '@playwright/test'
    import {search} from '../support/library'
    test('literal title',async({page})=>{
      await search(page,'${titles[i]}')
      await expect(page.getByRole('heading')).toHaveText('Results for ${titles[i]}')
    })`,
        ]),
      ),
    }
    const selection = await resolveCapability(job.request, job.suite.files, [], async () => assert.fail())
    assert.equal(selection.decision, 'author')
    job.run = browserChecks(t, root, baseURL)
    const draft = await stage(job, patch)
    assert.deepEqual(draft.specs, specs)
    assert.equal(draft.descriptor.build, 'discovered-build')
    const reuse = await resolveCapability(job.request, draft.files, [draft.descriptor], async () =>
      job.run({ kind: 'positive' }, draft.files, draft.patch),
    )
    assert.equal(reuse.decision, 'reuse')
  },
)
