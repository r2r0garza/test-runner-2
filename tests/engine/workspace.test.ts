import assert from 'node:assert/strict'
import { once } from 'node:events'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { catalog, connection, selectApp } from '@tickettest/cli/workspace'
import { Connections } from '@tickettest/contracts'
import { Coordinator, Journal } from '@tickettest/core'
import { run } from '@tickettest/platform'
import { Broker, ManualSession } from '@tickettest/sessions'
import { ApplicationTarget, resolveURL } from '@tickettest/targets'
import { exportFile, seal, source } from '@tickettest/trackers'

const cli = resolve('packages/cli/tickettest.mjs')
const ref = source({
  provider: 'github',
  host: 'github.com',
  scope: 'shop',
  sourceId: '17',
  alias: 'orange/a-web',
  number: 17,
})
const snapshot = seal({
  schema: 1,
  ref,
  aliases: [ref.alias],
  title: 'Cancel',
  kind: 'story',
  state: 'open',
  captured: '2026-12-12T00:00:00Z',
  tags: [],
  fields: {},
  extensions: {},
  gaps: [],
  evidence: [],
})
function workspace(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'orange-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  cpSync('.plan/team-orange', cwd, { recursive: true })
  for (const id of ['a', 'b', 'c']) mkdirSync(join(cwd, 'suites', id, 'testing'), { recursive: true })
  writeFileSync(join(cwd, 'ticket.json'), exportFile([snapshot]))
  const file = (id: string) => join(cwd, 'testing/apps/app-' + id + '.json')
  const read = (id: string) => JSON.parse(readFileSync(file(id), 'utf8'))
  const put = (id: string, value: unknown) => writeFileSync(file(id), JSON.stringify(value))
  return { cwd, read, put, invoke: (...args: string[]) => run(cli, args, { cwd, timeoutMs: 65000 }) }
}

test('one CLI, three profiles, separate obligations, budgets and manual inboxes', async (t) => {
  const { cwd, invoke, put, read } = workspace(t)
  put('disabled', { invalid: true })
  const apps = catalog(cwd)
  assert.deepEqual(
    apps.map((a) => Object.keys(a.repositories).length),
    [2, 4, 1],
  )
  const a = apps[0]!
  assert.ok(Object.isFrozen(a.profile.targets.dev))
  for (const env of ['dev', 'test', 'stage', 'prod']) {
    const prefix = env === 'prod' ? '' : env + '.'
    assert.equal(resolveURL(a.profile.targets[env]!).url, 'https://' + prefix + 'a.example.test/')
  }
  const input = ['--file', 'ticket.json']
  for (const args of [
    [],
    ['--app', 'unknown'],
    ['--app', 'app-a', '--app', 'app-b'],
    ['suites/a'],
    ['suites/b', '--app', 'app-a'],
  ])
    assert.equal((await invoke('import', ...args, ...input)).code, 2)
  assert.equal((await invoke('replay', '--app', 'app-a', '--trusted-local', 'test.spec.ts')).code, 2)
  assert.ok(apps.every((c) => !existsSync(join(c.root, '.tickettest'))))
  const handles: { id: string; path: string }[] = []
  for (const { root, profile } of apps) {
    const selection = ['--app', profile.app]
    assert.equal((await invoke('doctor', ...selection)).code, 0)
    const result = await invoke('import', ...selection, ...input)
    assert.equal(result.code, 0, result.stderr.text)
    const [{ id, path }] = JSON.parse(result.stdout.text).results
    if (handles.length) {
      const journal = new Journal(root)
      try {
        assert.throws(() => new Coordinator(journal, {}).resume(handles[0]!.id, 'local'))
      } finally {
        journal.close()
      }
      assert.equal(path, handles[0]!.path)
    }
    handles.push({ id, path })
    const broker = new Broker(root, { analyst: new ManualSession(root) })
    await assert.rejects(
      broker.propose({
        role: 'analyst',
        ticket: ref.canonical,
        sources: new Map([['ticket', 'same']]),
        allowedInputs: ['ticket'],
      }),
      /awaiting_manual/,
    )
    assert.ok(existsSync(join(root, '.tickettest/inbox')))
  }
  assert.equal(new Set(handles.map((h) => h.id)).size, 3)
  const c = read('c')
  delete c.repositories
  delete c.routing
  put('c', c)
  assert.equal((await invoke('refresh', '--app', 'app-c', ...input)).code, 0)
  assert.deepEqual(selectApp(cwd, 'app-c').repositories, {})
})

