import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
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
  const post = (path: string, value: string, origin = root, token: string = server.token) => fetch(root + path, {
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

  if (!process.env.TICKETTEST_BROWSER) return
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.goto(root + '/#' + server.token)
  await page.fill('#link', url)
  await page.click('#read')
  await page.getByText('Read ticket #23').click()
  await page.waitForSelector('#goal')
  assert.equal(await page.inputValue('#goal'), 'Show all titles')
  await page.click('#next')
  await page.fill('#target', 'file:///private')
  await page.fill('#expected', 'All titles')
  await page.click('#next')
  assert.match(await page.innerText('#error'), /HTTP/)
  await page.fill('#target', 'https://qa.example.org')
  await page.click('#add')
  await page.selectOption('.action select', 'fill')
  await page.getByLabel('Accessible name').fill('Search')
  await page.getByLabel('Field value').fill('a"b')
  await page.click('#next')
  assert.match(await page.innerText('#code'), /getByLabel.*fill/)
  await page.click('#back')
  await page.click('#back')
  await page.click('#back')
  await page.setViewportSize({ width: 375, height: 800 })
  await page.click('#sample')
  await page.click('#next')
  await page.click('#next')
  await page.waitForSelector('#download')
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  const download = page.waitForEvent('download')
  await page.click('#download')
  const file = await download
  assert.equal(file.suggestedFilename(), 'ado-42.spec.ts')
  assert.match(readFileSync(await file.path(), 'utf8'), /Clear.*click\(\)\n.*All titles.*toBeVisible/s)
})
