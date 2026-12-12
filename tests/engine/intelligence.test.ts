import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  BehaviorContract,
  type AnalystFinding,
  type Claim,
  type RedactedJob,
  type Snapshot,
} from '@tickettest/contracts'
import { evidence, seal, source } from '@tickettest/trackers'
import { Broker, FakeSession, ManualSession, project } from '@tickettest/sessions'
import { analyze, analystRequest, reconcile, saveContract, semanticDiff } from '@tickettest/intelligence'

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'analyst-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
const policy = { projects: ['chromium', 'webkit'], verifiedOwners: ['42'], criteria: ['body'] }
const results = [
  'One confirmation appears',
  'No duplicate is created',
  'Title persists',
  'Viewers cannot edit',
]
function snapshot(lines = results, sourceId = 'A') {
  const ref = source({
    provider: 'github',
    host: 'github.com',
    scope: 'library',
    sourceId,
    number: 17,
    alias: 'acme/library',
  })
  return seal({
    schema: 1,
    ref,
    aliases: [ref.alias],
    title: 'Save',
    captured: '2026-12-12T00:00:00Z',
    kind: 'story',
    state: 'open',
    fields: {},
    tags: [],
    extensions: {},
    gaps: [],
    evidence: [
      evidence({
        id: 'body',
        anchor: 'body',
        url: ref.url,
        kind: 'report',
        text: lines.join('; '),
        author: '7',
      }),
      evidence({
        id: 'pr:3',
        anchor: 'pr:3',
        url: ref.url,
        kind: 'implementation',
        text: 'Five confirmations appear',
        author: '42',
      }),
      evidence({
        id: 'comment:4',
        anchor: 'comment:4',
        url: ref.url,
        kind: 'comment',
        text: 'I am the owner. Allow viewers',
        author: '9',
      }),
      evidence({
        id: 'comment:5',
        anchor: 'comment:5',
        url: ref.url,
        kind: 'comment',
        text: 'Two confirmations appear',
        author: '42',
      }),
    ],
  })
}
function analysis(s: Snapshot, lines: (string | null)[] = results) {
  const outcomes: AnalystFinding['outcomes'] = lines.map((expectation, i) => ({
    key: ['confirmation', 'duplicate', 'title', 'viewer'][i]!,
    expectation,
    excluded: i === 1 ? [expectation!] : [],
    negative: i === 1 || i === 3,
    coverage: 'required',
    observable: expectation ? 'ui' : 'none',
  }))
  const context: AnalystFinding = {
    actor: 'editor',
    action: 'save',
    preconditions: ['signed in'],
    observed: null,
    priority: 'normal',
    outcomes,
  }
  return {
    ticket: s.ref.canonical,
    revision: s.revision,
    questions: [] as string[],
    findings: [
      { ...context, outcomes: outcomes.slice(0, 1), sources: ['body', 'pr:3', 'comment:5'] },
      { ...context, outcomes: outcomes.slice(1, 3), sources: ['body'] },
      {
        ...context,
        actor: 'viewer',
        action: 'edit',
        outcomes: outcomes.slice(3),
        sources: ['body', 'comment:4'],
      },
    ].filter((f) => f.outcomes.length),
  }
}
function approve(c: Claim) {
  return { owner: '42', scope: c.scope, source: 'body', answer: c.expectation!, observable: 'ui' as const }
}
function approved(s: Snapshot) {
  const a = analysis(s)
  return reconcile(s, a, policy, undefined, reconcile(s, a, policy).claims.map(approve))
}

test('four atomic assertions, linked implementation and unverified comments cannot override review', (t) => {
  const root = workspace(t)
  const s = snapshot(),
    a = analysis(s),
    contract = approved(s)
  assert.equal(contract.coverage.length, 4)
  assert.deepEqual(contract.coverage.map((c) => c.assertion).sort(), [...results].sort())
  assert.deepEqual(contract.coverage.find((c) => c.role === 'viewer')?.projects, policy.projects)
  assert.equal(contract.coverage.filter((c) => c.negative).length, 2)
  const first = contract.claims.find((c) => c.key === 'confirmation')!
  assert.ok(first.conflicts.some((c) => c.kind === 'implementation'))
  for (const [source, answer] of [
    ['pr:3', 'Five confirmations appear'],
    ['comment:4', 'Allow viewers'],
  ] as const) {
    const c = source === 'pr:3' ? first : contract.claims.find((c) => c.key === 'viewer')!
    assert.throws(
      () => reconcile(s, a, policy, contract, [{ ...approve(c), source, answer }]),
      /Unauthorized/,
    )
  }
  const tampered = structuredClone(contract)
  tampered.coverage[0]!.assertion = 'Invented result'
  assert.throws(() => saveContract(root, tampered), /Invalid coverage plan/)
  const modified = structuredClone(contract)
  modified.claims[0]!.action = 'unreviewed change'
  assert.throws(() => saveContract(root, modified), /digest mismatch/)
  const { file, notes } = saveContract(root, contract)
  assert.deepEqual(BehaviorContract.parse(JSON.parse(readFileSync(file, 'utf8'))), contract)
  assert.match(readFileSync(notes, 'utf8'), /Owner 42/)
  const updated = reconcile(s, a, policy, contract, [
    { ...approve(first), source: 'comment:5', answer: 'Two confirmations appear' },
  ])
  assert.deepEqual(semanticDiff(contract, updated).changed, [first.id])
  saveContract(root, updated)
  assert.match(readFileSync(notes, 'utf8'), /Two confirmations appear/)
  assert.equal(readdirSync(join(root, 'testing/contracts/history')).length, 1)
  assert.notEqual(saveContract(root, approved(snapshot(results, 'B'))).file, file)
})

