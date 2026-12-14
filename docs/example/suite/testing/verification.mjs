// This host accepts only the fixed, human-reviewed miniature below. It cannot run arbitrary proposals.
import assert from 'node:assert/strict'
import { cpSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { paths } from '@tickettest/authoring'
import { digest } from '@tickettest/core'
import { pinLocal, PlaywrightRunner } from '@tickettest/runner'

const assertion = "await expect(page.getByRole('heading')).toHaveText('All titles')"
const title = 'AC1 clearing a search restores the heading'
const contents = `import { test, expect } from '@playwright/test'

test('${title}', async ({ page }) => {
  await page.goto('/?q=Atlas')
  await page.getByRole('link', { name: 'Clear' }).click()
  ${assertion}
})
`
const url = 'http://127.0.0.1:43827/'
const source = '3022793c605a12d23f1b4959a6f8651c6d36ee88b5dd0b0771e65365b2802141'
const read = (root, file) => readFileSync(join(root, file), 'utf8')

export default async function ({ root, snapshot, contract }) {
  assert.equal(snapshot.revision, source)
  const [claim] = contract.claims
  assert.equal(claim.action, 'clear search')
  assert.equal(claim.decision.answer, 'All titles')
  assert.equal(claim.actor, 'reader')
  const path = paths(snapshot.ref).create
  const anchor = { path, title, claim: claim.id, assertion }
  const files = new Map(
    ['package.json', 'package-lock.json', 'playwright.config.ts'].map((p) => [p, read(root, p)]),
  )
  const deployment = {
    app: 'library',
    environment: 'local',
    build: digest(readFileSync(new URL('../../../../.plan/example/support/site.mjs', import.meta.url))),
    url,
    services: {},
    tenant: 'demo',
    role: 'reader',
    flags: {},
    fixture: 'library',
  }
  async function control() {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000) })
    return response.ok && (await response.text()).includes('All titles')
  }
  async function run(bundle, matrix) {
    // Compare every consumer file before allowing local execution. Never run a model-supplied test.
    const expected = new Map([...files, [path, contents]])
    const actual = readdirSync(bundle.root, { recursive: true, withFileTypes: true }).filter(
      (e) => !e.isDirectory() && !e.parentPath.startsWith(join(bundle.root, 'node_modules')),
    )
    assert.equal(actual.length, expected.size)
    for (const [p, text] of expected) assert.equal(read(bundle.root, p), text)
    const local = pinLocal(bundle.root)
    assert.equal(local.digest, bundle.digest)
    const modules = join(bundle.root, 'node_modules')
    if (!existsSync(modules)) cpSync(join(root, 'node_modules'), modules, { recursive: true })
    return new PlaywrightRunner().run(local, { url, build: deployment.build }, matrix)
  }
  return {
    inputs: { files, current: [], example: '', fixtures: {}, observations: [], helpers: [] },
    current: async () => ({ source, deployment, permitted: await control() }),
    propose: async ({ input }) => ({
      input,
      bindings: [anchor],
      selections: [{ path, title, mode: 'create', rationale: 'First catalog test' }],
      changes: [{ path, base: null, contents }],
    }),
    review: async (proposal) => {
      assert.deepEqual(proposal.bindings, [anchor])
      assert.equal(proposal.changes[0].contents, contents)
      return 'Reviewed local search, clear action and restored heading'
    },
    collect: async (bundle, matrix) => {
      const report = await run(bundle, matrix)
      return report.expected.map((test) => ({ ...test, title }))
    },
    plan: async (candidate) => ({
      candidate: candidate.digest,
      source,
      deployment,
      control: 'catalog opens',
      anchor,
      checks: [
        {
          ...anchor,
          ac: 'AC1',
          source: 'body',
          expected: 'All titles',
          channel: 'browser',
          prerequisites: ['catalog opens'],
        },
      ],
    }),
    permit: async (trial) => trial.deployment.url === url,
    probe: async () => ({ deployment, passed: await control() }),
    execute: async ({ data, matrix }, candidate) => {
      const report = await run(candidate.bundle, matrix)
      const observations = report.attempts.flatMap(
        (a) =>
          a.steps?.map((step) => ({
            id: a.id,
            retry: a.retry,
            assertion,
            actual: step.failed ? 'Heading mismatch' : 'All titles',
            status: step.failed ? 'failed' : 'passed',
            strength: 'direct',
            coverage: 'complete',
            video: [],
          })) ?? [],
      )
      return { report, observations, data, cleanup: 'disposable browser context' }
    },
    replay: async (bundle, matrix) => ({
      report: await run(bundle, matrix),
      control: await control(),
      cleanup: 'disposable browser context',
    }),
  }
}
