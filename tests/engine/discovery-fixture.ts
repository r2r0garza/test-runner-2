import type { AnalystFinding } from '@tickettest/contracts'
import { source, seal, evidence } from '@tickettest/trackers'
import { reconcile } from '@tickettest/intelligence'

export function approved(actor: string, number: number, observable: 'ui' | 'request') {
  const ref = source({
    provider: 'github',
    host: 'github.com',
    scope: 'library',
    sourceId: String(number),
    number,
    alias: 'acme/library',
  })
  const text = observable === 'ui' ? 'Results appear' : 'Responds with 204'
  const s = seal({
    schema: 1,
    ref,
    aliases: [ref.alias],
    title: 'Check',
    captured: '2026-12-12T00:00:00Z',
    kind: 'story',
    state: 'open',
    fields: {},
    tags: [],
    extensions: {},
    gaps: [],
    evidence: [evidence({ id: 'body', anchor: 'body', url: ref.url, kind: 'report', text, author: '7' })],
  })
  const finding: AnalystFinding = {
    actor,
    action: 'search',
    observed: null,
    priority: 'normal',
    preconditions: [],
    outcomes: [
      { key: 'result', expectation: text, negative: false, excluded: [], coverage: 'required', observable },
    ],
  }
  const analysis = {
    ticket: ref.canonical,
    revision: s.revision,
    questions: [],
    findings: [{ ...finding, sources: ['body'] }],
  }
  const policy = { projects: ['chromium'], criteria: ['body'], verifiedOwners: ['7'] }
  const scope = reconcile(s, analysis, policy).claims[0]!.scope
  return reconcile(s, analysis, policy, undefined, [
    { scope, owner: '7', source: 'body', answer: text, observable },
  ])
}
