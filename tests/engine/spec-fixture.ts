import type { TestContext } from 'node:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import type { AnalystFinding, SpecProposal } from '@tickettest/contracts'
import { context, stage, verifyCandidate, type Job, type Host } from '@tickettest/authoring'
import { reconcile } from '@tickettest/intelligence'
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
function fixture(
  t: TestContext,
  number = 42,
  expected = ['All titles'],
  approve = true,
  observable: 'ui' | 'request' = 'ui',
  projects = ['chromium'],
) {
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
      observable,
      coverage: 'required',
    })),
  }
  const analysis = {
    ticket: ref.canonical,
    revision: s.revision,
    questions: [],
    findings: [{ ...finding, sources: ['body'] }],
  }
  const policy = { projects, verifiedOwners: ['7'], criteria: ['body'] }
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
          observable,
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

export { workspace, write, read, helper, existing, heading, rows, spec, fixture, host, candidate }
