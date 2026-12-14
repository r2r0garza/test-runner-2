import { spawnSync } from 'node:child_process'
import { serialize } from 'node:v8'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { context, paths } from '@tickettest/authoring'
import type { CandidateBundle, ProofPlan, ReviewDecision, RunReport } from '@tickettest/contracts'
import { Artifacts, digest } from '@tickettest/core'
import { pinLocal, PlaywrightRunner } from '@tickettest/runner'
import {
  playback,
  promote,
  qualify,
  recordingIndex,
  recover,
  review,
  timeline,
  type ProofHost,
  type PromotionHost,
} from '@tickettest/verification'
import {
  candidate,
  existing,
  fixture,
  heading,
  host,
  read,
  rows,
  spec,
  workspace,
  write,
} from './spec-fixture.js'

function planFor(c: CandidateBundle): ProofPlan {
  const deployment = {
    app: 'library',
    environment: 'DEV',
    build: 'b1',
    services: { api: 's1' },
    tenant: 'books',
    role: 'reader',
    flags: {},
    fixture: 'three books',
  }
  return {
    candidate: c.digest,
    source: c.source!,
    deployment,
    control: 'catalog opens',
    contrast: { kind: 'historical', deployment: { ...deployment, build: 'bad' } },
    anchor: c.proposal.bindings[0]!,
    checks: c.proposal.bindings.map((b) => ({
      ...b,
      ac: 'AC1',
      source: 'Catalog',
      expected: 'All titles',
      channel: 'browser',
      prerequisites: ['catalog opens'],
    })),
  }
}

function fake(red: (build: string) => boolean = (build: string) => build === 'bad'): ProofHost {
  return {
    async permit() {
      return true
    },
    async probe({ deployment }) {
      return { deployment, passed: true }
    },
    async execute({ data, deployment: { build }, matrix }, c) {
      const failed = red(build)
      const expected = c.expected.filter((t) => t.project === matrix.projects[0])
      const status = failed ? 'failed' : 'passed'
      const report: RunReport = {
        version: 1,
        digest: c.bundle.digest,
        target: { build },
        matrix,
        verdict: status,
        errors: [],
        expected: expected.map(({ title, ...t }) => t),
        attempts: expected.map((t) => {
          const location = { file: t.path, line: 5, column: 10 }
          return {
            ...t,
            status,
            expectedStatus: 'passed',
            started: new Date().toISOString(),
            durationMs: 100,
            retry: 0,
            errors: failed ? ['red'] : [],
            location,
            attachments: [],
            assertion: failed ? 'catalog heading' : undefined,
            steps: [{ location, failed, startMs: 5, endMs: 10 }],
          }
        }),
      }
      return {
        report,
        data,
        cleanup: data,
        observations: expected.map((t) => ({
          id: t.id,
          retry: 0,
          assertion: c.proposal.bindings[0]!.assertion,
          actual: failed ? 'Results' : 'All titles',
          status,
          strength: 'direct' as const,
          coverage: 'complete' as const,
          video: [],
        })),
      }
    },
  }
}

