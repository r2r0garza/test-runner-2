import { execFileSync } from 'node:child_process'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { Artifacts, digest } from '@tickettest/core'
import { dispatch, manifest, merge, preview, publish, type Host, type Plan, type Shard } from '@tickettest/ci'
import type { RunReport } from '@tickettest/contracts'

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ci-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
const inventory = ['d', 'c', 'b', 'a'].map(id => ({
  id, path: 'tests/' + id + '.spec.ts', project: 'desktop', browser: 'chromium',
}))
const plan: Plan = {
  team: 'orange', app: 'library', suite: digest('suite'), build: 'build', seed: 42,
  projects: ['desktop'], inventory, impacted: ['a'], controls: ['b'], known: ['d'],
  mode: 'full', uncertain: false, durations: { a: 8, b: 3, c: 3, d: 1 },
  shards: 2, workers: 8, policy: 4, capacity: 3, role: 'reader', slots: ['one', 'two'],
}
function run({ expected, project }: Shard, failures = ['c', 'd']): RunReport {
  return {
    version: 1, digest: plan.suite, target: { build: plan.build }, expected, errors: [],
    matrix: { paths: expected.map(t => t.path), projects: [project], timeoutMs: 1000 },
    verdict: expected.some(t => failures.includes(t.id)) ? 'failed' : 'passed',
    attempts: expected.map(t => ({
      ...t, started: new Date().toISOString(), retry: 0, expectedStatus: 'passed',
      durationMs: 1, attachments: [], status: failures.includes(t.id) ? 'failed' : 'passed',
      errors: failures.includes(t.id) ? ['mismatch'] : [], assertion: 'catalog',
    })),
  }
}
const host: Host = {
  async run(shard, lease) { return { lease, report: run(shard) } },
  async reconcile() { return true },
}
const signal = new AbortController().signal

test('weighted stable assignment, exact inventory, selection misses and separate known lane', async t => {
  const root = workspace(t)
  const m = manifest(plan)
  assert.deepEqual(m, manifest({ ...plan, inventory: [...inventory].reverse() }))
  assert.deepEqual(m.shards.map(s => s.expected.map(t => t.id)), [['a'], ['b', 'c', 'd']])
  assert.throws(() => manifest({ ...plan, projects: ['desktop', 'mobile'] }))
  assert.throws(() => manifest({ ...plan, inventory: inventory.concat(inventory) }))
  const ids = (uncertain: boolean) => manifest({ ...plan, uncertain, mode: 'pr' }).shards
    .flatMap(s => s.expected.map(t => t.id)).sort()
  assert.deepEqual(ids(false), ['a', 'b'])
  assert.deepEqual(ids(true), ['a', 'b', 'c'])
  const reports = await dispatch(root, m, host, signal)
  const result = merge(root, m, reports.reverse())
  const single = manifest({ ...plan, shards: 1 })
  assert.deepEqual(result, merge(root, single, await dispatch(root, single, host, signal)))
  assert.equal(result.verdict, 'failed')
  assert.deepEqual(result.misses, ['c'])
  assert.deepEqual(result.expanded, ['a', 'b', 'c'])
  assert.equal(result.known[0]?.id, 'd')
  assert.equal(merge(root, m, await dispatch(root, m, {
    ...host, async run(s, lease) { return { lease, report: run(s, ['d']) } },
  }, signal)).verdict, 'passed')
  assert.throws(() => merge(root, m, reports), /unaccepted/)
})

test('missing, duplicate, foreign, changed and incomplete reports never pass', async t => {
  const root = workspace(t)
  const m = manifest(plan)
  const reports = await dispatch(root, m, host, signal)
  const [a, b] = [reports[0]!, reports[1]!]
  for (const input of [[a], [a, a], [a, { ...b, app: 'other' }], [a, { ...b, team: 'other' }],
    [a, { ...b, attempts: [] }]]) assert.throws(() => merge(root, m, input))
  assert.throws(() => merge(root, { ...m, plan: { ...plan, seed: 0 } }, reports))
  writeFileSync(join(root, 'blobs', a.evidence.digest), 'corrupt')
  assert.throws(() => merge(root, m, reports), /corrupt/)
  for (const change of [
    (r: RunReport) => r.attempts.pop(),
    (r: RunReport) => r.attempts.push(r.attempts[0]!),
    (r: RunReport) => r.attempts[0]!.retry++,
    (r: RunReport) => r.attempts[0]!.status = 'interrupted',
    (r: RunReport) => r.target.build = 'stale',
    (r: RunReport) => r.digest = digest('other'),
    (r: RunReport) => r.verdict = 'incomplete',
    (r: RunReport) => r.verdict = 'passed',
  ]) {
    const bad = await dispatch(root, m, { ...host, async run(s, lease) {
      const report = run(s)
      change(report)
      return { lease, report }
    } }, signal)
    assert.throws(() => merge(root, m, bad), /conflicting/)
  }
  await assert.rejects(dispatch(root, m, { ...host, async run(s, lease) {
    return { lease: { ...lease, app: 'other' }, report: run(s) }
  } }, signal), /Stale/)
})

