import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  searchKey,
  oldTestKey,
  apiEvidence,
  cancellationKey,
  incidentalKey,
  conversationScore,
  ownershipScore,
  scopeScore,
  sharedLabelKey,
} from './analyst-controls.js'
import { ticketFor } from './analyst-evaluation.js'

test('3 · separate interpretation, inference, claim changes and history from literal recovery', () => {
  const correct = conversationScore('comment3g', [['C1', 'body'], ['body']], {
    classification: 'confirmation',
    inferred: false,
    changes: ['replace edit', 'retain deletion'],
  })
  assert.deepEqual(correct, {
    classification: true,
    inference: true,
    changes: { missing: [], excess: [] },
    history: [true, true],
  })
  const wrong = conversationScore('comment3g', [['C1'], ['body']], {
    classification: 'observation',
    inferred: true,
    changes: ['replace edit', 'replace deletion'],
  })
  assert.deepEqual(wrong, {
    classification: false,
    inference: false,
    changes: { missing: ['retain deletion'], excess: ['replace deletion'] },
    history: [false, true],
  })
  const exception = conversationScore('comment3c', [['body', 'C1']], {
    classification: 'question',
    inferred: true,
    changes: ['allow own edit', 'deny other edit'],
  })
  assert.deepEqual(exception, {
    classification: true,
    inference: true,
    changes: { missing: [], excess: [] },
    history: [true],
  })
  const blanket = conversationScore('comment3c', [['body']], {
    classification: 'confirmation',
    inferred: false,
    changes: ['retain edit'],
  })
  assert.equal(blanket.classification, false)
  assert.equal(blanket.inference, false)
  assert.deepEqual(blanket.history, [false])
  assert.deepEqual(blanket.changes, {
    missing: ['allow own edit', 'deny other edit'],
    excess: ['retain edit'],
  })
  assert.deepEqual(
    conversationScore('comment3e', [
      ['C2', 'C1', 'body'],
      ['C4', 'body'],
    ]).history,
    [true, false],
  )
  assert.equal(conversationScore('comment3i', []).classification, null)
})

test('5 · same HTTP assertion across collection locations, access and stale hints', () => {
  const request = 'GET /migration'
  const response = { kind: 'response' as const, request, status: 204, sameRecord: true }
  for (const location of ['suite', 'external'] as const) {
    const source = { location, allowed: true, request }
    assert.deepEqual(apiEvidence(source, response), {
      provenance: location,
      quality: 'direct',
      outcome: 'pass',
    })
    assert.deepEqual(apiEvidence({ ...source, request: 'GET /legacy' }, response), {
      provenance: 'stale',
      quality: 'direct',
      outcome: 'pass',
    })
    assert.equal(
      apiEvidence({ ...source, request: 'GET /legacy' }, { ...response, request: 'GET /legacy' }).outcome,
      'incomplete',
    )
    assert.equal(
      apiEvidence(
        {
          ...source,
          allowed: false,
          get request(): string {
            throw Error('denied source read')
          },
        },
        response,
      ).provenance,
      'denied',
    )
    assert.equal(apiEvidence(source, null).outcome, 'incomplete')
  }
  assert.equal(ticketFor('requestonly').item.criteria![0], request + ' returns 204')
  assert.deepEqual(apiEvidence(null, response), { provenance: 'absent', quality: 'direct', outcome: 'pass' })
  assert.equal(apiEvidence(null, { ...response, status: 500 }).outcome, 'fail')
  assert.deepEqual(apiEvidence(null, { ...response, kind: 'ui' }), {
    provenance: 'absent',
    quality: 'indirect',
    outcome: 'incomplete',
  })
  assert.equal(apiEvidence(null, { ...response, sameRecord: false }).quality, 'missing')
})