test('comparable history, isolated contrast, new deployments and fresh data', async (t) => {
  const { job, proposal } = fixture(t, 42, ['All titles'], true, 'ui', ['chromium', 'mobile'])
  const c = await candidate(t, job, proposal, {
    ...host,
    async collect(bundle, matrix) {
      const [test] = await host.collect(bundle, matrix)
      return [test!, { ...test!, project: 'mobile', id: 'mobile' }]
    },
  })
  const store = new Artifacts(workspace(t))
  const plan = planFor(c)
  const { packet } = await qualify(c, plan, fake(), store)
  assert.equal(packet.comparison, 'verified')
  assert.equal(new Set(packet.runs.map((r) => r.data)).size, 5)
  assert.equal(review(packet).criteria[0]?.passed, true)
  assert.equal(
    (
      await qualify(
        c,
        plan,
        fake(() => false),
        store,
      )
    ).packet.comparison,
    'both-green',
  )
  assert.equal(
    (
      await qualify(
        c,
        plan,
        fake(() => true),
        store,
      )
    ).packet.comparison,
    'triage',
  )
  assert.equal(
    (
      await qualify(
        c,
        plan,
        fake((b) => b === 'b1'),
        store,
      )
    ).packet.comparison,
    'regression',
  )
  const sim = fake()
  const execute = sim.execute
  sim.execute = async (trial, c) => fake(() => !!trial.fault).execute(trial, c)
  plan.contrast = { kind: 'simulation', deployment: plan.deployment, isolated: true, fault: 'clear' }
  assert.equal((await qualify(c, plan, sim, store)).packet.comparison, 'simulated')
  delete plan.contrast
  let i = 0
  assert.equal(
    (
      await qualify(
        c,
        plan,
        fake(() => !i++),
        store,
      )
    ).packet.comparison,
    'unstable',
  )
  for (const environment of ['TEST', 'STAGE', 'TEST']) {
    plan.deployment = { ...plan.deployment, environment, build: 'b' + i++ }
    const result = await qualify(c, plan, { ...fake(), execute }, store)
    assert.equal(result.packet.comparison, 'unproven')
    assert.ok(result.packet.runs.every((r) => r.report?.target.build === plan.deployment.build))
  }
  const denied = await qualify(
    c,
    plan,
    {
      ...fake(),
      async permit() {
        return false
      },
    },
    store,
  )
  assert.equal(denied.packet.runs.length, 1)
  assert.equal(denied.packet.verdict, 'incomplete')
})

test('invalid controls, wrong assertion, retries, setup, browser loss and missing cleanup cannot verify', async (t) => {
  const { job, proposal } = fixture(t)
  const c = await candidate(t, job, proposal)
  const store = new Artifacts(workspace(t))
  const plan = planFor(c)
  for (const fault of ['permission', 'tenant', 'build']) {
    let executed = false
    const { packet } = await qualify(c, plan, {
      ...fake(),
      async permit() {
        return fault !== 'permission'
      },
      async probe({ deployment }) {
        return { passed: true, deployment: { ...deployment, [fault]: 'other' } }
      },
      async execute() {
        executed = true
        throw Error('Unexpected execution')
      },
    }, store)
    assert.equal(executed, false)
    assert.deepEqual(packet.runs[0]?.gaps, [
      fault === 'permission' ? 'Target permission missing' : 'Control or deployment mismatch',
    ])
  }
  for (const fault of ['wrong', 'retry', 'setup', 'browser', 'cleanup', 'build', 'partial', 'data']) {
    const result = await qualify(
      c,
      plan,
      {
        ...fake(),
        async execute(trial, c) {
          const r = await fake().execute(trial, c)
          const a = r.report.attempts[0]!
          if (fault === 'wrong') a.steps![0]!.location.line++
          if (fault === 'retry') a.retry = 1
          if (fault === 'setup') delete a.steps
          if (fault === 'browser') r.report.errors.push('Missing browser')
          if (fault === 'cleanup') r.cleanup = null
          if (fault === 'build') r.report.target.build = 'previous'
          if (fault === 'partial')
            Object.assign(r.observations[0]!, {
              strength: 'indirect',
              coverage: 'partial',
              gap: 'storage unknown',
            })
          if (fault === 'data') r.data = 'reused'
          return r
        },
      },
      store,
    )
    assert.equal(result.packet.comparison, 'inconclusive', fault)
    assert.equal(result.packet.incomplete, true)
    if (fault === 'cleanup' || fault === 'data') assert.equal(result.packet.runs.length, 1)
  }
})