test('invalid catalogs and unauthorized connections fail at selection', (t) => {
  const { cwd, read, put } = workspace(t)
  const a = read('a')
  for (const change of [
    { app: 'app-b' },
    { suite: '../outside' },
    { suite: 'suites/b' },
    { suite: 'suites/b/testing' },
    { token: 'private' },
    { repositories: { web: { path: '/private' } } },
    { routing: { ado: { profile: 'orange', tags: { bad: 'missing' } } } },
    { targets: { prod: { baseURL: 'https://user:secret@invalid.test' } } },
    { targets: { prod: { baseURL: 'https://a.test', allowedOrigins: ['https://b.test'] } } },
  ]) {
    put('a', { ...a, ...change })
    assert.throws(() => catalog(cwd))
  }
  put('a', a)
  const app = selectApp(cwd, 'app-a')
  const profile = { provider: 'github', principal: '42', repository: 'orange/a-web' }
  writeFileSync(
    join(cwd, 'testing/trackers.local.json'),
    JSON.stringify({
      version: 1,
      profiles: { 'orange-github': [profile, { ...profile, repository: 'orange/b-api' }] },
    }),
  )
  assert.equal(connection(app, 'orange-github', ref.url).provider, 'github')
  assert.throws(() => connection(app, 'orange-github', 'https://github.com/orange/a-api/issues/3'))
  if (process.platform !== 'win32') {
    symlinkSync(app.root, join(cwd, 'alias'))
    put('a', { ...a, suite: 'alias' })
    assert.throws(() => catalog(cwd))
    put('a', a)
  }
  writeFileSync(join(app.root, 'testing/project.json'), '{}')
  assert.throws(() => catalog(cwd))
})

test('team replay selects exact deployments and fences shared accounts across suites', async (t) => {
  const { cwd, read, put, invoke } = workspace(t)
  const server = createServer((req, res) => {
    res.setHeader('x-build-id', req.url!)
    res.end()
  }).listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  for (const id of ['a', 'b', 'c']) {
    const app = read(id)
    const root = join(cwd, app.suite)
    const baseURL = 'http://127.0.0.1:' + address.port + '/' + id
    app.roles = ['buyer']
    app.targets.test.baseURL = baseURL
    app.targets.dev = {
      baseURL,
      mode: 'isolated-writes',
      tenant: 'orange',
      disposable: true,
      fixtureModule: 'adapter.js',
    }
    put(id, app)
    writeFileSync(join(root, 'adapter.js'), '')
    writeFileSync(
      join(root, 'testing/identities.local.json'),
      JSON.stringify({ version: 1, targets: { dev: { buyer: { account: 'shared' } } } }),
    )
    for (const file of ['package.json', 'package-lock.json'])
      cpSync(join('.plan/example', file), join(root, file))
    const install = await run(
      process.execPath,
      [process.env.npm_execpath!, 'ci', '--offline', '--no-audit', '--ignore-scripts'],
      { cwd: root },
    )
    assert.equal(install.code, 0, install.stderr.text)
    writeFileSync(join(root, 'playwright.config.ts'), "export default { projects: [{ name: 'chromium' }] }")
    mkdirSync(join(root, 'tests'))
    writeFileSync(
      join(root, 'tests/same.spec.ts'),
      "import { test, expect } from '@playwright/test'; test('same', () => expect(process.env.DEMO_URL).toBe('" +
        baseURL +
        "'))",
    )
    const result = await invoke(
      'replay',
      '--app',
      app.app,
      '--trusted-local',
      '--against',
      'test',
      '--project=chromium',
      ...(id === 'c' ? [] : ['tests/same.spec.ts']),
    )
    assert.equal(result.code, 0, result.stdout.text + result.stderr.text)
    assert.equal(JSON.parse(result.stdout.text).build, '/' + id)
  }
  const [a, b] = await Promise.all(
    catalog(cwd)
      .slice(0, 2)
      .map(async (context) => {
        const target = new ApplicationTarget(
          context.root,
          'dev',
          () => ({
            async login() {
              return {}
            },
            async identify() {
              return { tenant: 'orange', role: 'buyer', account: 'shared', expires: Date.now() + 60000 }
            },
          }),
          context,
        )
        await target.verify({ role: 'buyer' })
        return { target, lease: target.lease('run', 0, 1, 'buyer') }
      }),
  )
  await a!.target.provision({ role: 'buyer' }, a!.lease)
  await assert.rejects(b!.target.provision({ role: 'buyer' }, b!.lease))
  assert.ok((await a!.target.release(a!.lease)).clean)
})

