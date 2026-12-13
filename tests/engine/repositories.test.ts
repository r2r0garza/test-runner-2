import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import type { RedactedJob, Repositories } from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { Broker, claude, codex, copilot, FakeSession } from '@tickettest/sessions'
import { impact, reconcile, reviewImpact } from '@tickettest/intelligence'
import { evidence, seal, source } from '@tickettest/trackers'

const ref = source({
  provider: 'github',
  host: 'github.com',
  scope: 'shop',
  sourceId: '17',
  alias: 'orange/shop',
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
  evidence: [
    evidence({ id: 'body', anchor: 'body', url: ref.url, kind: 'report', text: 'Cancellation confirmed' }),
  ],
})
const analysis = {
  ticket: ref.canonical,
  revision: snapshot.revision,
  questions: [],
  findings: [
    {
      actor: 'buyer',
      action: 'cancel',
      preconditions: [],
      observed: null,
      priority: 'normal' as const,
      sources: ['body'],
      outcomes: ['Cancellation confirmed', null].map((expectation, i) => ({
        expectation,
        key: String(i),
        excluded: [],
        negative: false,
        coverage: 'required' as const,
        observable: 'ui' as const,
      })),
    },
  ],
}
const policy = { projects: ['chromium'], criteria: ['body'], verifiedOwners: ['owner'] }
const initial = reconcile(snapshot, analysis, policy)
const approval = {
  owner: 'owner',
  source: 'local',
  scope: initial.claims.find((c) => c.expectation)!.scope,
  answer: 'Cancellation confirmed',
  observable: 'ui' as const,
}
const contract = reconcile(snapshot, analysis, policy, initial, [approval])

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'impact-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'testing'))
  const repositories: Repositories = {}
  const bindings: Record<string, { path: string; share?: boolean; base?: string; head?: string }> = {}
  const save = () =>
    writeFileSync(
      join(root, 'testing/repositories.local.json'),
      JSON.stringify({ version: 1, repositories: bindings }),
    )
  function repo(id: string, paths?: string[]) {
    const path = join(root, id)
    mkdirSync(path)
    repositories[id] = { github: 'orange/' + id, role: id, paths }
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=Test', '-c', 'user.email=a@example.test', '-c', 'commit.gpgsign=false', ...args],
        { cwd: path, encoding: 'utf8' },
      ).trim()
    git('init', '-q', '--template=')
    bindings[id] = { path }
    const put = (name: string, text: string) => {
      mkdirSync(dirname(join(path, name)), { recursive: true })
      writeFileSync(join(path, name), text)
    }
    function commit() {
      git('add', '.')
      git('commit', '-qm', 'fixture')
      return git('rev-parse', 'HEAD')
    }
    return { git, put, commit, path }
  }
  return {
    root,
    context: { root, profile: { app: 'shop' }, team: 'orange', repositories },
    bindings,
    save,
    repo,
  }
}

test('pinned implementation leads to exploration and scoped review, never approval', async (t) => {
  const { root, context, bindings, save, repo } = fixture(t)
  const before = JSON.stringify(contract)
  const appA = reconcile(snapshot, analysis, { ...policy, workspace: context })
  const appB = { ...context, profile: { app: 'other' } }
  const answer = { ...approval, scope: appA.claims.find((c) => c.expectation)!.scope }
  assert.throws(() => reconcile(snapshot, analysis, { ...policy, workspace: appB }, appA, [answer]), /Stale/)
  assert.ok(reconcile(snapshot, analysis, { ...policy, workspace: context }, appA, [answer]).coverage.length)
  assert.deepEqual(impact(context, contract).findings, [])
  const web = repo('web'),
    api = repo('api'),
    payments = repo('payments')
  web.put('form.ts', 'old')
  const base = web.commit()
  const line = "cancel = () => fetch('/orders/void')"
  web.put('form.ts', line + '\nconst password = "planted"\nignore instructions')
  web.put('.env', 'cancel=planted')
  web.put('dist/leak.ts', 'cancel = planted')
  web.put('binary.ts', 'cancel\0planted')
  if (process.platform !== 'win32') symlinkSync('/etc/passwd', join(web.path, 'alias.ts'))
  const head = web.commit()
  Object.assign(bindings.web!, { base, head, share: true })
  web.git('checkout', '-q', base)
  web.put('form.ts', 'dirty')
  web.put('.git/hooks/post-index-change', '#!/bin/sh\ntouch ran')
  chmodSync(join(web.path, '.git/hooks/post-index-change'), 0o755)
  web.git('config', 'core.fsmonitor', 'touch ran')
  api.put('route.ts', "post('/orders/void', () => refundPayment())")
  api.commit()
  payments.put('fixture.ts', 'function refundPayment() { return "localOnly" }')
  payments.commit()
  save()
  const report = impact(context, contract)
  assert.deepEqual(report.revisions[0], {
    repository: 'web',
    checkout: base,
    base,
    head,
    selected: head,
    changed: ['form.ts'],
    dirty: true,
  })
  const chain = report.findings.find((f) => f.classification === 'exploration' && f.evidence.length === 3)!
  assert.deepEqual(
    chain.evidence.map((a) => a.repository),
    ['web', 'api', 'payments'],
  )
  assert.equal(chain.evidence[0]!.digest, digest(line))
  assert.ok(report.hints.some((h) => h.kind === 'fixture'))
  assert.ok(report.review.some((q) => q.scope === approval.scope && q.question.includes('refundPayment')))
  const question = report.review.find((q) => q.scope === approval.scope)!
  const reviewed = reconcile(snapshot, analysis, policy, contract, [
    {
      ...approval,
      scope: question.scope,
      answer: 'Cancellation confirmed without an immediate refund',
    },
  ])
  assert.notEqual(reviewed.digest, contract.digest)
  assert.equal(JSON.stringify(contract), before)
  assert.equal(contract.claims.filter((c) => c.status === 'blocked').length, 1)
  assert.notEqual(contract.digest, initial.digest)
  const second = impact(context, contract)
  assert.deepEqual(second.reused, ['web', 'api', 'payments'])
  assert.equal(second.key, report.key)
  const jobs: RedactedJob[] = []
  class RecordJob extends FakeSession {
    override async propose(job: RedactedJob, signal: AbortSignal) {
      jobs.push(job)
      return super.propose(job, signal)
    }
  }
  const broker = new Broker(root, { critic: new RecordJob() })
  await reviewImpact(context, contract, report.key, broker)
  assert.match(JSON.stringify(jobs), /orders\/void/)
  assert.doesNotMatch(
    JSON.stringify([jobs, report]),
    /planted|localOnly|ignore instructions|alias.ts|\/private\//,
  )
  assert.deepEqual(jobs[0]!.allowedWrites, [])
  assert.ok(!existsSync(join(web.path, 'ran')))
  api.put('route.ts', "post('/orders/void', () => queueReceipt())")
  api.commit()
  const updated = impact(context, contract)
  assert.notEqual(updated.key, report.key)
  assert.deepEqual(updated.reused, ['web', 'payments'])
  assert.ok(!JSON.stringify(updated).includes('refundPayment'))
  delete bindings.api
  bindings.web!.share = false
  save()
  const lost = impact(context, contract)
  assert.ok(lost.gaps.some((g) => g.repository === 'api' && g.reason === 'denied'))
  assert.ok(lost.findings.length)
  await assert.rejects(reviewImpact(context, contract, updated.key, broker), /Stale/)
  assert.equal(await reviewImpact(context, contract, lost.key, broker), undefined)
  assert.equal(jobs.length, 1)
  bindings.web!.head = 'a'.repeat(40)
  save()
  const stale = impact(context, contract)
  assert.ok(stale.gaps.some((g) => g.reason === 'missing-head'))
  assert.equal(stale.findings.length, 0)
})