test('API contract, optional refund and incidental failures preserve independent outcomes', async (t) => {
  const { job, files, proposal } = fixture(t, 42, ['HTTP 200'], true, 'request')
  const assertion = "expect((await request.get('/books')).status()).toBe(200)"
  const contents = spec(assertion).replace('{ page }', '{ request }').replace("await page.goto('/')", '')
  files.set(existing, contents)
  write(job.root, existing, contents)
  proposal.bindings[0]!.assertion = assertion
  proposal.input = context(job).input
  const c = await candidate(t, job, proposal)
  const store = new Artifacts(workspace(t))
  const plan = planFor(c)
  delete plan.contrast
  plan.checks[0]!.channel = 'api'
  plan.checks[0]!.expected = 'HTTP 200'
  const evidence = store.put(Buffer.from('observed refund failure'))
  const api = (response: string): ProofHost => ({
    ...fake(),
    async execute(trial, c) {
      const r = await fake().execute(trial, c)
      Object.assign(r.observations[0]!, {
        video: 'inapplicable',
        request: { method: 'GET', route: '/books', status: 200, response },
      })
      return r
    },
  })
  const unsafe = await qualify(c, plan, api('Bearer synthetic-secret'), store)
  assert.equal(unsafe.packet.incomplete, true)
  assert.ok(unsafe.packet.runs[0]?.gaps.includes('Unsafe observation withheld'))
  assert.ok(!store.read(unsafe.ref).includes('synthetic-secret'))
  const { packet, ref } = await qualify(
    c,
    plan,
    api('All titles'),
    store,
    [
      { kind: 'optional', result: 'unverified', observed: 'Refund unknown', run: 'one', ticket: c.ticket },
      {
        kind: 'incidental',
        result: 'failed',
        observed: 'Refund failed',
        evidence,
        run: 'two',
        ticket: c.ticket,
      },
    ],
  )
  const retained = JSON.parse(store.read(ref).toString()).runs[0].observations[0]
  assert.equal(retained.video, 'inapplicable')
  assert.deepEqual(retained.request, { method: 'GET', route: '/books', status: 200, response: 'All titles' })
  assert.equal(packet.verdict, 'passed')
  assert.deepEqual(
    review(packet).findings.map((f) => [f.result, f.recommendation]),
    [
      ['unverified', 'observation'],
      ['failed', 'separate bug'],
    ],
  )
})

test(
  'private temporary browser evidence survives cleanup and storage faults preserve red attempts',
  { skip: !process.env.TICKETTEST_BROWSER },
  async (t) => {
    const { job, files, proposal } = fixture(t)
    const path = paths(job.ref).temporary
    Object.assign(proposal.selections[0]!, { path, mode: 'temporary' })
    proposal.bindings[0]!.path = path
    const recording = readFileSync('packages/runner/fixtures/record.ts', 'utf8')
    files.set('tests/record.ts', recording)
    write(job.root, 'tests/record.ts', recording)
    job.fixtures['tests/record.ts'] = 'page'
    proposal.bindings.push({ ...proposal.bindings[0]!, assertion: rows })
    const contents = spec(heading + '\n  await page.reload()\n  ' + rows).replace(
      '@playwright/test',
      '../../record',
    )
    proposal.changes.push({ path, contents, base: null })
    const config = "export default { projects:[{name:'chromium'}], use:{video:'on'}, expect:{timeout:500} }"
    files.set('playwright.config.ts', config)
    write(job.root, 'playwright.config.ts', config)
    proposal.input = context(job).input
    const consumer = workspace(t)
    const store = new Artifacts(workspace(t))
    const { site } = await import(pathToFileURL(resolve('.plan/example/support/site.mjs')).href)
    const server = site().listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      server.close()
    })
    const target = { build: 'b1', url: 'http://127.0.0.1:' + server.address().port }
    const runner = new PlaywrightRunner(undefined, undefined, {
      authorizedSynthetic: true,
      retain: (bytes) => store.put(bytes),
    })
    const c = await candidate(t, job, proposal, {
      ...host,
      async collect(bundle, matrix) {
        assert.equal(readFileSync(join(bundle.root, path), 'utf8'), contents)
        cpSync(bundle.root, consumer, { recursive: true })
        for (const pkg of ['@playwright/test', 'playwright', 'playwright-core'])
          cpSync(resolve('node_modules', pkg), join(consumer, 'node_modules', pkg), { recursive: true })
        const report = await runner.run(pinLocal(consumer), target, matrix)
        assert.equal(report.verdict, 'passed', JSON.stringify(report))
        return report.expected.map((t) => ({ ...t, title: 'AC1 catalog' }))
      },
    })
    const plan = planFor(c)
    delete plan.contrast
    Object.assign(plan.deployment, target)
    const { packet } = await qualify(
      c,
      plan,
      {
        ...fake(),
        async execute({ matrix, data }, c) {
          const report = await runner.run(pinLocal(consumer), target, matrix)
          const attempt = report.attempts[0]!
          return {
            report,
            data,
            cleanup: data,
            observations: c.proposal.bindings.map(({ assertion }, index) => ({
              id: attempt.id,
              retry: 0,
              assertion,
              actual: index ? 'Three rows' : 'All titles',
              status: 'passed' as const,
              strength: 'direct' as const,
              coverage: 'complete' as const,
              video: timeline(attempt, index, data, index ? 'Reloaded catalog' : 'Catalog heading'),
            })),
          }
        },
      },
      store,
    )
    assert.equal(packet.verdict, 'passed', JSON.stringify(packet.runs[0]))
    write(consumer, path, contents.replace('All titles', 'Wrong'))
    const failed = await runner.run(pinLocal(consumer), target, c.matrix)
    assert.equal(failed.verdict, 'failed')
    const failureClips = timeline(failed.attempts[0]!, 0, 'red', 'Catalog mismatch')
    assert.equal(failureClips.length, 1)
    await playback(store, failureClips)
    const broken = new PlaywrightRunner(undefined, undefined, {
      authorizedSynthetic: true,
      retain() {
        throw Error('storage')
      },
    })
    const red = await broken.run(pinLocal(consumer), target, c.matrix)
    assert.equal(red.attempts[0]?.status, 'failed')
    assert.equal(red.verdict, 'incomplete')
    assert.ok(red.errors.includes('Video retention failed'))
    write(consumer, path, contents.replace(heading, 'process.exit(3)'))
    const interrupted = await runner.run(pinLocal(consumer), target, c.matrix)
    assert.equal(interrupted.verdict, 'incomplete')
    rmSync(consumer, { recursive: true })
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ offline: true })
      await page.setContent(recordingIndex(packet, store))
      assert.equal(await page.getByRole('button').count(), 6)
      const clips = packet.runs.flatMap((run) =>
        run.observations.flatMap((o) => o.video === 'inapplicable' ? [] : o.video),
      )
      assert.equal(clips.length, 6)
      for (const [i, clip] of clips.entries()) {
        const button = page.getByRole('button').nth(i)
        assert.ok((await button.innerText()).endsWith(`(${clip.startMs / 1000}–${clip.endMs / 1000}s)`))
        await button.click()
        await page.waitForFunction(() => document.querySelector('video')!.readyState >= 2)
        await page.locator('video').evaluate((v: HTMLVideoElement, time) => {
          v.pause()
          v.currentTime = time
        }, (clip.startMs + clip.endMs) / 2000)
        await page.locator('strong').filter({ hasText: 'AC1 · ' + clip.caption }).waitFor({ timeout: 3000 })
      }
    } finally {
      await browser.close()
    }
    const clips = packet.runs[0]!.observations[0]!.video
    assert.ok(clips !== 'inapplicable')
    await playback(store, clips)
    await assert.rejects(playback(store, [{ ...clips[0]!, video: store.put(Buffer.from('broken')) }]))
  },
)