test('offline work validates scope, merges tag hints and preserves original obligations on retag', async (t) => {
  const { cwd, read, put, invoke } = workspace(t)
  const github = { provider: 'github', repository: ref.alias, principal: '42' }
  const ado = { provider: 'ado', organization: 'orange', project: 'Shop', tenant: 'company', principal: '42' }
  const profiles = { 'orange-github': [github], 'orange-ado': [ado] }
  const privateFile = join(cwd, 'testing/trackers.local.json')
  writeFileSync(privateFile, JSON.stringify({ version: 1, profiles }))
  const item = source({
    provider: 'ado',
    host: 'dev.azure.com',
    scope: 'Shop',
    sourceId: '17',
    alias: 'orange/Shop',
    number: 17,
  })
  const route = async (tags: string[], ...args: string[]) => {
    const ticket = seal({
      ...snapshot,
      ref: item,
      aliases: [item.alias],
      tags,
      fields: { area: 'Orange\\App C' },
    })
    writeFileSync(join(cwd, 'ado.json'), exportFile([ticket]))
    const result = await invoke('work', '--file', 'ado.json', ...args)
    assert.equal(result.code, args.includes('--preview') ? 0 : 3, result.stderr.text)
    return JSON.parse(result.stdout.text)
  }
  const tags = ['APP-A-FRONTEND', 'app-a-backend', 'app-b-payments']
  const preview = await route(tags, '--preview')
  assert.deepEqual(
    preview.destinations.map((d: any) => d.hints),
    [['a-web', 'a-api'], ['b-api']],
  )
  assert.deepEqual(
    (await route(tags, '--preview', '--app', 'app-c')).destinations.map((d: any) => d.app),
    ['app-c'],
  )
  assert.equal((await route(['app-a-frontend-extra'], '--preview')).destinations[0].app, 'app-c')
  const gh = async (tags: string[]) => {
    writeFileSync(join(cwd, 'ticket.json'), exportFile([{ ...snapshot, tags }]))
    return invoke('work', '--file', 'ticket.json', '--preview')
  }
  assert.equal(JSON.parse((await gh(['app-b-payments'])).stdout.text).destinations[0].app, 'app-b')
  assert.equal(JSON.parse((await gh([])).stdout.text).destinations[0].app, 'app-a')
  const b = read('b')
  put('b', {
    ...b,
    routing: { ...b.routing, github: { ...b.routing.github, labels: { ' APP-A-FRONTEND ': null } } },
  })
  assert.equal((await gh([])).code, 2)
  put('b', { ...b, routing: { ...b.routing, ado: { ...b.routing.ado, areas: read('a').routing.ado.areas } } })
  assert.equal((await gh([])).code, 2)
  put('b', b)
  const a = read('a')
  put('a', { ...a, routing: { ...a.routing, github: { ...a.routing.github, defaults: ['a-web', 'a-web'] } } })
  assert.equal((await gh([])).code, 2)
  put('a', a)
  put('b', { ...b, routing: { ...b.routing, github: { ...b.routing.github, profile: 'other' } } })
  const other = { ...github, host: 'enterprise.example.test' }
  writeFileSync(privateFile, JSON.stringify({ version: 1, profiles: { ...profiles, other: [other] } }))
  assert.equal(JSON.parse((await gh(['app-b-payments'])).stdout.text).destinations[0].app, 'app-a')
  put('b', b)
  writeFileSync(privateFile, JSON.stringify({ version: 1, profiles: { ...profiles, other: [github] } }))
  assert.equal((await gh([])).code, 2)
  writeFileSync(privateFile, JSON.stringify({ version: 1, profiles }))
  assert.ok(catalog(cwd).every((c) => !existsSync(join(c.root, '.tickettest'))))
  const unavailable = seal({ ...snapshot, gaps: [{ resource: 'labels', reason: 'denied' }] })
  writeFileSync(join(cwd, 'ticket.json'), exportFile([unavailable]))
  const denied = await invoke('work', '--file', 'ticket.json')
  assert.equal(denied.code, 3)
  assert.match(denied.stderr.text, /metadata unavailable/)
  const unmapped = seal({ ...snapshot, ref: item, aliases: [item.alias] })
  writeFileSync(join(cwd, 'ticket.json'), exportFile([unmapped]))
  assert.equal((await invoke('work', '--file', 'ticket.json')).code, 3)
  assert.ok(catalog(cwd).every((c) => !existsSync(join(c.root, '.tickettest'))))
  writeFileSync(join(cwd, 'ticket.json'), exportFile([seal({ ...snapshot, title: 'Application: app-b' })]))
  const wrong = await invoke('work', '--app', 'app-a', '--file', 'ticket.json')
  assert.equal(wrong.code, 2)
  assert.equal(JSON.parse(wrong.stdout.text).owner, 'app-b')
  assert.ok(catalog(cwd).every((c) => !existsSync(join(c.root, '.tickettest'))))
  const first = (await route([tags[0]!])).results[0]
  const original = join(cwd, 'suites/a', first.path)
  mkdirSync(join(original, '..'), { recursive: true })
  writeFileSync(original, 'approved')
  assert.equal((await route([tags[0]!])).results[0].id, first.id)
  assert.ok((await route([tags[2]!], '--preview')).blocked)
  const retag = await route([tags[2]!], '--app', 'app-b')
  assert.deepEqual(retag.previous, ['app-a'])
  assert.ok(retag.review)
  assert.equal(retag.results[0].app, 'app-b')
  assert.equal(readFileSync(original, 'utf8'), 'approved')
  assert.ok(preview.blocked)
  const both = await route(tags, '--multi-app')
  assert.deepEqual(
    both.results.map((r: { id: string }) => r.id),
    [first.id, retag.results[0].id],
  )
})

