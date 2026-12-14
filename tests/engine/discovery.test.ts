import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { chromium } from '@playwright/test'
import { ScoutAction, TargetConfig, type AnalystFinding, type RedactedJob } from '@tickettest/contracts'
import { source, seal, evidence } from '@tickettest/trackers'
import { ApplicationTarget } from '@tickettest/targets'
import { reconcile } from '@tickettest/intelligence'
import { Broker, FakeSession } from '@tickettest/sessions'
import { discover, inventory, type Plan, type Source } from '@tickettest/discovery'

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'discovery-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  return root
}
const binding = { app: 'library', role: 'reader', suite: 'qa' }
const secret = 'PRIVATE_MARKER'
function collection(root: string): Source {
  writeFileSync(
    join(root, 'check.bru'),
    `get {
  url: {{baseUrl}}/migration?from=${secret}
}
headers {
  Authorization: Bearer ${secret}
}
script:pre-request {
  throw new Error("${secret}")
}`,
  )
  return { ...binding, root, paths: ['check.bru'] }
}

test('Case 5 inventory uses only approved paths and keeps seed edit constraints', (t) => {
  const root = workspace(t)
  const target = TargetConfig.parse({ baseURL: 'https://local.test', capabilities: ['seed'] })
  const input = collection(root)
  writeFileSync(
    join(root, 'checks.ts'),
    `throw Error('${secret}')
  export function seed() {}
  await request.get('/migration')
  await page.goto('/search')
  page.getByRole('button')`,
  )
  writeFileSync(join(root, 'foreign.bru'), 'get {\nurl: https://foreign.test/migration\n}')
  writeFileSync(
    join(root, 'spec.json'),
    JSON.stringify({ openapi: '3.1', paths: { '/books/{id}': { get: {} } } }),
  )
  symlinkSync(tmpdir(), join(root, 'escape'), 'junction')
  const qa: Source = {
    ...binding,
    root,
    paths: ['checks.ts', 'missing', 'escape/a.ts', 'foreign.bru', 'spec.json'],
    seeds: [
      {
        file: 'checks.ts',
        helper: 'seed',
        state: 'screen4',
        view: ['screen2'],
        edit: ['screen4'],
        locks: ['screen2'],
        cleanup: 'deleteOwned',
      },
    ],
  }
  const without = inventory(binding, target, [qa])
  const withCollection = inventory(binding, target, [qa, input])
  assert.deepEqual(
    without.requests.map((r) => r.route),
    ['/migration', '/books/:id'],
  )
  assert.deepEqual(withCollection.requests.at(-1)?.params, ['from'])
  assert.equal(withCollection.requests.at(-1)?.route, '/migration')
  assert.deepEqual(
    without.files.map((f) => f.status),
    ['available', 'absent', 'inaccessible', 'unsupported', 'available'],
  )
  assert.deepEqual(without.seeds, qa.seeds)
  assert.deepEqual(without.routes, ['https://local.test/search'])
  assert.ok(without.conventions.includes('getByRole'))
  assert.ok(!JSON.stringify(withCollection).includes(secret))
  for (const changed of [{ app: 'other' }, { role: 'other' }, { suite: 'other' }])
    assert.deepEqual(inventory({ ...binding, ...changed }, target, [qa, input]).files, [])
  for (const action of [
    { op: 'evaluate' },
    { op: 'click', element: 'e0', code: 'x' },
    { op: 'fill-from-handle', element: 'e0', handle: 'query', value: secret },
  ])
    assert.ok(!ScoutAction.safeParse(action).success)
})

function approved(actor: string, number: number, observable: 'ui' | 'request') {
  const ref = source({
    provider: 'github',
    host: 'github.com',
    scope: 'library',
    sourceId: String(number),
    number,
    alias: 'acme/library',
  })
  const text = observable === 'ui' ? 'Results appear' : 'Responds with 204'
  const s = seal({
    schema: 1,
    ref,
    aliases: [ref.alias],
    title: 'Check',
    captured: '2026-12-12T00:00:00Z',
    kind: 'story',
    state: 'open',
    fields: {},
    tags: [],
    extensions: {},
    gaps: [],
    evidence: [evidence({ id: 'body', anchor: 'body', url: ref.url, kind: 'report', text, author: '7' })],
  })
  const finding: AnalystFinding = {
    actor,
    action: 'search',
    observed: null,
    priority: 'normal',
    preconditions: [],
    outcomes: [
      { key: 'result', expectation: text, negative: false, excluded: [], coverage: 'required', observable },
    ],
  }
  const analysis = {
    ticket: ref.canonical,
    revision: s.revision,
    questions: [],
    findings: [{ ...finding, sources: ['body'] }],
  }
  const policy = { projects: ['chromium'], criteria: ['body'], verifiedOwners: ['7'] }
  const scope = reconcile(s, analysis, policy).claims[0]!.scope
  return reconcile(s, analysis, policy, undefined, [
    { scope, owner: '7', source: 'body', answer: text, observable },
  ])
}

