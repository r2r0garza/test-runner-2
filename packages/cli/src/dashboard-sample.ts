import type { Session } from '@tickettest/contracts'
import { FakeSession } from '@tickettest/sessions'
import { evidence, seal, source } from '@tickettest/trackers'

const ref = source({ provider: 'ado', alias: 'demo/library', host: 'dev.azure.com', scope: 'library', number: 42, sourceId: '42' })
const examples = [
  { action: 'Open the results for Atlas', expectation: 'Results for Atlas' },
  { action: 'Clear the search', expectation: 'All titles' },
]
const text = examples.map(e => e.action + ' shows ' + e.expectation).join('\n')
export const library = seal({
  schema: 1, ref, aliases: [ref.alias], captured: '2026-12-12T00:00:00Z', title: 'Search and clear the catalog',
  kind: 'story', state: 'open', tags: [], fields: { acceptance: text }, extensions: {}, gaps: [],
  evidence: [evidence({ id: 'acceptance', kind: 'field', text, url: ref.url, anchor: 'acceptance' })],
})

// Recorded responses exercise the same broker, reconciliation and coverage validation without credentials.
export const recording: Session = {
  probe: () => new FakeSession().probe(),
  async propose(job) {
    const { role, schema, protocol, inputDigest, inputs } = job
    const base = { role, schema, protocol, inputDigest, questions: [] }
    if (role === 'analyst') return {
      ...base, changes: [],
      findings: examples.map(({ action, expectation }, i) => ({
        citations: [inputs.find(x => x.id !== 'ticket' && x.id !== 'analyst-v1')!.id],
        text: JSON.stringify({
          actor: 'reader', action, preconditions: [], observed: null, priority: 'normal',
          outcomes: [{ key: 'AC' + (i + 1), expectation, excluded: [], negative: false, observable: 'ui', coverage: 'required' }],
        }),
      })),
    }
    const data = JSON.parse(inputs.find(i => i.id === 'context')!.text)
    const path = data.entries.create
    const helper = data.newHelper
    const goto = "await page.goto('http://127.0.0.1:43827/?q=Atlas')"
    const claims = job.requiredClaims
    const bindings = examples.map(({ expectation, action }, i) => ({
      path, title: action, claim: data.outcomes.find((o: { key: string }) => o.key === 'AC' + (i + 1)).claim,
      assertion: "await expect(page.getByRole('heading')).toHaveText('" + expectation + "')",
    }))
    const selections = bindings.map(({ title }) => ({ path, title, mode: 'create', rationale: 'New library check' }))
    const contents = [
      "import { test, expect } from '@playwright/test'",
      ...(helper ? ["import { openResults } from '../../support/ado-42'"] : []),
      ...bindings.flatMap(({ title, assertion }, i) => [
        '', "test('" + title + "', async ({ page }) => {",
        '  ' + (helper ? 'await openResults(page)' : goto),
        ...(i ? ["  await page.getByRole('link', { name: 'Clear' }).click()"] : []),
        '  ' + assertion, '})',
      ]),
    ].join('\n')
    return {
      ...base, findings: [{ citations: ['context'], text: JSON.stringify({ selections, bindings }) }],
      changes: [{ path, contents, claims }, ...(helper ? [{
        path: helper, claims, contents: "import type { Page } from '@playwright/test'\nexport async function openResults(page: Page): Promise<void> {\n  " + goto + "\n}\n",
      }] : [])],
    }
  },
}