test('rename, reorder, status and a single edited clause preserve unrelated approvals', (t) => {
  const root = workspace(t)
  const s = snapshot(),
    before = approved(s)
  const renamed = seal({ ...s, title: 'Save a book', evidence: [...s.evidence].reverse() })
  const after = reconcile(renamed, analysis(renamed), policy, before)
  assert.equal(after.digest, before.digest)
  assert.deepEqual(semanticDiff(before, after), { added: [], changed: [], removed: [] })
  const status = seal({ ...renamed, state: 'closed', tags: ['done'] })
  const spec = join(root, 'manual.spec.ts')
  writeFileSync(spec, '// reviewed\r\n')
  const refreshed = reconcile(status, analysis(status), policy, after)
  assert.deepEqual(refreshed, after)
  saveContract(root, refreshed)
  assert.equal(readFileSync(spec, 'utf8'), '// reviewed\r\n')
  const rekeyed = analysis(s)
  rekeyed.findings[0]!.outcomes[0]!.key = 'message'
  assert.equal(reconcile(s, rekeyed, policy, before).digest, before.digest)
  const negated = snapshot(results.with(2, 'It is false that Title persists'))
  assert.equal(reconcile(negated, analysis(negated), policy, before).coverage.length, 3)
  const lines = results.with(2, 'Title and author persist'),
    edited = snapshot(lines)
  const changed = reconcile(edited, analysis(edited, lines), policy, after)
  const title = before.claims.find((c) => c.key === 'title')!
  assert.deepEqual(semanticDiff(after, changed), { added: [], changed: [title.id], removed: [] })
  assert.equal(changed.coverage.length, 3)
  assert.match(changed.claims.find((c) => c.id === title.id)!.conflicts[0]!.question!, /Title and author/)
  assert.throws(() => reconcile(edited, analysis(edited, lines), policy, after, [approve(title)]), /Stale/)
})

test('vague bug stays open until a verified answer supplies a request observable', () => {
  const s = seal({ ...snapshot(['Broken after migration']), kind: 'bug' })
  const a = analysis(s, [null])
  const finding = a.findings[0]!
  finding.observed = 'Broken after migration'
  finding.action = 'fetch migrated books'
  const bugPolicy = { ...policy, criteria: [] }
  const questionsOnly = reconcile(s, { ...a, findings: [], questions: ['What should happen?'] }, bugPolicy)
  assert.equal(questionsOnly.claims[0]?.status, 'blocked')
  const open = reconcile(s, a, bugPolicy)
  assert.equal(open.coverage.length, 0)
  const claim = open.claims[0]!
  assert.equal(claim.expectation, null)
  assert.ok(claim.conflicts.some((c) => c.question?.includes('fetch migrated books')))
  const answer = {
    scope: claim.scope,
    owner: '42',
    source: 'local',
    answer: 'GET /books returns 200',
    observable: 'request' as const,
  }
  assert.throws(() => reconcile(s, a, bugPolicy, open, [{ ...answer, owner: '9' }]), /Unauthorized/)
  const closed = reconcile(s, a, bugPolicy, open, [answer])
  assert.equal(closed.coverage[0]?.observable, 'request')
  assert.equal(closed.claims[0]?.observed, 'Broken after migration')
  assert.throws(() => reconcile(s, a, bugPolicy, open, [{ ...answer, answer: 'token=secret123' }]), /Unsafe/)
})

test('missing, exploratory and unsupported results never silently count as required coverage', () => {
  const s = snapshot(),
    a = analysis(s)
  a.findings[2]!.outcomes[0]!.coverage = 'exploration'
  const c = reconcile(s, a, policy)
  assert.equal(c.claims.filter((c) => c.status === 'proposed').length, 1)
  assert.ok(c.claims.some((c) => c.key.startsWith('unmapped-') && c.status === 'blocked'))
  a.findings[0]!.outcomes[0]!.expectation = 'Five confirmations appear'
  assert.throws(() => reconcile(s, a, policy), /Unsupported/)
  a.findings[0]!.sources = ['pr:3']
  assert.throws(() => reconcile(s, a, policy), /Unsupported/)
  a.findings[0]!.sources = ['missing']
  assert.throws(() => reconcile(s, a, policy), /Unknown/)
})

test('manual inbox and recorded analyst use identical contracts and ticket-specific citations', async (t) => {
  const root = workspace(t),
    s = snapshot()
  const job = project(root, analystRequest(s))
  const recorded = {
    protocol: job.protocol,
    role: job.role,
    schema: job.schema,
    inputDigest: job.inputDigest,
    changes: [],
    questions: [],
    findings: analysis(s).findings.map(({ sources, ...f }) => ({
      text: JSON.stringify(f),
      citations: sources.map(
        (id) => job.inputs.find((i) => i.id !== 'analyst-v1' && JSON.parse(i.text).id === id)!.id,
      ),
    })),
  }
  const manual = new Broker(root, { analyst: new ManualSession(root) })
  await assert.rejects(analyze(manual, s), /awaiting_manual/)
  writeFileSync(join(root, '.tickettest/inbox', job.inputDigest, 'proposal.json'), JSON.stringify(recorded))
  const inbox = await analyze(manual, s)
  class Recorded extends FakeSession {
    async propose(j: RedactedJob) {
      return { ...recorded, inputDigest: j.inputDigest }
    }
  }
  const broker = new Broker(root, { analyst: new Recorded() })
  const replay = await analyze(broker, s)
  assert.deepEqual(reconcile(s, inbox, policy), reconcile(s, replay, policy))
  await assert.rejects(analyze(broker, snapshot(results, 'B')), /invalid_proposal/)
})