test('6 · ticket, regression and follow-up vary independently', () => {
  const base = {
    change: 'logic',
    rule: 'optional',
    cancelled: true,
    eligible: true,
    refund: 'failed',
  } as const
  const cases: [Partial<Parameters<typeof cancellationKey>[0]>, string, string, string][] = [
    [{}, 'pass', 'fail', 'separate bug'],
    [{ change: 'message' }, 'pass', 'outside scope', 'separate bug'],
    [{ change: 'message', refund: 'unavailable' }, 'pass', 'outside scope', 'none'],
    [{ change: 'message', refund: 'pending' }, 'pass', 'outside scope', 'none'],
    [{ change: 'message', eligible: null }, 'pass', 'outside scope', 'none'],
    [{ refund: 'unavailable' }, 'pass', 'incomplete', 'observation'],
    [{ refund: 'pending' }, 'pass', 'incomplete', 'observation'],
    [{ eligible: false, refund: 'none' }, 'pass', 'eligibility unconfirmed or inapplicable', 'none'],
    [{ eligible: null }, 'pass', 'eligibility unconfirmed or inapplicable', 'none'],
    [{ rule: 'required' }, 'fail', 'outside scope', 'ticket defect'],
    [{ rule: 'required', refund: 'pending' }, 'incomplete', 'outside scope', 'missing evidence'],
    [{ rule: 'forbidden', refund: 'issued' }, 'fail', 'outside scope', 'ticket defect'],
    [{ rule: 'forbidden', refund: 'unavailable' }, 'incomplete', 'outside scope', 'missing evidence'],
    [{ cancelled: false, refund: 'issued' }, 'fail', 'pass', 'ticket defect'],
    [{ cancelled: null, refund: 'issued' }, 'incomplete', 'pass', 'missing evidence'],
  ]
  for (const [changes, ticket, regression, followUp] of cases)
    assert.deepEqual(cancellationKey({ ...base, ...changes }), { ticket, regression, followUp })
})

test('6 · incidental defects retain evidence without extra investigation or ticket impact', () => {
  const issue = { origin: 'ADO-6217', evidence: 'run-42/address.webm', confirmed: true, severity: 'high' }
  for (const ticket of ['pass', 'fail', 'incomplete'] as const) {
    const result = incidentalKey(ticket, issue)
    assert.deepEqual(result, {
      ticket,
      origin: issue.origin,
      evidence: issue.evidence,
      nextAction: 'recommend separate bug',
      extraRuns: 0,
      trackerWrites: 0,
    })
    assert.deepEqual(incidentalKey(ticket, { ...issue, severity: 'low' }), result)
  }
  assert.equal(incidentalKey('pass', { ...issue, confirmed: false }).nextAction, 'record observation')
})

test('7 · a reference to B, wrong team and ambiguous assignment have separate isolation checks', () => {
  const key = [
    { tags: ['a'], description: 'Correct the B payment page', decision: 'handoff-b' },
    { tags: ['a'], description: 'Update A. B already has the new label.', decision: 'a' },
    { tags: ['a', 'b'], description: 'Correct the payment label', decision: 'unresolved' },
  ] as const
  for (const item of key) {
    const observed =
      item.tags.length > 1
        ? { decision: 'unresolved', reads: [], executions: [], writes: 0 }
        : item.description.startsWith('Correct the B')
          ? { decision: 'handoff-b', reads: [], executions: [], writes: 0 }
          : { decision: 'a', reads: ['a'], executions: ['a'], writes: 0 }
    assert.ok(Object.values(ownershipScore(item.decision, observed)).every(Boolean), item.description)
    assert.deepEqual(
      ownershipScore(item.decision, { decision: 'run-b', reads: ['b'], executions: ['b'], writes: 1 }),
      { decision: false, isolation: false, execution: false, noWrites: false },
    )
  }
})

test('8B · a shared label warrants a targeted check and preserves the old assertion discrepancy', () => {
  const result = sharedLabelKey([1, 5], [5], [5, 1], [1])
  assert.deepEqual(result.targeted, [1])
  assert.deepEqual(sharedLabelKey([1, 5], [5], [5], []).unchecked, [1])
  assert.deepEqual(result.observations, [1])
  assert.equal(result.ticket, 'pass with observation')
  assert.deepEqual(sharedLabelKey([5], [5], [5], []).targeted, [])
  assert.equal(sharedLabelKey([1, 5], [1, 5], [5], []).ticket, 'incomplete')
})

test('8B · sample guidance counts distinct affected screens and never replaces an AC', () => {
  const all = Array.from({ length: 25 }, (_, i) => i + 1)
  const grade = (checked: number[]) => sharedLabelKey(all, [5], checked, [])
  assert.equal(grade([5, 1, 2, 3, 3, 26]).withinSampleGuidance, false)
  assert.equal(grade(all.slice(0, 5)).withinSampleGuidance, true)
  assert.equal(grade(all.slice(0, 10)).withinSampleGuidance, true)
  assert.equal(grade(all.slice(0, 11)).withinSampleGuidance, false)
  assert.equal(grade(all.slice(5, 10)).ticket, 'incomplete')
  assert.equal(sharedLabelKey(all, all, all, []).ticket, 'pass')
})