const browserTest = { skip: process.env.TICKETTEST_BROWSER !== '1' }
test('leased search, cache revalidation, isolation and Case 5 requests', browserTest, async (t) => {
  const root = workspace(t)
  const seen: string[] = []
  let build = 'v1'
  const owned = new Set<string>()
  let deleted = 0
  const server = createServer((req, res) => {
    res.setHeader('x-build-id', build)
    res.setHeader('content-type', 'text/html')
    seen.push(req.method + ' ' + req.url)
    switch (req.url) {
      case '/search':
        return res.end('<iframe title="Books" src="/form"></iframe>')
      case '/form':
        return res.end(
          `<input aria-label="Query"><button onclick="document.body.innerHTML='<h1>Results</h1>'">Search</button>${secret}`,
        )
      case '/read':
        return res.end(
          `<button onclick="fetch('/migration').then(()=>document.body.innerHTML='<h1>Results</h1>')">Search</button>`,
        )
      case '/switch':
        return res.writeHead(200, { 'set-cookie': 'switched=true' }).end('<button>Search</button>')
      case '/scoped':
        return res.end(
          `<section aria-label="Books"><button onclick="this.outerHTML='<h1>Results</h1>'">Search</button></section><button>Search</button>`,
        )
      case '/two':
        return res.end('<button>Search</button><button>Search</button>')
      case '/canvas':
        return res.end('<canvas></canvas>')
      case '/redirect':
        return res.writeHead(302, { location: 'http://localhost:' + port + '/foreign' }).end()
      case '/file':
        return res.writeHead(200, { 'content-disposition': 'attachment' }).end(secret)
      case '/post':
        return res.end('<form method="post" action="/danger"><button>Search</button></form>')
      case '/migration':
        return res.writeHead(204).end()
      default:
        return res.end('home')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const port = address.port
  const baseURL = 'http://127.0.0.1:' + port
  mkdirSync(join(root, 'testing'))
  writeFileSync(join(root, 'fixture.js'), '')
  writeFileSync(
    join(root, 'testing/project.json'),
    JSON.stringify({
      version: 1,
      app: 'library',
      publish: 'local-only',
      roles: ['reader', 'editor'],
      projects: ['chromium'],
      targets: {
        test: {
          baseURL,
          mode: 'isolated-writes',
          disposable: true,
          tenant: 'books',
          fixtureModule: 'fixture.js',
        },
      },
    }),
  )
  writeFileSync(
    join(root, 'testing/identities.local.json'),
    JSON.stringify({ version: 1, targets: { test: { reader: { account: 'r' }, editor: { account: 'e' } } } }),
  )
  const target = new ApplicationTarget(root, 'test', ({ identity, role, tenant }) => ({
    async login() {
      return { cookies: [], origins: [] }
    },
    async identify(state) {
      const switched = (state as { cookies: { name: string }[] }).cookies.some((c) => c.name === 'switched')
      return {
        account: identity.account,
        role: switched ? 'admin' : role,
        tenant,
        expires: Date.now() + 60000,
      }
    },
    data: {
      async create({ id }) {
        owned.add(id)
      },
      async lookup({ id }) {
        return owned.has(id) ? 'owned' : 'absent'
      },
      async deleteOwned({ id }) {
        assert.ok(owned.delete(id))
        deleted++
      },
    },
  }))
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const jobs: RedactedJob[] = []
  class Scout extends FakeSession {
    override async propose(job: RedactedJob, signal: AbortSignal) {
      jobs.push(job)
      const proposal = await super.propose(job, signal)
      proposal.findings = [
        {
          citations: ['state'],
          text: JSON.stringify(
            jobs.length % 2
              ? { op: 'fill-from-handle', element: 'e0', handle: 'query' }
              : { op: 'click', element: 'e1' },
          ),
        },
      ]
      return proposal
    }
  }
  const scout = new Broker(root, { scout: new Scout() })
  const frame = ['Books']
  const search: Plan = {
    ...binding,
    claim: '',
    project: 'chromium',
    routes: ['/search', '/form'],
    controls: [
      { frame, role: 'textbox', name: 'Query', fill: 'query' },
      { frame, role: 'button', name: 'Search', click: true },
    ],
    handles: new Map([['query', secret]]),
    goal: { frame, role: 'heading', name: 'Results' },
  }
  let number = 0
  async function run(plan: Plan, sources: Source[] = [], budget = 40) {
    const contract = approved(plan.role, ++number, plan.goal ? 'ui' : 'request')
    const [result] = await discover({
      root,
      target,
      browser,
      contract,
      scout,
      sources,
      budget,
      plans: [{ ...plan, claim: contract.coverage[0]!.claim }],
    })
    assert.ok(result && 'entry' in result, JSON.stringify(result))
    return result
  }
  const first = await run(search)
  assert.equal(first.gap, null)
  assert.deepEqual(first.entry.observations.at(-1)?.frame, frame)
  assert.equal(jobs.length, 2)
  assert.equal((await run(search)).gap, null)
  assert.equal(jobs.length, 2)
  assert.equal(seen.filter((s) => s === 'GET /form').length, 2)
  assert.equal((await run({ ...search, role: 'editor' })).gap, null)
  assert.equal(jobs.length, 4)
  build = 'v2'
  assert.equal((await run(search)).gap, null)
  assert.equal(jobs.length, 6)
  const single: Plan = {
    ...search,
    goal: { ...search.goal!, frame: [] },
    controls: [{ frame: [], role: 'button', name: 'Search', click: true }],
  }
  for (const [path, reason] of [
    ['/switch', 'Role'],
    ['/two', 'Ambiguous'],
    ['/canvas', 'canvas'],
    ['/redirect', 'Redirect'],
    ['/file', 'Download'],
    ['/post', 'Unapproved'],
  ] as const) {
    const result = await run({ ...single, routes: [path], recording: [{ op: 'click', element: 'e0' }] })
    assert.match(result.gap ?? '', new RegExp(reason))
  }
  const scoped = await run({
    ...single,
    routes: ['/scoped'],
    controls: [{ ...single.controls[0]!, scope: { role: 'region', name: 'Books' } }],
    recording: [{ op: 'click', element: 'e0' }],
  })
  assert.equal(scoped.gap, null)
  assert.equal(scoped.entry.observations[1]?.locator?.scope?.name, 'Books')
  writeFileSync(
    join(root, 'existing.ts'),
    `export async function search(page, value) {
    await page.goto('/form')
    await page.getByRole('textbox', { name:'Query' }).fill(value)
    await page.getByRole('button', { name:'Search' }).click()
  }`,
  )
  const deterministic = await run(
    { ...single, routes: ['/form'], controls: search.controls.map((c) => ({ ...c, frame: [] })) },
    [{ ...binding, root, paths: ['existing.ts'] }],
  )
  assert.equal(deterministic.gap, null)
  assert.equal(jobs.length, 6)
  assert.match(
    (await run({ ...single, routes: ['/'], recording: [{ op: 'inspect' }] })).gap ?? '',
    /Repeated/,
  )
  assert.match(
    (await run({ ...single, routes: ['/'], recording: [{ op: 'navigate', route: '/danger' }] })).gap ?? '',
    /Unapproved/,
  )
  assert.match((await run(search, [], 1)).gap ?? '', /budget/)
  const api: Plan = {
    ...binding,
    project: 'chromium',
    claim: '',
    controls: [],
    routes: [],
    request: { route: '/migration', method: 'GET' },
  }
  for (const sources of [[], [collection(root)]]) {
    const result = await run(api, sources)
    assert.equal(result.entry.observations[0]?.request?.status, 204)
    assert.equal(result.hints.requests.length, sources.length)
  }
  const pending = await run({
    ...api,
    request: { method: 'GET', route: '/pending', until: 204, attempts: 2 },
  })
  assert.match(pending.gap ?? '', /unconfirmed/)
  assert.equal(pending.entry.observations.length, 2)
  assert.match((await run({ ...api, request: { method: 'POST', route: '/danger' } })).gap ?? '', /Write/)
  assert.match((await run({ ...api, request: { method: 'GET', route: '/redirect' } })).gap ?? '', /Redirect/)
  const write = { method: 'PATCH' as const, route: '/books/:record' }
  const combined = await run({
    ...search,
    record: 'book',
    write,
    request: write,
    recording: [
      { op: 'fill-from-handle', element: 'e0', handle: 'query' },
      { op: 'click', element: 'e1' },
    ],
  })
  assert.equal(combined.gap, null)
  assert.equal(combined.entry.observations.at(-1)?.route, '/books/:record')
  assert.equal(deleted, 1)
  assert.equal(owned.size, 0)
  assert.equal(seen.filter((s) => s.startsWith('PATCH /books/')).length, 1)
  const prior = seen.length
  await assert.rejects(
    discover({ root, target, browser, contract: approved('reader', 100, 'ui'), plans: [search] }),
    /Approved claim/,
  )
  assert.equal(seen.length, prior)
  assert.ok(!seen.some((s) => s.includes('danger') || s.includes('foreign')))
  assert.equal(seen.filter((s) => s === 'GET /migration').length, 2)
  const observed = await run({
    ...single,
    routes: ['/read', '/migration'],
    recording: [{ op: 'click', element: 'e0' }],
  })
  assert.equal(observed.gap, null)
  assert.deepEqual(observed.network, [{ route: '/migration', method: 'GET', status: 204 }])
  assert.ok(!JSON.stringify(jobs).includes(secret))
  const dir = join(root, '.tickettest/discovery')
  for (const file of readdirSync(dir)) assert.ok(!readFileSync(join(dir, file), 'utf8').includes(secret))
})