test('cancelled owners are reconciled before reuse, even after cleanup fails', async t => {
  const root = workspace(t)
  const m = manifest({ ...plan, shards: 4 })
  assert.equal(m.limit, 2)
  assert.equal(manifest({ ...plan, capacity: 1 }).limit, 1)
  assert.equal(manifest({ ...plan, policy: 1 }).limit, 1)
  const active = new Map<string, string>()
  const namespaces = new Set<string>()
  const prior = await dispatch(root, m, host, signal)
  const cancel = new AbortController()
  let recovering = false
  let peak = 0
  const fixtures: Host = {
    async run(s, lease) {
      assert.ok(!active.has(lease.slot) && !namespaces.has(lease.namespace))
      active.set(lease.slot, lease.namespace)
      namespaces.add(lease.namespace)
      peak = Math.max(peak, active.size)
      await delay(5)
      if (!recovering) cancel.abort()
      return { lease, report: run(s) }
    },
    async reconcile(lease) {
      assert.equal(active.get(lease.slot), lease.namespace)
      if (!recovering) return false
      return active.delete(lease.slot)
    },
  }
  await assert.rejects(dispatch(root, m, fixtures, cancel.signal), /Unresolved/)
  assert.throws(() => merge(root, m, prior), /unaccepted/)
  assert.equal(active.size, 2)
  recovering = true
  await dispatch(root, m, fixtures, signal)
  assert.equal(active.size, 0)
  assert.equal(peak, 2)
  assert.equal(namespaces.size, 6)
})

test('scoped ADO preview and lost comment response use one durable intent', async t => {
  const root = workspace(t)
  const store = new Artifacts(root)
  const evidence = store.put(Buffer.from('private video'))
  const ticket = 'ado/dev.azure.com/instance/42'
  const anchor = { path: inventory[0]!.path, title: 'search', assertion: 'match', claim: plan.suite }
  const packet = store.put(Buffer.from(JSON.stringify({
    ticket, bundle: plan.suite, verdict: 'passed', incomplete: false, comparison: 'unproven',
    runs: [], blocked: [], plan: { candidate: plan.suite, source: plan.suite, anchor, control: 'open',
      deployment: { app: plan.app, environment: 'test', build: 'b', tenant: 'demo', role: 'reader',
        services: {}, flags: {}, fixture: 'empty' },
      checks: [{ ...anchor, ac: 'one', source: 'story', expected: 'ok', channel: 'api', prerequisites: ['open'] }] },
    findings: [{ ticket, kind: 'incidental', result: 'failed', run: 'original-7', evidence,
      observed: '/Users/private Bearer secret' }],
  })))
  const destination = { enabled: true as const, team: plan.team, app: plan.app, instance: 'instance',
    artifactOrigin: 'https://evidence.example' }
  const allowed = new Set([evidence.digest])
  const calls: string[] = []
  let visible = false
  const comments = {
    instance: 'instance',
    async addComment(id: string, body: string): Promise<number> {
      assert.equal(id, '42')
      calls.push(body)
      throw new Error('timeout')
    },
    async find(id: string, marker: string) {
      assert.equal(id, '42')
      if (visible && calls[0]?.includes(marker)) return 99
    },
    async createBug() { assert.fail('Never create a bug') },
  }
  const p = preview(root, destination, packet, allowed)
  assert.match(p.text, /Ticket verdict — passed[\s\S]*Recommended next actions[\s\S]*original-7.*separate bug/)
  assert.ok(p.text.includes(destination.artifactOrigin + '/artifacts/' + evidence.digest))
  assert.doesNotMatch(p.text, /Users|private|secret/)
  assert.throws(() => preview(root, destination, packet, new Set()))
  assert.throws(() => preview(root, { ...destination, instance: 'other' }, packet, allowed))
  const send = () => publish(root, destination, packet, allowed, p.approval, comments)
  await assert.rejects(publish(root, destination, packet, allowed, '', comments))
  await assert.rejects(publish(root, { ...destination, enabled: false }, packet, allowed, p.approval, comments))
  await dispatch(root, manifest(plan), host, signal)
  assert.equal(calls.length, 0)
  await assert.rejects(send(), /timeout/)
  await assert.rejects(send(), /uncertain/)
  visible = true
  assert.equal((await send()).comment, 99)
  assert.equal((await send()).comment, 99)
  assert.deepEqual(calls, [p.text])
})

test('both replay templates share the Node entry point and omit privileged connections', () => {
  for (const file of ['github-actions', 'azure-pipelines']) {
    const yaml = readFileSync('examples/ci/' + file + '.yml', 'utf8')
    assert.match(yaml, /node examples\/ci\/run.mjs /)
    assert.match(yaml, /persist-?credentials: false/i)
    assert.doesNotMatch(yaml, /secrets|token|provider|authoring|publish\.js|pull_request_target/i)
  }
})

test('GitHub and Azure full replay produce identical first-attempt verdicts',
  { skip: !process.env.TICKETTEST_BROWSER }, () => {
    if (!existsSync('.plan/example/node_modules/@playwright/test'))
      execFileSync(process.execPath, [process.env.npm_execpath!, 'ci', '--offline', '--ignore-scripts',
        '--no-audit', '--prefix', '.plan/example'])
    const github = readFileSync('examples/ci/github-actions.yml', 'utf8')
    const azure = readFileSync('examples/ci/azure-pipelines.yml', 'utf8')
    const commands = [github.match(/run: (node examples\/ci\/run.mjs full)/)?.[1],
      azure.match(/script: (node examples\/ci\/run.mjs .+)/)?.[1]?.replace('${{ parameters.mode }}', 'full')]
    const results = commands.map(command => {
      assert.equal(command, 'node examples/ci/run.mjs full')
      const output = execFileSync(process.execPath, command.split(' ').slice(1), { encoding: 'utf8' })
      const result = JSON.parse(output)
      assert.equal(result.verdict, 'passed')
      assert.equal(result.attempts.length, 2)
      return result.attempts.map(({ id, status }: { id: string; status: string }) => [id, status])
    })
    assert.deepEqual(results[0], results[1])
  })