test(
  'live routing of the four GitHub issues and five ADO stories',
  {
    skip: process.env.TICKETTEST_LIVE_ROUTING !== '1',
  },
  async (t) => {
    const { cwd, read, put, invoke } = workspace(t)
    const { profiles, issues, stories } = JSON.parse(readFileSync('testing/routing.local.json', 'utf8'))
    const config = Connections.parse({ version: 1, profiles })
    const [github] = config.profiles['orange-github']!
    const [ado] = config.profiles['orange-ado']!
    assert.ok(github?.provider === 'github' && ado?.provider === 'ado')
    assert.equal(issues.length, 4)
    assert.equal(stories.length, 5)
    for (const id of ['a', 'b', 'c']) {
      const app = read(id)
      app.routing.ado.areas = [ado.project + '\\App ' + id.toUpperCase()]
      if (id === 'a') app.repositories['a-web'].github = github.repository
      put(id, app)
    }
    writeFileSync(join(cwd, 'testing/trackers.local.json'), JSON.stringify(config), { mode: 0o600 })
    const a = { app: 'app-a', hints: ['a-web'] }
    const b = { app: 'app-b', hints: ['b-api'] }
    const c = { app: 'app-c', hints: [] }
    const cases = [
      {
        base: 'https://' + github.host + '/' + github.repository + '/issues/',
        ids: issues,
        expected: [[a], [b], [a, b], [a]],
      },
      {
        base:
          'https://' +
          ado.organization +
          '.visualstudio.com/' +
          encodeURIComponent(ado.project) +
          '/_workitems/edit/',
        ids: stories,
        expected: [[a], [b], [a, b], [c], [a]],
      },
    ]
    for (const { base, ids, expected } of cases) {
      for (const [i, destinations] of expected.entries()) {
        const id = ids[i]
        assert.ok(Number.isSafeInteger(id) && id > 0)
        const result = await invoke('work', base + id, ...(destinations.length > 1 ? ['--multi-app'] : []))
        assert.equal(result.code, 3, result.stderr.text)
        const { destinations: actual, results } = JSON.parse(result.stdout.text)
        assert.deepEqual(
          actual
            .map(({ app, hints }: typeof a) => ({ app, hints }))
            .sort((x: typeof a, y: typeof a) => x.app.localeCompare(y.app)),
          destinations,
        )
        assert.equal(new Set(results.map((r: { id: string }) => r.id)).size, destinations.length)
        t.diagnostic(JSON.stringify(actual))
      }
    }
  },
)

