import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { run } from '@tickettest/platform'
import { ApplicationTarget, compareBuilds, loadProfile, type DataAdapter, type FixtureFactory } from '@tickettest/targets'

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'app profile '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('init previews both files, refuses conflicts and leaves existing fixtures alone', async t => {
  const cwd = workspace(t)
  const init = (...args: string[]) => run(resolve('packages/cli/tickettest.mjs'),
    ['init', '--target', 'https://example.test/start', ...args], { cwd })
  assert.match((await init('--dry-run', '--session')).stdout.text, /tests\/support\/session.ts/)
  assert.ok(!existsSync(join(cwd, 'testing')))
  assert.equal((await init('--session')).code, 0)
  const fixture = join(cwd, 'tests/support/session.ts')
  writeFileSync(fixture, 'existing')
  assert.equal((await init('--name', 'changed', '--session')).code, 2)
  assert.equal(loadProfile(cwd).app, 'example.test')
  assert.equal((await init('--name', 'changed', '--force')).code, 0)
  assert.equal(loadProfile(cwd).app, 'changed')
  assert.equal(readFileSync(fixture, 'utf8'), 'existing')
})

async function setup(t: TestContext) {
  const root = workspace(t)
  const server = createServer((req, res) => {
    if (req.url === '/built') res.setHeader('x-build-id', 'build-42')
    if (req.url === '/bad') res.statusCode = 503
    res.end('ok')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close() })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const baseURL = 'http://127.0.0.1:' + address.port
  mkdirSync(join(root, 'testing'))
  writeFileSync(join(root, 'app.mjs'), '')
  const configure = (config = {}) => writeFileSync(join(root, 'testing/project.json'), JSON.stringify({
    version: 1, app: 'demo', roles: ['one', 'two'], projects: ['desktop'], aliases: { chrome: 'desktop' },
    targets: { preview: { baseURL, ...config } }, publish: 'local-only',
  }))
  configure()
  return { root, configure, baseURL }
}

test('URL-only control, unknown builds, aliases, constraints and allowed origins', async t => {
  const { root, configure, baseURL } = await setup(t)
  const target = new ApplicationTarget(root, 'preview')
  const a = await target.verify({ projects: ['chrome'] })
  assert.deepEqual(a.projects, ['desktop'])
  assert.equal(a.build, null)
  assert.equal(compareBuilds(a, a), 'unknown')
  const lease = target.lease('read', 0, 1)
  await target.provision({}, lease)
  assert.ok((await target.release(lease)).clean)
  await assert.rejects(target.verify({ records: ['item'] }), /Disposable/)
  await assert.rejects(target.verify({ projects: ['missing'] }), /project/)
  await assert.rejects(target.verify({ capabilities: ['seed'] }), /capability/)
  configure({ baseURL: baseURL + '/built', control: '/' })
  const b = await new ApplicationTarget(root, 'preview').verify()
  assert.equal(b.build, 'build-42')
  assert.equal(compareBuilds(a, b), 'unknown')
  configure({ control: '/bad' })
  await assert.rejects(new ApplicationTarget(root, 'preview').verify(), /control/)
  configure({ control: 'https://elsewhere.test/' })
  assert.throws(() => loadProfile(root), /Disallowed/)
  configure({ mode: 'isolated-writes', tenant: 'x', fixtureModule: 'app.mjs' })
  assert.throws(() => loadProfile(root))
})

async function writable(t: TestContext) {
  const { root, configure } = await setup(t)
  configure({ mode: 'isolated-writes', disposable: true, tenant: 'alpha', fixtureModule: './app.mjs', maxWorkers: 2 })
  writeFileSync(join(root, 'testing/identities.local.json'), JSON.stringify({
    version: 1, targets: { preview: { one: { account: 'A' }, two: { account: 'B' } } },
  }))
  const records = new Map<string, string>()
  const removed: string[] = []
  const data: DataAdapter = {
    async create({ id, lease }) { records.set(id, lease) },
    async lookup({ id, lease }) {
      return !records.has(id) ? 'absent' : records.get(id) === lease ? 'owned' : 'foreign'
    },
    async deleteOwned({ id, lease }) {
      removed.push(id)
      assert.equal(records.get(id), lease)
      records.delete(id)
    },
  }
  const actual: { tenant?: string, expires?: number, role?: string, account?: string } = {}
  let logins = 0
  const factory: FixtureFactory = ({ identity, tenant, role }) => ({
    async login() { logins++; return 'private-token' },
    async identify() { return { account: identity.account, tenant, role, expires: Date.now() + 60000, ...actual } },
    data,
  })
  const target = new ApplicationTarget(root, 'preview', factory)
  await target.verify({ role: 'one' })
  const issue = (role = 'one') => target.lease('run', role === 'one' ? 0 : 1, 1, role)
  return { target, issue, records, removed, actual, data, root, factory, logins: () => logins }
}