test('promotion checks late edits, clean replay and explicit known-red review', async (t) => {
  for (const known of [true, false]) {
    const { job, proposal } = fixture(t)
    const path = paths(job.ref).create
    Object.assign(proposal.selections[0]!, { path, mode: 'create' })
    proposal.bindings[0]!.path = path
    proposal.changes.push({ path, base: null, contents: spec(heading) })
    const c = await candidate(t, job, proposal)
    const plan = planFor(c)
    const store = new Artifacts(workspace(t))
    const { packet, ref } = await qualify(
      c,
      plan,
      fake(() => known),
      store,
    )
    const approval: ReviewDecision = {
      packet: ref.digest,
      reviewer: 'owner',
      candidate: c.digest,
      source: plan.source,
      decision: 'accept',
    }
    let source = plan.source
    const replay: PromotionHost = {
      async current() {
        return { source, deployment: plan.deployment, permitted: true }
      },
      async replay(bundle) {
        assert.notEqual(bundle.root, job.root)
        assert.equal(readFileSync(join(bundle.root, path), 'utf8'), spec(heading))
        assert.equal(pinLocal(bundle.root).digest, c.bundle.digest)
        return { control: true, cleanup: 'released', report: packet.runs[1]!.report! }
      },
    }
    const apply = (host = replay) => promote(job, c, store, ref, approval, host)
    if (known) {
      await assert.rejects(apply(), /Invalid/)
      approval.decision = 'known-defect'
      approval.defect = { issue: '42', owner: 'reader', signature: 'catalog heading', reviewBy: '2099-01-01' }
    }
    await assert.rejects(
      apply({
        ...replay,
        async replay(...args) {
          source = digest('late edit')
          return replay.replay(...args)
        },
      }),
      /Stale/,
    )
    assert.equal(existsSync(join(job.root, path)), false)
    source = plan.source
    await assert.rejects(
      apply({
        ...replay,
        async replay(...args) {
          return { ...(await replay.replay(...args)), cleanup: '' }
        },
      }),
      /replay/,
    )
    assert.equal(existsSync(join(job.root, path)), false)
    const result = await apply()
    assert.equal(result.verdict, known ? 'failed' : 'passed')
    assert.equal(readFileSync(join(job.root, path), 'utf8'), spec(heading))
    assert.deepEqual(await recover(job.root), [])
  }
})