test('work probes only the explicitly selected target after routing and ticket validation', async (t) => {
  const { cwd, read, put, invoke } = workspace(t)
  let probes = 0
  const server = createServer((req, res) => {
    probes++
    res.setHeader('x-build-id', 'test-build-37')
    res.end()
  }).listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const app = read('a')
  app.targets.test.baseURL = 'http://127.0.0.1:' + address.port
  put('a', app)
  const { ticketFor, recorded } = await import('./analyst-evaluation.js')
  const { analystRequest } = await import('@tickettest/intelligence')
  const { project } = await import('@tickettest/sessions')
  const { snapshot: ticket } = ticketFor('clear')
  const root = selectApp(cwd, 'app-a').root
  const job = project(root, analystRequest(ticket))
  const inbox = join(root, '.tickettest/inbox', job.inputDigest)
  mkdirSync(inbox, { recursive: true })
  writeFileSync(
    join(inbox, 'proposal.json'),
    JSON.stringify(recorded(job, { action: 'sign out', results: ['Login screen appears'] }, 'ticket')),
  )
  writeFileSync(join(cwd, 'ticket.json'), exportFile([ticket]))
  const args = ['work', '--file', 'ticket.json', '--app', 'app-a', '--analyst', 'manual']
  assert.equal((await invoke(...args, '--against', 'unknown')).code, 2)
  assert.equal((await invoke(...args, '--against', 'test', '--preview')).code, 0)
  assert.equal((await invoke(...args)).code, 3)
  assert.equal(probes, 0)
  const result = await invoke(...args, '--against', 'test')
  assert.equal(result.code, 3, result.stderr.text)
  const resolution = JSON.parse(result.stdout.text).results[0].resolution
  assert.deepEqual(resolution.deployment, { target: 'test', build: 'test-build-37' })
  assert.equal(resolution.summary.length, 1)
  assert.equal(probes, 1)
})

test('ownership declarations block contradictory routes before suite reads and writes', async (t) => {
  const { cwd, invoke } = workspace(t)
  writeFileSync(
    join(cwd, 'testing/trackers.local.json'),
    JSON.stringify({
      version: 1,
      profiles: { 'orange-github': [{ provider: 'github', repository: ref.alias, principal: '42' }] },
    }),
  )
  async function check(description: string, ...args: string[]) {
    writeFileSync(
      join(cwd, 'ticket.json'),
      exportFile([
        seal({ ...snapshot, tags: ['app-a-frontend', 'app-b-payments'], fields: { description } }),
      ]),
    )
    const result = await invoke('work', '--file', 'ticket.json', ...args)
    return { code: result.code, ...JSON.parse(result.stdout.text) }
  }
  const mismatch = await check('See app-a for comparison.\nThis issue only affects APP-B.', '--multi-app')
  assert.equal(mismatch.code, 2)
  assert.equal(mismatch.owner, 'app-b')
  assert.deepEqual(mismatch.evidence, [{ id: 'fields.description', line: 2, app: 'app-b' }])
  assert.match(mismatch.recommendation, /app-b/)
  const conflict = await check('App: app-a\nApplication: app-b', '--app', 'app-a')
  assert.equal(conflict.code, 2)
  assert.equal(conflict.owner, undefined)
  assert.equal(conflict.evidence.length, 2)
  const incidental = await check('Compare with app-b.', '--app', 'app-a', '--preview')
  assert.equal(incidental.code, 0)
  assert.equal(incidental.blocked, undefined)
  assert.ok(catalog(cwd).every((c) => !existsSync(join(c.root, '.tickettest'))))
  assert.equal(existsSync(join(cwd, '.tickettest/routes')), false)
})