test('unsupported roles, wrong identities and stale sessions cannot mutate', async t => {
  const { target, issue, records, actual, logins } = await writable(t)
  const plan = { role: 'one', records: ['item'] }
  await assert.rejects(target.provision({ ...plan, role: 'admin' }, issue('admin')), /role/)
  await assert.rejects(target.provision(plan, { ...issue(), tenant: 'other' }), /lease/)
  assert.equal(logins(), 0)
  for (const mismatch of [{ tenant: 'other' }, { role: 'two' }, { account: 'B' }, { expires: 0 }]) {
    Object.assign(actual, mismatch)
    await assert.rejects(target.provision(plan, issue()), /reauthenticate/)
    for (const key of Object.keys(actual)) Reflect.deleteProperty(actual, key)
  }
  assert.equal(logins(), 4)
  assert.equal(records.size, 0)
})

test('parallel leases isolate records and repeated reverse cleanup preserves foreign data', async t => {
  const { target, issue, records, removed } = await writable(t)
  const a = issue(), b = issue('two')
  const [first, second] = await Promise.all([a, b].map(lease =>
    target.provision({ role: lease.role!, records: ['parent', 'child'] }, lease)))
  assert.equal(records.size, 4)
  assert.equal(new Set([...first!.records, ...second!.records]).size, 4)
  await assert.rejects(target.release({ ...a, attempt: 2 }), /lease/)
  await target.release(a)
  await target.release(a)
  assert.deepEqual(removed, first!.records.reverse())
  records.set(second!.records[0]!, 'foreign')
  await target.release(b)
  await target.release(b)
  assert.deepEqual([...records.values()], ['foreign'])
})

test('lost create responses reconcile once, cancellation unwinds and cleanup failure fences reuse', async t => {
  const { target, issue, data, records, root, factory } = await writable(t)
  const controller = new AbortController()
  const plan = { role: 'one', records: ['item'] }
  let calls = 0
  data.create = async ({ id, lease }) => {
    records.set(id, lease)
    if (++calls === 1) controller.abort()
    throw new Error('private-token')
  }
  await assert.rejects(target.provision(plan, issue(), controller.signal), /cancelled/)
  assert.equal(records.size, 0)
  const lease = issue()
  await target.provision(plan, lease)
  assert.equal(calls, 2)
  const remove = data.deleteOwned
  data.deleteOwned = async () => {}
  assert.equal((await target.release(lease)).clean, false)
  const next = new ApplicationTarget(root, 'preview', factory)
  await next.verify(plan)
  await assert.rejects(next.provision(plan, next.lease('again', 0, 1, 'one')), /account/)
  assert.equal(calls, 2)
  data.deleteOwned = remove
  assert.ok((await next.recover('one')).clean)
  assert.equal(records.size, 0)
  const fresh = next.lease('again', 0, 2, 'one')
  await next.provision(plan, fresh)
  assert.ok((await next.release(fresh)).clean)
  assert.ok(!readFileSync(join(root, '.tickettest/targets.sqlite')).includes('private-token'))
})

test('a create collision never deletes an existing record and unknown outcomes quarantine the account', async t => {
  const { target, issue, data, records, removed } = await writable(t)
  const plan = { role: 'one', records: ['item'] }
  data.create = async ({ id }) => {
    records.set(id, 'pre-existing')
    throw new Error('duplicate')
  }
  await assert.rejects(target.provision(plan, issue()))
  assert.equal(records.size, 1)
  assert.deepEqual(removed, [])
  const lookup = data.lookup
  data.lookup = async () => 'unknown'
  const lease = issue()
  await assert.rejects(target.provision(plan, lease), /Cleanup incomplete/)
  assert.equal((await target.release(lease)).clean, false)
  data.lookup = lookup
  assert.ok((await target.release(lease)).clean)
  assert.deepEqual(removed, [])
})