test('a terminated promotion releases its lock and recovery preserves an intervening edit', async (t) => {
  const { job, files, proposal } = fixture(t)
  const second = 'tests/second.spec.ts'
  job.current.push(second)
  files.set(second, spec(heading))
  write(job.root, second, spec(heading))
  const ctx = context(job)
  proposal.input = ctx.input
  const contents = spec(heading + '\n  ' + rows)
  proposal.selections = ctx.current.map(({ path }) => ({ ...proposal.selections[0]!, path, mode: 'extend' }))
  proposal.bindings = ctx.current.map(({ path }) => ({ ...proposal.bindings[0]!, path, assertion: rows }))
  proposal.changes = ctx.current.map(({ path, base }) => ({ path, base, contents }))
  const c = await candidate(t, job, proposal, {
    ...host,
    async collect(bundle, matrix) {
      return (await host.collect(bundle, matrix)).map((test) => ({ ...test, id: test.path }))
    },
  })
  const plan = planFor(c)
  delete plan.contrast
  const root = workspace(t)
  const { ref, packet } = await qualify(c, plan, {
    ...fake(),
    async execute(trial, candidate) {
      const result = await fake().execute(trial, candidate)
      for (const a of result.report.attempts) a.steps![0]!.location.line = 6
      return result
    },
  }, new Artifacts(root))
  assert.equal(packet.verdict, 'passed', JSON.stringify(packet.runs[0]))
  // Exit inside the real replacement loop, before finally can reconcile the journal.
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs'
    import { deserialize } from 'node:v8'
    import { syncBuiltinESMExports } from 'node:module'
    import { promote } from '@tickettest/verification'
    import { Artifacts } from '@tickettest/core'
    const { job, c, root, ref, plan } = deserialize(fs.readFileSync(0))
    const link = fs.linkSync
    fs.linkSync = (from, to) => {
      link(from, to)
      if (from.endsWith('0.new')) process.exit(73)
    }
    syncBuiltinESMExports()
    await promote(job, c, new Artifacts(root), ref, {
      packet: ref.digest, reviewer: 'QA', candidate: c.digest, source: plan.source, decision: 'accept'
    }, { current: async () => ({ source: plan.source, deployment: plan.deployment, permitted: true }) })
  `], { input: serialize({ job, c, root, ref, plan }), timeout: 15000 })
  assert.equal(child.status, 73, child.stderr.toString())
  const first = join(job.root, existing)
  assert.equal(readFileSync(first, 'utf8'), contents)
  assert.equal(readFileSync(join(job.root, second), 'utf8'), spec(heading))
  writeFileSync(first, 'human edit')
  assert.deepEqual(await recover(job.root), [existing])
  assert.deepEqual(await recover(job.root), [])
  assert.equal(readFileSync(first, 'utf8'), 'human edit')
  assert.equal(readFileSync(join(job.root, second), 'utf8'), spec(heading))
})

test('recovery between replacements restores the old pair and keeps intervening human edits', async (t) => {
  for (const edited of [true, false]) {
    const root = workspace(t)
    const dir = join(root, '.tickettest/promotion/pending')
    mkdirSync(dir, { recursive: true })
    const entries = ['tests/one.spec.ts', 'tests/two.spec.ts'].map((path, i) => {
      write(root, path, 'old')
      writeFileSync(join(dir, i + '.new'), 'new')
      return { path, before: digest('old'), after: digest('new') }
    })
    writeFileSync(join(dir, 'journal.json'), JSON.stringify({ entries, id: 'interrupted', ticket: '42' }))
    const first = join(root, entries[0]!.path)
    renameSync(first, join(dir, '0.old'))
    linkSync(join(dir, '0.new'), first)
    if (edited) writeFileSync(first, 'human edit')
    assert.deepEqual(await recover(root), edited ? [entries[0]!.path] : [])
    assert.equal(readFileSync(first, 'utf8'), edited ? 'human edit' : 'old')
    assert.equal(readFileSync(join(root, entries[1]!.path), 'utf8'), 'old')
    assert.deepEqual(await recover(root), [])
  }
})

test(
  'miniature faults hit the sealed check and a weakened bookmark loses sensitivity',
  { skip: !process.env.TICKETTEST_BROWSER },
  async (t) => {
    const { site } = await import(pathToFileURL(resolve('.plan/example/support/site.mjs')).href)
    async function serve(fault?: string) {
      const server = site(fault).listen(0, '127.0.0.1')
      await once(server, 'listening')
      t.after(() => {
        server.close()
      })
      return 'http://127.0.0.1:' + server.address().port
    }
    const fixed = await serve()
    for (const [fault, label, weak] of [
      ['clear', 'AC1 clear restores catalog', false],
      ['encoding', 'BUG1 literal title survives submit', false],
      ['bookmark', 'BUG1 bookmark restores exact result', false],
      ['bookmark', 'BUG1 bookmark restores exact result', true],
    ] as const) {
      const bad = await serve(fault)
      const { job, files, proposal } = fixture(t)
      const consumer = workspace(t)
      const original = read('tests/' + (fault === 'clear' ? 'ado-books-42' : 'gh-library-17') + '.spec.ts')
      const assertion = original
        .match(/(?:await )?expect\([\s\S]*?\)\.?(?:\s*\.)?to\w+\([^\n]+/g)!
        .find((a) => a.includes(label))!
        .replace(weak ? "toHaveText(['C++ & Me'])" : 'never', 'toHaveCount(1)')
      const actions = read('support/library.ts')
        .split('  await page.goto')[1]!
        .split('\n}')[0]!
        .replace('.fill(title)', fault === 'clear' ? ".fill('Atlas')" : ".fill('C++ & Me')")
      const transition =
        fault === 'clear'
          ? "await page.getByRole('link', { name: 'Clear' }).click()"
          : fault === 'bookmark'
            ? "const bookmark = new URL(page.url())\n  await page.goto('/')\n  await page.goto(bookmark.href)"
            : ''
      const contents = spec(assertion).replace("('/')", actions + '\n  ' + transition)
      const config = "export default { projects:[{name:'chromium'}], expect:{timeout:600} }"
      for (const [path, text] of [
        [existing, contents],
        ['playwright.config.ts', config],
      ] as const) {
        write(job.root, path, text)
        write(consumer, path, text)
        files.set(path, text)
      }
      for (const pkg of ['@playwright/test', 'playwright', 'playwright-core'])
        cpSync(resolve('node_modules', pkg), join(consumer, 'node_modules', pkg), { recursive: true })
      const runner = new PlaywrightRunner()
      const local = pinLocal(consumer)
      proposal.input = context(job).input
      proposal.bindings[0]!.assertion = assertion
      const c = await candidate(t, job, proposal, {
        ...host,
        async collect(bundle, matrix) {
          assert.equal(bundle.digest, local.digest)
          const report = await runner.run(local, { url: fixed, build: 'b1' }, matrix)
          assert.equal(report.verdict, 'passed', JSON.stringify(report))
          return report.expected.map((test) => ({ ...test, title: 'AC1 catalog' }))
        },
      })
      const plan = planFor(c)
      plan.deployment.url = fixed
      plan.contrast = {
        kind: 'simulation',
        isolated: true,
        fault,
        deployment: { ...plan.deployment, url: bad },
      }
      const store = new Artifacts(workspace(t))
      const runtime: ProofHost = {
        async permit({ deployment }) {
          return deployment.url === fixed || deployment.url === bad
        },
        async probe({ deployment }) {
          const response = await fetch(deployment.url!)
          return { deployment, passed: response.ok && (await response.text()).includes('Library') }
        },
        async execute({ matrix, deployment: { url, build }, data }) {
          const report = await runner.run(local, { url, build }, matrix)
          const a = report.attempts[0]!
          return {
            report,
            data,
            cleanup: data,
            observations: [
              {
                id: a.id,
                retry: 0,
                assertion,
                status: a.status === 'passed' ? 'passed' : 'failed',
                actual: a.assertion ?? 'Matched',
                coverage: 'complete',
                strength: 'direct',
                video: [],
              },
            ],
          }
        },
      }
      const { packet } = await qualify(c, plan, runtime, store)
      assert.equal(packet.comparison, weak ? 'both-green' : 'simulated', JSON.stringify(packet.runs[0]))
      assert.equal(packet.runs[0]?.report?.attempts[0]?.assertion, weak ? undefined : label)
      if (fault === 'clear') {
        plan.deployment.url = bad
        delete plan.contrast
        const { ref } = await qualify(c, plan, runtime, store)
        const index = await promote(
          job,
          c,
          store,
          ref,
          {
            source: plan.source,
            packet: ref.digest,
            candidate: c.digest,
            decision: 'known-defect',
            reviewer: 'QA',
            defect: { owner: 'QA', signature: label, issue: '42', reviewBy: '2099-01-01' },
          },
          {
            async current() {
              return { source: plan.source, deployment: plan.deployment, permitted: true }
            },
            async replay(bundle, matrix, { url, build }) {
              assert.equal(bundle.digest, local.digest)
              cpSync(join(consumer, 'node_modules'), join(bundle.root, 'node_modules'), { recursive: true })
              const report = await runner.run(pinLocal(bundle.root), { url, build }, matrix)
              assert.equal(report.verdict, 'failed')
              return { control: (await fetch(url!)).ok, cleanup: 'context closed', report }
            },
          },
        )
        assert.equal(index.verdict, 'failed')
      }
    }
  },
)

test('one failed behavior and an unreached check leave the same AC failed and incomplete', async (t) => {
  const { job, files, proposal } = fixture(t)
  const contents = spec(heading + '\n  ' + rows)
  files.set(existing, contents)
  write(job.root, existing, contents)
  proposal.input = context(job).input
  proposal.bindings.push({ ...proposal.bindings[0]!, assertion: rows })
  const c = await candidate(t, job, proposal)
  const plan = planFor(c)
  const { packet } = await qualify(
    c,
    plan,
    fake(() => true),
    new Artifacts(workspace(t)),
  )
  assert.equal(packet.verdict, 'failed')
  assert.equal(packet.incomplete, true)
  const summary = review(packet)
  assert.equal(summary.firstFailure?.assertion, 'catalog heading')
  assert.equal(summary.criteria[0]?.passed, false)
  assert.equal(summary.criteria[0]?.behaviors[1]?.results[0]?.status, 'unreached')
  assert.match(packet.runs[1]!.gaps[0]!, /catalog opens/)
})

test('missing, mismatched and corrupt videos cannot certify a temporary check', async (t) => {
  const { job, proposal } = fixture(t)
  const path = paths(job.ref).temporary
  Object.assign(proposal.selections[0]!, { path, mode: 'temporary' })
  proposal.bindings[0]!.path = path
  proposal.changes.push({ path, contents: spec(heading), base: null })
  const c = await candidate(t, job, proposal)
  const store = new Artifacts(workspace(t))
  const plan = planFor(c)
  delete plan.contrast
  for (const fault of ['absent', 'mismatch', 'empty']) {
    const { packet } = await qualify(
      c,
      plan,
      {
        ...fake(),
        async execute(trial, candidate) {
          const result = await fake(() => true).execute(trial, candidate)
          const a = result.report.attempts[0]!
          if (fault !== 'absent') {
            a.pages = [0]
            const ref = store.put(Buffer.from(fault === 'empty' ? '' : 'other'))
            a.attachments.push({ name: 'video', contentType: 'video/webm', digest: digest(''), bytes: 0 })
            result.observations[0]!.video = [
              { video: ref, startMs: 0, endMs: 20, session: trial.data, page: 'one', caption: 'Heading' },
            ]
          }
          return result
        },
      },
      store,
    )
    assert.equal(packet.verdict, 'failed')
    assert.equal(packet.incomplete, true)
  }
})
