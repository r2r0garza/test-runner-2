import assert from 'node:assert/strict'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { draft, helperCatalog } from '@tickettest/authoring'
import { reconcile } from '@tickettest/intelligence'
import { Broker, FakeSession } from '@tickettest/sessions'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { chromium } from '@playwright/test'
import { dashboard } from '@tickettest/cli/dashboard'
import { tracker } from '@tickettest/trackers'

test('dashboard pins one ADO item to a confirmed identity and rejects foreign requests', async t => {
  let reads = 0
  const server = dashboard(
    async (organization, project) => ({
      name: 'Tester',
      profile: {
        organization, project, principal: '7', provider: 'ado', host: 'dev.azure.com',
        tenant: 'test', auth: 'cli', fields: {},
      },
    }),
    profile => tracker(profile, async path => {
      if (path.startsWith('_apis/connectionData')) return {
        status: 200, body: { authenticatedUser: { id: '7' }, instanceId: 'demo' },
      }
      if (path.includes('workitems/23?')) {
        reads++
        return { status: 200, body: { id: 23, fields: {
          'System.TeamProject': 'Team A', 'System.Title': 'Catalog',
          'System.WorkItemType': 'Story', 'System.State': 'Active',
          'Microsoft.VSTS.Common.AcceptanceCriteria': '<p>Show all titles</p>',
        } } }
      }
      return { status: 200, body: { comments: [], value: [] } }
    }),
  ).listen(0, '127.0.0.1')
  t.after(() => { server.close() })
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const root = 'http://127.0.0.1:' + address.port
  assert.equal((await fetch(root + '/status')).status, 403)
  const post = (path: string, value: unknown, origin = root, token: string = server.token) => fetch(root + path, {
    method: 'POST', headers: { origin, authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(value),
  })
  const url = 'https://dev.azure.com/org/Team%20A/_workitems/edit/23?view=edit'
  assert.equal((await post('/connect', url, 'https://example.org')).status, 403)
  assert.equal((await post('/connect', url, root, 'invalid')).status, 403)
  assert.equal((await post('/connect', 'https://example.org')).status, 400)
  const { key } = await (await post('/connect', url)).json()
  assert.equal(reads, 0)
  assert.equal((await (await post('/ticket', key)).json()).criteria, 'Show all titles')
  assert.equal(reads, 1)
  assert.equal((await post('/ticket', key)).status, 400)

  const sample = await (await post('/sample', {})).json()
  const analysis = await (await post('/analyze', { key: sample.key })).json()
  assert.equal(analysis.claims.length, 2)
  const request = { key: sample.key, digest: analysis.digest, policy: 'auto' }
  assert.equal((await post('/draft', { ...request, digest: 'stale' })).status, 400)
  const draft = await (await post('/draft', request)).json()
  assert.equal(draft.bindings.length, 2)
  assert.equal(draft.helpers[0].decision, 'proposed')
  assert.equal(draft.files.length, 2)
  for (const policy of ['inline', 'reuse']) {
    const result = await (await post('/draft', { ...request, policy })).json()
    assert.equal(result.bindings.length, 2)
    assert.equal(result.files.length, 1)
    assert.deepEqual(result.helpers, [])
  }

  if (!process.env.TICKETTEST_BROWSER) return
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.goto(root + '/#' + server.token)
  await page.fill('#link', url)
  await page.click('#read')
  await page.getByText('Read ticket #23').click()
  await page.waitForSelector('#criteria')
  assert.equal(await page.innerText('#criteria'), 'Show all titles')
  await page.click('#back')
  await page.setViewportSize({ width: 375, height: 800 })
  await page.click('#sample')
  await page.getByText('Analyze ticket', { exact: true }).click()
  await page.waitForSelector('#claims .claim')
  assert.equal(await page.locator('#claims .claim').count(), 2)
  await page.getByText('Generate tests', { exact: true }).click()
  await page.waitForSelector('#files button')
  assert.equal(await page.locator('#files button').count(), 2)
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  const download = page.waitForEvent('download')
  await page.locator('#files button').first().click()
  const file = await download
  assert.equal(file.suggestedFilename(), '42.spec.ts')
  assert.match(readFileSync(await file.path(), 'utf8'), /Results for Atlas.*Clear.*click\(\)\n.*All titles/s)
})

test('draft authoring checks helper calls and refuses missing assertion bindings', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dashboard-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const snapshot = JSON.parse(readFileSync('docs/example/ticket.json', 'utf8')).items[0]
  const analysis = JSON.parse(readFileSync('docs/example/analysis.json', 'utf8'))
  const contract = reconcile(snapshot, analysis, { criteria: ['body'], verifiedOwners: [], projects: ['chromium'] })
  const files = new Map([['tests/support/search.ts',
    'export async function clear(page: Page, title: string = "private") { /* confidential */ }']])
  assert.deepEqual(helperCatalog(files), [{ path: 'tests/support/search.ts', name: 'clear', signature: '(page: Page, title: string)' }])
  const helper = 'tests/support/search.ts#clear'
  let call = true
  let bind = true
  const broker = new Broker(root, { author: {
    probe: () => new FakeSession().probe(),
    async propose(job) {
      assert.doesNotMatch(JSON.stringify(job), /confidential|private/)
      assert.equal(job.allowedWrites.length, 1)
      const { protocol, role, schema, inputDigest, requiredClaims: claims } = job
      const path = job.allowedWrites[0]!
      const assertion = "await expect(page.getByRole('heading')).toHaveText('All titles')"
      const title = 'Clear search'
      const contents = [
        "import { test, expect } from '@playwright/test'",
        "import { clear } from '../../support/search'",
        "test('Clear search', async ({ page }) => {",
        call ? "await clear(page, 'Atlas')" : '',
        assertion, '})',
      ].join('\n')
      const text = JSON.stringify({
        selections: [{ path, mode: 'create', title, rationale: 'New test' }],
        bindings: [{ path, title, assertion, claim: bind ? claims[0] : 'a'.repeat(64) }],
      })
      return { protocol, role, schema, inputDigest, findings: [{ text, citations: ['context'] }],
        changes: [{ path, contents, claims }], questions: [] }
    },
  } })
  const generate = () => draft(broker, snapshot.ref, contract, 'https://qa.example.org/', 'reuse', files, helper)
  assert.deepEqual((await generate()).helpers, [{ path: helper, decision: 'reuse' }])
  call = false
  await assert.rejects(generate(), /Missing required helper call/)
  bind = false
  await assert.rejects(generate(), /Uncovered claim/)
  assert.equal(contract.coverage.length, 0)
})