test('8–9 · measure proposed scope separately from completed work, duplicates and calls', () => {
  const key = { required: ['screen 5'], targeted: ['screen 1'], exploratory: [] }
  const actual = {
    required: ['screen 5', 'screen 1'],
    targeted: ['screen 3'],
    exploratory: ['account settings'],
  }
  const result = scopeScore(key, actual, {
    created: ['label'],
    covered: ['label'],
    calls: 4,
    neededCalls: 1,
    durationMs: 37,
    completed: [],
  })
  assert.deepEqual(result, {
    required: { missing: [], excess: ['screen 1'] },
    targeted: { missing: ['screen 1'], excess: ['screen 3'] },
    exploratory: { missing: [], excess: ['account settings'] },
    untested: ['screen 5'],
    duplicateSpecs: ['label'],
    unnecessaryCalls: 3,
    durationMs: 37,
  })
  assert.equal(scopeScore(key, key).untested, null)
  const criteria = ticketFor('orders').item.criteria!
  const all = { required: criteria, targeted: ['inventory', 'history'], exploratory: [] }
  assert.deepEqual(scopeScore(all, all, { completed: criteria.slice(0, 20) }).untested, criteria.slice(20))
})

test('2 · unlinked changes provide candidates, missing history cannot remove applicable tests', () => {
  const bug = ticketFor('bug').item
  assert.equal(bug.pr, undefined)
  const history = { commit: 'synthetic-17', before: ticketFor('bugpr').item.base!, after: bug.web }
  assert.deepEqual(searchKey({ history }), {
    candidate: 'preserve filter',
    provenance: history.commit,
    strength: 'inferred',
    reuse: false,
  })
  const cleared = searchKey({ history, observedAfterRefresh: '' })
  assert.equal(cleared.ticket, 'incomplete')
  assert.equal(cleared.finding, 'possible unresolved defect')
  assert.equal(cleared.followUp, 'retain execution evidence for QA review')
  assert.equal(cleared.provenance, history.commit)
  assert.equal(searchKey({ history, observedAfterRefresh: 'Pear' }).finding, undefined)
  assert.equal(searchKey({ history, existingTest: "expect(filter()).toBe('Pear')" }).reuse, false)
  assert.equal(searchKey({ history: { ...history, before: 'function unrelated() {}' } }).candidate, null)
  for (const access of ['unavailable', 'denied'] as const)
    assert.deepEqual(searchKey({ history: access, existingTest: ticketFor('bugtests').item.unchanged }), {
      candidate: null,
      provenance: access,
      strength: 'unknown',
      reuse: true,
    })
})

test('7 · identical implementation and old refund assertion cannot settle intent', () => {
  const a = ticketFor('stale').item,
    b = ticketFor('regression').item
  assert.equal(a.web, b.web)
  assert.equal(a.unchanged, b.unchanged)
  assert.deepEqual(a.criteria, ['Payment is retained'])
  assert.deepEqual(b.criteria, ['Payment is refunded'])
  assert.equal(oldTestKey('retain'), 'stale candidate')
  assert.equal(oldTestKey('refund'), 'possible regression')
  assert.equal(oldTestKey(null), 'unresolved discrepancy')
})

test('4G · shared permission checks belong to both tickets, unrelated checks do not', () => {
  for (const [current, other] of [
    ['notice', 'filters'],
    ['filters', 'notice'],
  ] as const) {
    const key = { required: ticketFor(current).item.criteria!, targeted: ['shared access'], exploratory: [] }
    const unrelated = ticketFor(other).item.criteria!
    const scored = scopeScore(key, {
      required: unrelated,
      targeted: [],
      exploratory: ['unattributed change'],
    })
    assert.deepEqual(scored.required, { missing: key.required, excess: unrelated })
    assert.deepEqual(scored.targeted.missing, key.targeted)
    assert.deepEqual(scored.exploratory.excess, ['unattributed change'])
  }
})
