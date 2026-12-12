import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { Stage, Inputs, type Checkpoint, type Status } from '@tickettest/contracts'
import { Coordinator, Journal, digest, type Handler } from '@tickettest/core'

const stages = Stage.options
const inputs = Inputs.parse({
  source: digest('s'),
  contract: digest('c'),
  helper: digest('h'),
  config: digest('f'),
  target: digest('t'),
  claims: { a: digest('a'), b: digest('b') },
})
const checkpoint = (data: string, status?: Partial<Status>): Checkpoint => ({
  version: 1,
  kind: 'checkpoint',
  data,
  status,
})
const fake: Handler = ({ lease }) => checkpoint(lease.stage)
const handlers = (handler: Handler = fake) => Object.fromEntries(stages.map((stage) => [stage, handler]))
function register(c: Coordinator, key = 'A', values = inputs) {
  return c.register({ version: 1, canonical: key }, 'tests/' + key + '.spec.ts', 'owner', values)
}
function temp(t: TestContext, journals: Journal[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'engine ñ '))
  t.after(() => {
    // Windows keeps database files locked until every connection is closed.
    for (const journal of journals) {
      if (journal.db.isOpen) journal.close()
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  return dir
}
function setup(t: TestContext) {
  const journals: Journal[] = []
  const root = temp(t, journals)
  let now = 100
  const open = () => {
    const j = new Journal(root, () => now)
    journals.push(j)
    return j
  }
  const j = open()
  const c = new Coordinator(j, handlers(), { ttl: 10 })
  const id = register(c)
  return { root, j, c, id, open, tick: (ms = 10) => (now += ms) }
}
function crash(root: string, id: string, when: string) {
  const worker = fileURLToPath(new URL('./worker.js', import.meta.url))
  const child = spawnSync(process.execPath, [worker, root, id, when], { timeout: 5000 })
  assert.ifError(child.error)
  if (process.platform !== 'win32') assert.equal(child.signal, 'SIGKILL', child.stderr.toString())
  else assert.notEqual(child.status, 0)
}

for (const when of ['before', 'after'])
  test('kill ' + when + ' every checkpoint and reopen', async (t) => {
    const { root, id, j, open, tick } = setup(t)
    j.close()
    for (const [index, stage] of stages.entries()) {
      crash(root, id, when)
      tick()
      const db = open()
      assert.equal(
        Object.keys(new Coordinator(db, {}).evidence(id)).length,
        index + Number(when === 'after'),
      )
      if (when === 'before') {
        const c = new Coordinator(
          db,
          handlers(async ({ once }) =>
            checkpoint(
              await once('fixture', async () => {
                throw new Error('duplicate effect')
              }),
            ),
          ),
        )
        assert.equal((await c.step(id, 'replacement')).kind, 'checkpoint')
      }
      assert.ok(new Coordinator(db, {}).evidence(id)[stage])
      db.close()
    }
    const db = open()
    assert.equal(db.job(id).state, 'complete')
    const history = db.history(id)
    assert.deepEqual(
      history.filter((e) => e.kind === 'committed').map((e) => e.stage),
      stages,
    )
    assert.equal(history.filter((e) => e.kind === 'operation_resolved').length, 9)
    const writes = readFileSync(join(root, 'writes'), 'utf8').trim().split('\n')
    assert.deepEqual(
      history.filter((e) => e.kind === 'operation_started').map((e) => e.detail),
      writes,
    )
    assert.equal(new Set(writes).size, 9)
    assert.throws(() => db.db.exec('DELETE FROM events'), /immutable/)
  })

test('unknown write suspends until reconciliation by operation ID', async (t) => {
  const { root, id, j, tick, open } = setup(t)
  j.close()
  crash(root, id, 'uncertain')
  tick()
  const db = open()
  const op = readFileSync(join(root, 'writes'), 'utf8').trim()
  const c = new Coordinator(
    db,
    handlers(async ({ once }) => checkpoint(await once('fixture', async () => assert.fail()))),
  )
  assert.equal((await c.step(id, 'worker')).kind, 'stop')
  assert.equal(db.job(id).reason, 'needs_reconciliation')
  c.resume(id, 'owner')
  const next = new Coordinator(db, c.handlers, {
    reconcile: async (operation) => {
      assert.equal(operation.id, op)
      return 'confirmed'
    },
  })
  assert.deepEqual(await next.step(id, 'worker'), { version: 1, kind: 'checkpoint', data: 'confirmed' })
})

test('two connections contend, other tickets proceed and late result is fenced', async (t) => {
  const { id, c, j, open, tick } = setup(t)
  const deferred = Promise.withResolvers<Checkpoint>()
  c.handlers.register = () => deferred.promise
  const old = c.step(id, 'first')
  const other = new Coordinator(open(), handlers())
  assert.match(JSON.stringify(await other.step(id, 'second')), /busy/)
  assert.equal((await other.step(register(other, 'B'), 'second')).kind, 'checkpoint')
  tick()
  assert.equal((await other.step(id, 'second')).kind, 'checkpoint')
  deferred.resolve(checkpoint('late'))
  assert.match(JSON.stringify(await old), /stale/)
  assert.equal(j.job(id).attempt, 2)
  assert.equal(c.evidence(id).register?.data, 'register')
  assert.equal(register(c), id)
  assert.throws(() => register(c, 'a'))
})

test('missing handler, invalid result and cancellation never advance', async (t) => {
  const { id, j, c } = setup(t)
  delete c.handlers.register
  assert.match(JSON.stringify(await c.step(id, 'worker')), /unsupported_capability/)
  c.resume(id, 'owner')
  c.handlers.register = () => ({ kind: 'checkpoint' }) as Checkpoint
  assert.match(JSON.stringify(await c.step(id, 'worker')), /failed/)
  c.resume(id, 'owner')
  c.handlers.register = ({ signal }) =>
    new Promise((resolve) => signal.addEventListener('abort', () => resolve(checkpoint('late'))))
  const pending = c.step(id, 'worker')
  c.cancel(id, 'owner')
  assert.match(JSON.stringify(await pending), /cancelled/)
  assert.equal(j.job(id).stage, 'register')
  assert.equal(j.acquire(id, 'new', 10), undefined)
  c.resume(id, 'owner')
  c.handlers.register = fake
  assert.equal((await c.step(id, 'new')).kind, 'checkpoint')
})

test('earliest affected stage, independent status and scoped decisions', async (t) => {
  const { id, c, j } = setup(t)
  c.decide(id, 'a', 'keep', 'owner')
  c.decide(id, 'b', 'change', 'owner')
  c.handlers.author = () => checkpoint('spec', { authoring: 'accepted' })
  c.handlers.prove = () => checkpoint('bug', { verdict: 'failed' })
  let current = inputs
  for (const [key, stage] of Object.entries({
    target: 'prove',
    config: 'check',
    helper: 'author',
    contract: 'interpret',
    source: 'capture',
  })) {
    for (let n = 0; n < 9 && j.job(id).state !== 'complete'; n++)
      assert.equal((await c.step(id, 'worker')).kind, 'checkpoint')
    assert.deepEqual(j.job(id).status, {
      authoring: 'accepted',
      verdict: 'failed',
      publication: 'unpublished',
    })
    current = { ...current, [key]: digest(key) }
    register(c, 'A', current)
    assert.equal(j.job(id).stage, stage)
    assert.equal(j.job(id).status.verdict, 'unverified')
  }
  const deferred = Promise.withResolvers<Checkpoint>()
  c.handlers.capture = () => deferred.promise
  const late = c.step(id, 'worker')
  register(c, 'A', {
    ...current,
    source: digest('replacement'),
    claims: { a: inputs.claims.a!, b: digest('new') },
  })
  deferred.resolve(checkpoint('obsolete'))
  assert.match(JSON.stringify(await late), /stale/)
  c.handlers.capture = ({ decisions }) => checkpoint(JSON.stringify(decisions))
  assert.equal((await c.step(id, 'worker')).kind, 'checkpoint')
  assert.equal(c.evidence(id).capture?.data, '{"a":"keep"}')
})

test('full storage and corrupt evidence preserve earlier checkpoint, collect only expired orphans', async (t) => {
  const { root, id, c, j, tick } = setup(t)
  await c.step(id, 'worker')
  const original = j.artifacts.put
  j.artifacts.put = () => {
    throw Object.assign(new Error(), { code: 'ENOSPC' })
  }
  assert.match(JSON.stringify(await c.step(id, 'worker')), /incomplete/)
  assert.equal(j.job(id).stage, 'capture')
  assert.equal(c.evidence(id).register?.data, 'register')
  j.artifacts.put = original
  c.resume(id, 'owner')
  await c.step(id, 'worker')
  const orphan = j.artifacts.put(Buffer.from('orphan'))
  const dir = join(root, '.tickettest', 'blobs')
  assert.equal(j.collect(500), 0)
  tick(Date.now() + 10000)
  assert.equal(j.collect(500), 1)
  assert.ok(!existsSync(join(dir, orphan.digest)))
  const last = j.history(id).at(-1)!.output!
  writeFileSync(join(dir, last), 'corrupt')
  assert.match(JSON.stringify(await c.step(id, 'worker')), /incomplete/)
  assert.equal(j.job(id).stage, 'interpret')
  assert.equal(j.history(id).filter((e) => e.kind === 'committed').length, 2)
})

test('backup before upgrade and refuse newer journal', (t) => {
  const root = temp(t)
  const dir = join(root, '.tickettest')
  mkdirSync(dir)
  const path = join(dir, 'journal.sqlite')
  const old = new DatabaseSync(path)
  old.exec('CREATE TABLE legacy(id TEXT)')
  old.close()
  const j = new Journal(root)
  const backup = new DatabaseSync(
    join(
      dir,
      readdirSync(dir).find((s) => s.endsWith('.bak'))!,
    ),
    { readOnly: true },
  )
  assert.deepEqual(backup.prepare('SELECT * FROM legacy').all(), [])
  backup.close()
  j.db.exec('PRAGMA user_version=2')
  j.close()
  assert.throws(() => new Journal(root), /Newer/)
})

test('reverting inputs reuses verified history without replaying handlers', async (t) => {
  const { id, j, c } = setup(t)
  for (const stage of stages) {
    assert.equal(j.job(id).stage, stage)
    await c.step(id, 'worker')
  }
  register(c, 'A', { ...inputs, source: digest('different') })
  await c.step(id, 'worker')
  register(c)
  const restored = new Coordinator(j, {})
  for (const stage of stages.slice(1)) {
    assert.equal(j.job(id).stage, stage)
    assert.equal((await restored.step(id, 'worker')).kind, 'checkpoint')
  }
  assert.equal(j.job(id).state, 'complete')
  assert.equal(j.history(id).filter((e) => e.kind === 'reused').length, 8)
  assert.equal(j.db.prepare('SELECT count(*) AS n FROM checkpoints').get()?.n, 10)
  assert.equal(restored.evidence(id).promote?.data, 'promote')
})

test('SQLite page limit rolls back a full transaction without losing evidence', async (t) => {
  const { id, j, c } = setup(t)
  await c.step(id, 'worker')
  const pages = j.db.prepare('PRAGMA page_count').get()!.page_count
  j.db.exec('PRAGMA max_page_count=' + pages)
  c.handlers.capture = () => {
    j.transaction(() => j.db.exec("INSERT INTO tickets VALUES('full',hex(zeroblob(1000000)))"))
    return checkpoint('unexpected')
  }
  assert.match(JSON.stringify(await c.step(id, 'worker')), /incomplete/)
  assert.equal(j.job(id).stage, 'capture')
  assert.equal(c.evidence(id).register?.data, 'register')
  assert.equal(j.db.prepare('SELECT count(*) AS n FROM tickets').get()?.n, 1)
})