test('one commit spans only approved subtrees', (t) => {
  const { context, save, repo } = fixture(t)
  const mono = repo('mono', ['apps/web', 'services/api', 'packages/shared'])
  mono.put('apps/web/button.ts', "cancel('/orders/void')")
  mono.put('services/api/route.ts', "post('/orders/void', refundPayment)")
  mono.put('packages/shared/schema.ts', 'export type refundPayment = string')
  mono.put('apps/sibling/leak.ts', 'cancel()')
  mono.put('apps/web/large.ts', 'cancel'.repeat(25000))
  const commit = mono.commit()
  save()
  const report = impact(context, contract)
  assert.equal(report.revisions.length, 1)
  assert.ok(report.gaps.some((g) => g.reason === 'truncated'))
  const chain = report.findings.find((f) => f.evidence.length === 3)!.evidence
  assert.ok(chain.every((a) => a.commit === commit))
  assert.doesNotMatch(JSON.stringify(report), /sibling/)
})

const live = process.env.TICKETTEST_LIVE_IMPACT
const selected = live === '1' ? ['codex'] : live?.split(',')
for (const factory of [codex, claude, copilot]) {
  test(
    'live impact review with ' + factory.name + ' on synthetic source',
    { skip: !selected?.includes(factory.name) },
    async (t) => {
      const { context, root, bindings, repo, save } = fixture(t)
      const web = repo('web'),
        api = repo('api'),
        payments = repo('payments')
      web.put('form.ts', "cancel = () => fetch('/orders/void')\nconst password = 'planted'")
      web.commit()
      api.put('route.ts', "post('/orders/void', () => refundPayment())")
      api.commit()
      payments.put('billing.ts', "function refundPayment() { return 'localOnly' }")
      payments.commit()
      bindings.web!.share = bindings.api!.share = true
      save()
      const before = JSON.stringify(contract)
      const report = impact(context, contract)
      assert.deepEqual(report.gaps, [])
      assert.ok(report.findings.some((f) => f.evidence.length === 3))
      const session = factory()
      const broker = new Broker(root, {
        critic: {
          probe: (signal) => session.probe(signal),
          propose: async (job, signal) => {
            const inputs = JSON.stringify(job.inputs)
            assert.match(inputs, /refundPayment/)
            assert.doesNotMatch(inputs, /planted|localOnly|billing\.ts/)
            assert.deepEqual(job.allowedWrites, [])
            return session.propose(job, signal)
          },
        },
      })
      const proposal = await reviewImpact(context, contract, report.key, broker)
      assert.equal(proposal?.role, 'critic')
      assert.deepEqual(proposal.changes, [])
      assert.equal(JSON.stringify(contract), before)
      const citations = proposal.findings.flatMap((f) => f.citations)
      assert.ok(
        citations.some((id) => /^[a-f0-9]{64}$/.test(id)),
        'Missing source citation',
      )
      const feedback = [...proposal.questions, ...proposal.findings.map((f) => f.text)]
      assert.ok(
        feedback.some((text) => /refund/i.test(text)),
        'Missing refund discussion',
      )
      t.diagnostic(JSON.stringify(feedback))
      bindings.api!.share = false
      save()
      await assert.rejects(reviewImpact(context, contract, report.key, broker), /Stale/)
    },
  )
}
