import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { cpSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import type { MaintenanceAttempt, ProofPlan } from '@tickettest/contracts'
import { Artifacts, digest } from '@tickettest/core'
import { catalog } from '@tickettest/helpers'
import { Broker, FakeSession } from '@tickettest/sessions'
import { pinLocal, PlaywrightRunner } from '@tickettest/runner'
import {
  anchorAttempts,
  diagnose,
  hypotheses,
  impact,
  loadKnown,
  repair,
  staleTest,
  triage,
} from '@tickettest/maintenance'
import { existing, fixture, heading, host, spec, workspace, write } from './spec-fixture.js'

function setup(t: TestContext) {
  const { job, proposal, files } = fixture(t)
  const store = new Artifacts(workspace(t))
  const first: MaintenanceAttempt = {
    binding: proposal.bindings[0]!,
    ticket: job.contract.ticket,
    project: 'chromium',
    deployment: {
      app: 'library',
      environment: 'preview',
      build: 'b1',
      services: {},
      tenant: 'books',
      role: 'reader',
      flags: {},
      fixture: 'catalog',
    },
    bundle: pinLocal(job.root).digest,
    run: 'one',
    seed: 'atlas',
    expected: 'All titles',
    observed: 'Empty catalog',
    changes: ['search.ts'],
    evidence: store.put(Buffer.from('restricted trace')),
    failure: { category: 'assertion', checkpoint: 'heading' },
  }
  return { job, files, first, store }
}

test('ticket obligations and confirmed paths stay separate from broad maintenance', (t) => {
  const { first, files } = setup(t)
  const other = 'tests/other.spec.ts'
  const shared = 'tests/search.spec.ts'
  files.set(other, 'import(variable)')
  files.set(shared, "import './query'")
  files.set('tests/query.ts', "import './filters'")
  files.set('tests/filters.ts', '')
  const suite = { files, specs: [other, existing, shared] }
  const changes = { files: ['tests/filters.ts', 'unknown.ts'], claims: [] }
  const ticket = impact(suite, [first.binding], changes, [first.binding.claim, digest('missing')])
  assert.deepEqual(
    ticket.tests.map((s) => s.path),
    [existing, shared],
  )
  assert.ok(ticket.tests.every((s) => s.reasons.length))
  assert.equal(ticket.gaps.length, 3)
  assert.equal(impact(suite, [], changes).tests.length, 3)
  files.set(other, '')
  const linked = {
    ...first.binding,
    path: shared,
    claim: digest('regression'),
    impact: ['route.ts', 'search'],
  }
  const targeted = impact(suite, [first.binding, linked], { files: ['route.ts'], claims: [] }, [
    first.binding.claim,
  ])
  assert.deepEqual(
    targeted.tests.map((s) => s.path),
    [existing, shared],
  )
  assert.deepEqual(targeted.gaps, [])
  assert.deepEqual(
    impact(suite, [first.binding], { files: [], claims: [first.binding.claim] }).tests.map((s) => s.path),
    [existing],
  )
})

test('first failure retains comparable history, mixed outcomes and restricted evidence', async (t) => {
  const { store, first } = setup(t)
  const good = {
    ...first,
    run: 'good',
    failure: null,
    deployment: { ...first.deployment, build: 'b0' },
    observed: 'All titles',
    evidence: store.put(Buffer.from('prior')),
  }
  const other = { ...good, deployment: { ...good.deployment, role: 'admin' } }
  first.observed += ' token=do-not-disclose'
  const pass = { ...first, run: 'two', failure: null, observed: 'All titles', evidence: good.evidence }
  const { group, ref } = diagnose(store, [first, pass], [good, other])[0]!
  const incident = group.incidents[0]!
  assert.equal(incident.lastGood?.run, 'good')
  assert.equal(incident.unstable, true)
  assert.equal(incident.assessment, 'unstable')
  const stable = diagnose(store, [first], [good])[0]!.group.incidents[0]!
  assert.equal(stable.assessment, 'possible-regression')
  assert.equal(incident.first.run, 'one')
  assert.equal(incident.reruns[0]?.run, 'two')
  assert.equal(incident.replay?.at(-1), existing)
  assert.doesNotMatch(store.read(ref).toString(), /do-not-disclose|restricted trace/)
  assert.equal(store.read(incident.first.evidence).toString(), 'restricted trace')
  const session = new FakeSession()
  const propose = session.propose.bind(session)
  session.propose = async (job, signal) => {
    assert.deepEqual(job.allowedWrites, [])
    assert.doesNotMatch(JSON.stringify(job.inputs), /do-not-disclose|restricted trace|blobs/)
    return propose(job, signal)
  }
  assert.equal((await hypotheses(new Broker(workspace(t), { diagnostician: session }), group)).length, 1)
})

test('shared login blocks both tickets while data and environment remain separate', (t) => {
  const { store, first } = setup(t)
  const login = { ...first, failure: { category: 'prerequisite' as const, checkpoint: 'login' } }
  const groups = diagnose(store, [
    login,
    { ...login, ticket: 'another' },
    ...(['data', 'environment'] as const).map((category) => ({
      ...first,
      ticket: category,
      failure: { category, checkpoint: 'login' },
    })),
  ])
  assert.deepEqual(
    groups.map((g) => g.group.cause),
    ['prerequisite', 'data', 'environment'],
  )
  assert.deepEqual(
    groups[0]!.group.incidents.map((i) => i.ticket),
    [first.ticket, 'another'],
  )
})

test('known failures stay red and only match their scoped signature until review', (t) => {
  const { first, job } = setup(t)
  const { app, environment, role } = first.deployment
  const declaration = {
    ticket: first.ticket,
    issue: 'BUG-17',
    owner: 'QA',
    scope: { app, environment, role },
    reviewBy: '2026-12-14',
    signature: { ...first.failure, claim: first.binding.claim, project: first.project },
  }
  const path = 'testing/known-defects.json'
  write(job.root, path, JSON.stringify([declaration]))
  const known = loadKnown(job.root)
  const today = new Date('2026-12-14')
  assert.equal(triage(first, known, today), 'known-failure')
  assert.equal(triage(first, known, new Date('2026-12-15')), 'expired')
  assert.equal(triage({ ...first, failure: null }, known, today), 'unexpected-pass')
  assert.equal(
    triage({ ...first, failure: { checkpoint: 'rows', category: 'assertion' } }, known, today),
    'changed-signature',
  )
  assert.equal(triage({ ...first, project: 'mobile' }, known, today), 'new-failure')
  write(job.root, path, JSON.stringify([{ ...declaration, owner: '' }]))
  assert.throws(() => loadKnown(job.root))
})

test('stale coverage needs applicable requirement evidence and review', (t) => {
  const { first, store } = setup(t)
  const change = {
    claim: first.binding.claim,
    appliesTo: first.deployment,
    action: 'replace' as const,
    evidence: store.put(Buffer.from('Approved revision')),
  }
  assert.equal(staleTest(store, first).action, 'investigate')
  assert.equal(staleTest(store, first, { ...change, claim: digest('other') }).action, 'investigate')
  assert.deepEqual(staleTest(store, first, change), {
    assertion: heading,
    current: first.observed,
    original: first.evidence,
    requirement: change.evidence,
    action: 'replace',
    route: '006',
    reviewRequired: true,
  })
})

test(
  'locator repair exposes the product regression with frozen assertions and no second proposal',
  { skip: !process.env.TICKETTEST_BROWSER },
  async (t) => {
    const { job, files, first, store } = setup(t)
    const path = 'tests/support/catalog.ts'
    const html = '<button>Browse</button><h1>Empty catalog</h1>'
    const source = `import type { Page } from '@playwright/test'
export async function open(page: Page): Promise<void> {
  await page.goto('data:text/html,${encodeURIComponent(html)}')
  await page.getByRole('button', {name:'Open',exact:true}).click()
}`
    const assertion = heading.replace("('heading'))", "('heading'), 'catalog heading')")
    first.binding.assertion = assertion
    files.set(path, source)
    files.set(
      existing,
      "import { open } from './support/catalog'\n" + spec(assertion).replace("page.goto('/')", 'open(page)'),
    )
    files.set(
      'playwright.config.ts',
      "export default { projects:[{name:'chromium'}], use:{actionTimeout:1000}, expect:{timeout:500} }",
    )
    const consumer = workspace(t)
    for (const [file, contents] of files) {
      write(job.root, file, contents)
      write(consumer, file, contents)
    }
    for (const pkg of ['@playwright/test', 'playwright', 'playwright-core'])
      cpSync(resolve('node_modules', pkg), join(consumer, 'node_modules', pkg), { recursive: true })
    const runner = new PlaywrightRunner()
    const original = await runner.run(pinLocal(consumer), job.target, {
      paths: [existing],
      projects: ['chromium'],
      timeoutMs: 30000,
    })
    assert.equal(original.verdict, 'incomplete', JSON.stringify(original))
    assert.equal(original.attempts[0]?.status, 'failed')
    assert.equal(original.attempts[0]?.location?.file, path)
    first.bundle = original.digest
    first.evidence = store.put(Buffer.from(JSON.stringify(original)))
    first.failure = { category: 'locator', checkpoint: 'open catalog' }
    first.observed = 'Open button unavailable'
    const incident = diagnose(store, [first])[0]!.ref
    job.helpers = [
      {
        decision: 'reuse',
        callers: [existing],
        descriptor: {
          ...catalog(new Map([[path, source]]))[0]!,
          suite: 'books',
          app: 'library',
          build: 'b1',
          role: 'reader',
          action: 'open',
          preconditions: [],
          effects: ['navigation'],
          cleanup: 'context',
          observed: 'catalog opens',
        },
      },
    ]
    const change = {
      incident,
      contract: job.contract.digest,
      path,
      base: digest(source),
      role: 'button',
      from: 'Open',
      to: 'Browse',
    }
    const plan: ProofPlan = {
      candidate: digest('prior'),
      source: job.contract.revision,
      deployment: first.deployment,
      control: 'catalog opens',
      anchor: first.binding,
      checks: [
        {
          ...first.binding,
          ac: 'AC1',
          source: 'Catalog',
          expected: first.expected,
          channel: 'browser',
          prerequisites: ['catalog opens'],
        },
      ],
    }
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.setContent(html)
    write(consumer, path, source.replace("'Open'", '"Browse"'))
    const local = pinLocal(consumer)
    const apply = () =>
      repair(store, job, change, plan, {
        ...host,
        async identify({ to }) {
          const button = page.getByRole('button', { name: to, exact: true })
          return { count: await button.count(), sameElement: await button.isVisible() }
        },
        async collect(bundle) {
          assert.equal(bundle.digest, local.digest)
          return original.expected.map((test) => ({ ...test, title: first.binding.title }))
        },
        async permit() {
          return true
        },
        async probe({ deployment }) {
          return { deployment, passed: await page.getByRole('heading').isVisible() }
        },
        async execute({ matrix, data }) {
          const report = await runner.run(local, job.target, matrix)
          const attempt = report.attempts[0]!
          return {
            report,
            data,
            cleanup: data,
            observations: [
              {
                id: attempt.id,
                retry: 0,
                assertion,
                actual: await page.getByRole('heading').innerText(),
                status: 'failed',
                strength: 'direct',
                coverage: 'complete',
                video: [],
              },
            ],
          }
        },
      })
    plan.checks[0]!.expected = 'Empty catalog'
    await assert.rejects(apply(), /006/)
    plan.checks[0]!.expected = first.expected
    const result = await apply()
    t.after(() => rmSync(dirname(result.candidate.bundle.root), { recursive: true, force: true }))
    const { packet } = result.proof
    assert.equal(packet.verdict, 'failed', JSON.stringify(packet.runs))
    assert.equal(packet.comparison, 'triage', JSON.stringify(packet.runs))
    assert.ok(packet.runs.every((r) => r.report?.attempts[0]?.assertion === 'catalog heading'))
    const attempts = anchorAttempts(store, result.proof.ref, [path])
    const regression = diagnose(store, attempts)[0]!.group
    assert.equal(regression.cause, 'assertion')
    assert.equal(regression.incidents[0]?.reruns.length, 2)
    assert.equal(regression.incidents[0]?.unstable, false)
    assert.equal(readFileSync(join(job.root, path), 'utf8'), source)
    assert.deepEqual(JSON.parse(store.read(first.evidence).toString()), original)
    await assert.rejects(apply(), /EEXIST/)
  },
)
