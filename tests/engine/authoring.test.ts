import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import type { AnalystFinding, SpecProposal } from '@tickettest/contracts'
import { author, context, paths, stage, verifyCandidate, type Job, type Host } from '@tickettest/authoring'
import { catalog } from '@tickettest/helpers'
import { reconcile } from '@tickettest/intelligence'
import { pinLocal } from '@tickettest/runner'
import { Broker, FakeSession } from '@tickettest/sessions'
import { evidence, seal, source } from '@tickettest/trackers'

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'spec-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
function write(root: string, path: string, contents: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), contents)
}
const read = (path: string) => readFileSync(join('.plan/example', path), 'utf8')
const helper = 'support/library.ts'
const existing = 'tests/library.spec.ts'
const heading = "await expect(page.getByRole('heading')).toHaveText('All titles')"
const rows = "await expect(page.getByRole('listitem')).toHaveCount(3)"
const spec = (assertion: string) => `import { test, expect } from '@playwright/test'

test('AC1 catalog', async ({ page }) => {
  await page.goto('/')
  ${assertion}
})
`
function fixture(t: TestContext, number = 42, expected = ['All titles'], approve = true) {
  const root = workspace(t)
  const bug = number === 17
  const ref = source({
    provider: bug ? 'github' : 'ado',
    host: bug ? 'github.com' : 'dev.azure.com',
    scope: 'library',
    sourceId: String(number),
    number,
    alias: 'demo/library',
  })
  const s = seal({
    schema: 1,
    ref,
    aliases: [ref.alias],
    title: 'Catalog',
    captured: '2026-12-12T00:00:00Z',
    kind: bug ? 'bug' : 'story',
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
        text: expected.join('; '),
        author: '7',
      }),
    ],
  })
  const finding: AnalystFinding = {
    actor: 'reader',
    action: bug ? 'reopen bookmark' : 'clear search',
    preconditions: [],
    observed: null,
    priority: 'normal',
    outcomes: expected.map((expectation, i) => ({
      key: (bug ? 'BUG' : 'AC') + (i + 1),
      expectation,
      excluded: [],
      negative: false,
      observable: 'ui',
      coverage: 'required',
    })),
  }
  const analysis = {
    ticket: ref.canonical,
    revision: s.revision,
    questions: [],
    findings: [{ ...finding, sources: ['body'] }],
  }
  const policy = { projects: ['chromium'], verifiedOwners: ['7'], criteria: ['body'] }
  const initial = reconcile(s, analysis, policy)
  const contract = approve
    ? reconcile(
        s,
        analysis,
        policy,
        undefined,
        initial.claims.map((c) => ({
          owner: '7',
          scope: c.scope,
          source: 'body',
          answer: c.expectation!,
          observable: 'ui' as const,
        })),
      )
    : initial
  const files = new Map([[existing, spec(heading)]])
  const job: Job = {
    root,
    ref,
    contract,
    target: { build: 'b1' },
    files,
    current: [existing],
    example: spec(heading),
    fixtures: {},
    observations: [],
    helpers: [],
  }
  write(root, existing, spec(heading))
  const proposal: SpecProposal = {
    input: context(job).input,
    selections: [
      {
        path: existing,
        title: 'AC1 catalog',
        mode: 'reuse',
        rationale: 'Same reader and catalog',
      },
    ],
    bindings: [{ path: existing, title: 'AC1 catalog', claim: contract.claims[0]!.id, assertion: heading }],
    changes: [],
  }
  return { job, files, proposal }
}
const host: Host = {
  async review() {
    return 'Reader, starting catalog and observable heading reviewed'
  },
  async collect(_, matrix) {
    return matrix.paths.map((path) => ({
      path,
      title: 'AC1 catalog',
      project: 'chromium',
      browser: 'chromium',
      id: 'catalog',
    }))
  },
}
async function candidate(t: TestContext, job: Job, proposal: SpecProposal, checks = host) {
  const result = await stage(job, proposal, checks)
  const dir = dirname(result.bundle.root)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return verifyCandidate(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')))
}

test('two tickets reuse the same test, blocked outcomes stay private', async (t) => {
  for (const number of [42, 43]) {
    const { job, proposal } = fixture(t, number)
    if (number === 42)
      assert.equal(proposal.input, '14cbe5a7bba9e857694cca45ec1c0cad85932acebd8156a82688f4fe67f4fa1c')
    const result = await candidate(t, job, proposal)
    assert.equal(result.expected[0]!.id, 'catalog')
    assert.deepEqual(result.proposal.changes, [])
    assert.equal(result.bundle.digest, pinLocal(job.root).digest)
    write(result.bundle.root, existing, 'changed')
    assert.throws(() => verifyCandidate(result), /Changed candidate/)
  }
  const { job } = fixture(t, 42, ['unresolved outcome'], false)
  assert.equal(context(job).sources.get('context')!.includes('unresolved outcome'), false)
  assert.deepEqual(await author(job, new Broker(job.root, {})), {
    kind: 'blocked',
    blocked: [job.contract.claims[0]!.id],
  })
})

test('extension preserves earlier assertions and rejects unrelated edits', async (t) => {
  const { job, proposal } = fixture(t, 42, ['Three books'])
  proposal.selections[0]!.mode = 'extend'
  proposal.bindings[0]!.assertion = rows
  const change = {
    path: existing,
    base: context(job).current[0]!.base,
    contents: spec(heading + '\n  ' + rows),
  }
  proposal.changes.push(change)
  const result = await candidate(t, job, proposal)
  assert.equal(readFileSync(join(result.bundle.root, existing), 'utf8'), change.contents)
  change.contents = spec(rows)
  await assert.rejects(stage(job, proposal, host), /lost coverage/)
})

test('temporary typo check is private, source and inventory are pinned', async (t) => {
  const { job, proposal } = fixture(t)
  const before = pinLocal(job.root)
  const path = paths(job.ref).temporary
  Object.assign(proposal.selections[0]!, { path, mode: 'temporary' })
  proposal.bindings[0]!.path = path
  proposal.changes.push({ path, base: null, contents: spec(heading) })
  const result = await candidate(t, job, proposal)
  assert.equal(result.bundle.trust, 'generated')
  assert.deepEqual(pinLocal(job.root), before)
  await assert.rejects(
    stage(job, proposal, {
      ...host,
      async collect(...args) {
        const list = await host.collect(...args)
        return [...list, ...list]
      },
    }),
    /Duplicate/,
  )
  await assert.rejects(
    stage(job, proposal, {
      ...host,
      async collect(...args) {
        write(job.root, existing, 'team edit')
        return host.collect(...args)
      },
    }),
    /Stale source/,
  )
})

test('reject invalid assertions, paths, imports, types and control flow before collection', async (t) => {
  const { job, proposal } = fixture(t)
  const path = paths(job.ref).create
  Object.assign(proposal.selections[0]!, { path, mode: 'create' })
  proposal.bindings[0]!.path = path
  const change = { path, base: null, contents: spec(heading) }
  proposal.changes.push(change)
  let called = false
  const checks = {
    ...host,
    async collect() {
      called = true
      return []
    },
  }
  for (const contents of [
    '',
    'if (false) ' + heading,
    'try { ' + heading + ' } catch {}',
    'expect(true).toBe(true)',
    'await page.waitForTimeout(30)\n  ' + heading,
    heading + '.catch(() => {})',
    rows,
  ]) {
    change.contents = spec(contents)
    await assert.rejects(stage(job, proposal, checks))
  }
  for (const source of [
    spec(heading).replace('test(', 'test.only('),
    spec(heading).replace('test(', 'test.skip('),
    spec(heading).replace('@playwright/test', '@tickettest/core'),
    "import {} from '@tickettest/core'\n" + spec(heading),
    spec(heading).replace("goto('/')", 'goto(1)'),
  ]) {
    change.contents = source
    await assert.rejects(stage(job, proposal, checks))
  }
  change.path = 'playwright.config.ts'
  await assert.rejects(stage(job, proposal, checks))
  assert.equal(called, false)
})

for (const number of [42, 17])
  test(
    'recorded miniature ' + number + ' exports a standalone project',
    {
      skip: !process.env.TICKETTEST_BROWSER,
    },
    async (t) => {
      const story = number === 42
      const golden = read('tests/' + (story ? 'ado-books-42' : 'gh-library-17') + '.spec.ts')
      const contents = golden.replace('../support/library', '../../../support/library')
      const title = contents.match(/test\('([^']+)'/)![1]!
      const assertions = contents.match(/(?:await )?expect\([\s\S]*?\)\.?(?:\s*\.)?to\w+\([^\n]+/g)!
      assert.equal(assertions.length, 4)
      const { job, files } = fixture(
        t,
        number,
        story
          ? ['Only Atlas', 'All titles', 'Empty query', 'Restored catalog']
          : ['Literal heading', 'Exact result', 'Decoded query', 'Reopened result'],
      )
      const path = paths(job.ref).create
      files.clear()
      job.current = []
      for (const file of [
        helper,
        'support/site.mjs',
        'package.json',
        'package-lock.json',
        'playwright.config.ts',
      ]) {
        const text =
          file === 'playwright.config.ts'
            ? read(file).replace('retries: 0', "projects: [{ name: 'chromium' }], retries: 0")
            : read(file)
        files.set(file, text)
        write(job.root, file, text)
      }
      job.helpers = [
        {
          decision: 'reuse',
          callers: [path],
          descriptor: {
            ...catalog(files)[0]!,
            suite: 'books',
            app: 'library',
            role: 'reader',
            build: 'b1',
            action: 'search',
            preconditions: [],
            effects: ['navigation'],
            cleanup: 'context',
            observed: 'results',
          },
        },
      ]
      const recorded = new FakeSession()
      recorded.propose = async (request) => {
        const data = JSON.parse(request.inputs.find((i) => i.id === 'context')!.text)
        assert.deepEqual(
          data.approved.map((c: { key: string }) => c.key).sort(),
          [1, 2, 3, 4].map((i) => (story ? 'AC' : 'BUG') + i),
        )
        const bindings = job.contract.claims.map((c) => ({
          claim: c.id,
          path,
          title,
          assertion: assertions[Number(c.key.slice(-1)) - 1],
        }))
        return {
          protocol: 1,
          schema: request.schema,
          role: request.role,
          inputDigest: request.inputDigest,
          questions: [],
          changes: [{ path, contents, claims: request.requiredClaims }],
          findings: [
            {
              citations: ['context'],
              text: JSON.stringify({
                bindings,
                selections: [{ path, title, mode: 'create', rationale: 'Independent recurring flow' }],
              }),
            },
          ],
        }
      }
      const draft = await author(job, new Broker(job.root, { author: recorded }))
      assert.equal(draft.kind, 'proposal')
      const consumer = workspace(t)
      function playwright(...args: string[]) {
        const run = spawnSync(
          process.execPath,
          ['node_modules/@playwright/test/cli.js', 'test', '--reporter=json', ...args],
          {
            cwd: consumer,
            encoding: 'utf8',
            timeout: 60000,
            env: {
              PATH: process.env.PATH,
              HOME: process.env.HOME,
              PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
            },
          },
        )
        assert.equal(run.status, 0, run.stderr + run.stdout)
        return JSON.parse(run.stdout).suites[0].specs[0]
      }
      const result = await candidate(t, job, draft.proposal, {
        ...host,
        async collect(bundle) {
          assert.equal(readFileSync(join(bundle.root, path), 'utf8'), contents)
          cpSync(bundle.root, consumer, { recursive: true })
          for (const pkg of ['@playwright/test', 'playwright', 'playwright-core'])
            cpSync(resolve('node_modules', pkg), join(consumer, 'node_modules', pkg), { recursive: true })
          const listed = playwright('--list')
          return [
            {
              path,
              title: listed.title,
              id: listed.id,
              project: listed.tests[0].projectName,
              browser: 'chromium',
            },
          ]
        },
      })
      const executed = playwright()
      assert.equal(executed.id, result.expected[0]!.id)
      assert.equal(executed.tests[0].results[0].status, 'passed')
    },
  )

test('PR inference retains provenance and never resolves a blocked claim', async (t) => {
  const { job, proposal } = fixture(t, 17, ['Unknown intent'], false)
  const impact = ['PR #9', 'catalog heading']
  const claim = job.contract.claims[0]!.id
  job.regressions = [
    { claim, impact, inferred: { expectation: 'All titles', evidence: job.contract.revision } },
  ]
  proposal.input = context(job).input
  proposal.bindings[0]!.impact = impact
  await assert.rejects(stage(job, proposal, host), /temporary/)
  const path = paths(job.ref).temporary
  Object.assign(proposal.selections[0]!, { path, mode: 'temporary' })
  proposal.bindings[0]!.path = path
  proposal.changes.push({ path, base: null, contents: spec(heading) })
  const result = await candidate(t, job, proposal)
  assert.deepEqual(result.blocked, [claim])
  assert.deepEqual(result.regressions, job.regressions)
})

test('missing capability goes through the same broker and binds the checked winner', async (t) => {
  const { job, proposal } = fixture(t)
  const caller = paths(job.ref).create
  const path = 'tests/support/search.ts'
  const action = {
    suite: 'books',
    app: 'library',
    build: 'b1',
    role: 'reader',
    action: 'open',
    args: [{ name: 'page', type: 'Page' }],
    preconditions: [],
    effects: ['navigation'],
    cleanup: 'context',
  }
  job.missing = [
    { request: { ...action, callers: [caller], complexSetup: true }, path, locators: [], routes: ['/'] },
  ]
  const contents =
    "import type { Page } from '@playwright/test'\nexport async function open(page: Page): Promise<void> { await page.goto('/') }"
  const session = new FakeSession()
  session.propose = async (request) => {
    const helper = request.role === 'helper-author'
    return {
      protocol: 1,
      role: request.role,
      schema: request.schema,
      inputDigest: request.inputDigest,
      questions: helper ? [] : ['helper:open'],
      changes: helper ? [{ path, contents, claims: [] }] : [],
      findings: helper
        ? [
            {
              text: JSON.stringify({ example: 'open(page)', positive: 'Catalog', failure: 'Missing page' }),
              citations: ['capability'],
            },
          ]
        : [],
    }
  }
  const response = await author(job, new Broker(job.root, { author: session, 'helper-author': session }))
  assert.equal(response.kind, 'helper')
  const descriptor = { ...action, ...catalog(new Map([[path, contents]]))[0]!, observed: 'Catalog' }
  job.helpers = [{ decision: 'staged', callers: [caller], descriptor, patch: response.proposal }]
  delete job.missing
  proposal.input = context(job).input
  Object.assign(proposal.selections[0]!, { path: caller, mode: 'create' })
  proposal.bindings[0]!.path = caller
  const change = {
    path: caller,
    base: null,
    contents: "import { open } from '../../support/search'\n" + spec(heading),
  }
  proposal.changes.push(change)
  await assert.rejects(stage(job, proposal, host), /Missing caller binding/)
  change.contents = change.contents.replace("page.goto('/')", 'open(page)')
  const result = await candidate(t, job, proposal)
  assert.equal(readFileSync(join(result.bundle.root, path), 'utf8'), contents)
})
