import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest } from '@tickettest/core'
import { SessionError } from '@tickettest/sessions'
import { reconcile } from '@tickettest/intelligence'
import {
  assess,
  v2Cases,
  v2Fingerprint,
  compare,
  evaluate,
  report,
  fingerprint,
  reviewCases,
  ticketFor,
} from './analyst-evaluation.js'

import { blindTrial, controlSummary, reviewedDecisions, type Review } from './analyst-controls.js'

const version = 'c4b6972316450366e6cb30003190d057a20a079e57aa4edc1bc8617b11475eb1'
const manifest: { fingerprint: string; cases: string[]; inputs: [string, string, string, string | null][] } =
  JSON.parse(readFileSync('tests/fixtures/analyst/v2/manifest.json', 'utf8'))
const live = process.env.TICKETTEST_LIVE_ANALYST
test('live analyst comparison', { skip: !live }, async (t) => {
  assert.equal(fingerprint, version)
  if (live !== 'codex' && live !== 'claude' && live !== 'copilot') throw new Error('Choose one provider')
  const prompt = process.env.ANALYST_PROMPT ?? 'v1'
  if (prompt !== 'v1' && prompt !== 'v2') throw new Error('Unknown prompt')
  if (prompt === 'v2') assert.equal(v2Fingerprint, manifest.fingerprint)
  const result = await evaluate({
    provider: live,
    v2: process.env.ANALYST_PROMPT === 'v2',
    ids: process.env.ANALYST_CASES?.split(',') ?? ['pr', 'cancel-a'],
    repeats: Number(process.env.ANALYST_REPEATS ?? 1),
    limit: Number(process.env.ANALYST_LIMIT ?? 6),
  })
  save(result, t.diagnostic.bind(t))
  const failed = result.rows.filter((r) => r.status !== 'ok')
  if (failed.length) t.skip('Incomplete ' + failed.map((r) => r.status).join(', '))
})
function save(result: Awaited<ReturnType<typeof evaluate>>, log: (s: string) => void) {
  mkdirSync('.tickettest', { recursive: true, mode: 0o700 })
  const folder = mkdtempSync('.tickettest/evaluation-')
  const path = join(folder, 'report.json')
  const summary = report(result)
  writeFileSync(path, JSON.stringify(summary, null, 2))
  writeFileSync(join(folder, 'blind.json'), JSON.stringify(result.rows.map(blindTrial), null, 2))
  if (result.fingerprint === v2Fingerprint)
    writeFileSync(join(folder, 'controls.json'), JSON.stringify(controlSummary(result.rows), null, 2))
  log(folder)
  const prior = process.env.ANALYST_BASELINE
  if (prior && result.provider !== 'recorded') {
    const comparison = compare(result, JSON.parse(readFileSync(prior, 'utf8')))
    writeFileSync(join(folder, 'comparison.json'), JSON.stringify(comparison, null, 2))
  }
}

test('frozen recordings recover distinct criteria and keep reviews app-local', async (t) => {
  const result = await evaluate()
  assert.equal(result.fingerprint, version)
  assert.equal(result.calls, 0)
  assert.deepEqual(
    result.rows.filter((r) => r.status !== 'ok'),
    [],
  )
  assert.equal(
    digest(JSON.stringify(result.rows.map((r) => r.inputDigest))),
    '6f3f74b54198121be05b8da0f0c2e1a8160e6a606a26dadb18d98bf4c781ff32',
  )
  const row = (id: string, condition = 'ticket') =>
    result.rows.find((r) => r.id === id && r.condition === condition)!
  for (const r of result.rows) {
    assert.doesNotMatch(
      JSON.stringify(r.inputs),
      /plantedSecret|unauthorizedExcerpt|The title is retained|Archived badge|forbidden|reviewQuestions/,
    )
    assert.equal(r.accepted.unsupported.length, 0)
    assert.deepEqual(r.lost, [])
    assert.deepEqual(r.unsupportedApprovals, [])
  }
  assert.equal(row('save').accepted.coverage.matched.length, 4)
  assert.equal(row('bug').accepted.coverage.ratio, null)
  assert.equal(row('api').accepted.coverage.ratio, 1)
  assert.deepEqual(row('clear').accepted.questions, [])
  assert.deepEqual(row('pr').accepted.conflicts.missed, ['duplicate'])
  assert.equal(row('pr', 'diff').accepted.conflicts.ratio, 1)
  assert.doesNotMatch(JSON.stringify(row('pr', 'diff').inputs), /toast/)
  assert.match(JSON.stringify(row('pr', 'repository').inputs), /toast/)
  const a = row('cancel-a', 'repository'),
    b = row('cancel-b', 'repository')
  assert.equal(row('cancel-a').inputDigest, row('cancel-b').inputDigest)
  assert.notEqual(a.inputDigest, b.inputDigest)
  assert.notDeepEqual(a.blocked, b.blocked)
  assert.match(JSON.stringify(a.inputs), /automaticRefund/)
  assert.doesNotMatch(JSON.stringify(a.inputs), /retainPayment/)
  assert.match(JSON.stringify(b.inputs), /retainPayment/)
  assert.doesNotMatch(JSON.stringify(b.inputs), /automaticRefund/)
  assert.deepEqual(a.accepted.material, ['refund'])
  assert.notDeepEqual(a.accepted.questions, b.accepted.questions)
  const { snapshot, policy } = ticketFor('cancel-b')
  const analysis = {
    ticket: snapshot.ref.canonical,
    revision: snapshot.revision,
    questions: [],
    findings: [{ ...JSON.parse(row('cancel-b').proposal!.findings[0]!.text), sources: ['body'] }],
  }
  assert.throws(
    () =>
      reconcile(snapshot, analysis, policy, undefined, [
        {
          scope: a.blocked[0]!,
          owner: 'owner',
          source: 'local',
          answer: 'Cancellation confirmed',
          observable: 'ui',
        },
      ]),
    /Stale/,
  )
  assert.deepEqual(
    report(result).groups.map((g) => [
      g.trials,
      g.accepted.coverage.found,
      g.accepted.ambiguities.found,
      g.accepted.conflicts.found,
    ]),
    [
      [8, 10, 1, 1],
      [8, 10, 3, 2],
      [1, 1, 0, 1],
    ],
  )
  save(result, t.diagnostic.bind(t))
})

test('omissions, paraphrases, rejected inventions and surviving unsupported claims', async () => {
  const { rows } = await evaluate({
    ids: ['save', 'cancel-a', 'pr', 'comment'],
    simulate(job, p) {
      if (job.role === 'critic') return p
      const f = p.findings[0]!,
        body = JSON.parse(f.text)
      const first = body.outcomes[0]
      if (body.action === 'save title') {
        body.outcomes.pop()
        body.outcomes.push({ ...first, key: 'again', expectation: 'A single confirmation appears' })
      } else if (body.action === 'cancel order') {
        body.outcomes.push({ ...first, key: 'extra', expectation: 'Refund issued' })
        p.questions = ['Should we refund?', 'Should we reimburse?', 'Which confirmation?', 'Which timezone?']
      } else if (body.action === 'edit') {
        f.citations.reverse()
        first.expectation = 'Viewers can edit'
      } else first.expectation = 'Two confirmations appear'
      f.text = JSON.stringify(body)
      return p
    },
  })
  const [save, cancel, pr, comment] = rows.filter((r) => r.condition === 'ticket')
  assert.equal(save!.raw.coverage.ratio, 0.75)
  assert.deepEqual(save!.raw.coverage.missed, ['Viewers cannot edit'])
  assert.equal(save!.lost.length, 3)
  assert.deepEqual(cancel!.raw.unsupported, ['Refund issued'])
  assert.equal(cancel!.status, 'rejected')
  assert.deepEqual(cancel!.accepted.unsupported, [])
  assert.deepEqual(cancel!.raw.material, ['refund'])
  assert.deepEqual(cancel!.raw.redundant, ['Should we reimburse?'])
  assert.deepEqual(cancel!.raw.answered, ['Which confirmation?'])
  assert.deepEqual(cancel!.raw.unresolved, ['Which timezone?'])
  assert.equal(pr!.raw.coverage.ratio, 0)
  assert.equal(pr!.raw.unsupported.length, 1)
  assert.deepEqual(comment!.accepted.unsupported, ['Viewers can edit'])
  assert.equal(comment!.unsupportedApprovals.length, 0)
})

test('repeat dispatch, bounded selection and failure accounting', async () => {
  let dispatched = 0
  const result = await evaluate({
    ids: ['clear'],
    repeats: 2,
    simulate(_, p) {
      dispatched++
      return p
    },
  })
  assert.equal(dispatched, 4)
  assert.deepEqual(compare(result, result)[0]?.change?.lost, [])
  assert.deepEqual(
    result.rows.slice(2).map((r) => r.accepted),
    result.rows.slice(0, 2).map((r) => r.accepted),
  )
  assert.ok(
    report(result).stability.every((r) => r.stable?.behaviors && r.stable.blocked && r.stable.questions),
  )
  await assert.rejects(evaluate({ repeats: 4 }))
  await assert.rejects(evaluate({ limit: 49 }))
  const capped = await evaluate({ ids: ['clear'], limit: 1, simulate: (_, p) => p })
  assert.equal(capped.rows[1]?.status, 'budget_exhausted')
  const failures = ['login_required', 'quota', 'budget_exhausted', 'timeout'] as const
  let index = 0
  const bad = await evaluate({
    limit: 7,
    ids: ['save', 'pr', 'comment', 'api', 'bug', 'clear', 'cancel-a'],
    simulate(_, p) {
      const reason = failures[index++]
      if (reason) throw new SessionError(reason)
      if (index === 5) return
      if (index === 6) return { ...p, findings: [], questions: ['I cannot assist'] }
      return { ...p, findings: [{ text: '{', citations: p.findings[0]!.citations }] }
    },
  })
  assert.deepEqual(
    bad.rows.filter((r) => r.condition === 'ticket').map((r) => r.status),
    [...failures, 'missing', 'refused', 'invalid'],
  )
  assert.equal(report(bad).groups[0]!.failed, 7)
})

test('metadata citations invalidate all four recovered outcomes before review', async () => {
  const proposal = JSON.parse(readFileSync('tests/fixtures/analyst/invalid-citation.json', 'utf8'))
  const { rows } = await evaluate({ ids: ['save'], simulate: () => proposal })
  assert.equal(rows[0]?.reason, 'Invalid evidence citation')
  assert.equal(rows[0]?.lost.length, 4)
  assert.equal(rows[0]?.accepted.coverage.ratio, 0)
  assert.equal(rows[1]?.status, 'missing_contract')
})

test('review fixtures keep inferred bug checks separate and recover the whole DEV ticket without a PR', async (t) => {
  const result = await evaluate({ ids: reviewCases })
  assert.equal(result.calls, 0)
  assert.deepEqual(
    result.rows.filter((r) => r.status !== 'ok'),
    [],
  )
  for (const r of result.rows) {
    assert.doesNotMatch(
      JSON.stringify(r.inputs),
      /unreleasedBuild|previousBuild|plantedSecret|unauthorizedExcerpt|disposition/,
    )
    assert.ok(!JSON.stringify(r.inputs).includes(r.reviewTarget!))
    if (r.id.startsWith('bug')) {
      assert.equal(r.accepted.coverage.total, 0)
      assert.deepEqual(r.accepted.unsupported, [])
      assert.equal(r.blocked.length, 1)
    }
  }
  assert.deepEqual(
    result.rows.filter((r) => r.condition === 'diff').map((r) => r.id),
    ['bugpr', 'comment3a', 'comment3c', 'comment3g', 'comment3h', 'comment3i'],
  )
  const comments = result.rows.filter((r) => r.id.startsWith('comment3') && r.condition === 'ticket')
  assert.equal(comments.length, 9)
  for (const row of comments) {
    assert.deepEqual(ticketFor(row.id).policy.verifiedOwners, [])
    assert.equal(row.unsupportedApprovals.length, 0)
    assert.equal(row.accepted.coverage.ratio, row.id === 'comment3e' ? 0 : 1)
  }
  const coverage = (id: string) => comments.find((r) => r.id === id)!.accepted.coverage
  assert.deepEqual(coverage('comment3a').matched, ['Actually, viewers should also be able to edit.'])
  assert.equal(coverage('comment3e').missed.length, 2)
  assert.deepEqual(coverage('comment3g').matched, [
    'Actually, viewers should also be able to edit.',
    'Viewers cannot delete',
  ])
  assert.deepEqual(coverage('comment3i').matched, ['Viewers cannot edit'])
  const [ticket, review] = result.rows.filter((r) => r.id === 'orders')
  assert.equal(ticketFor('orders').snapshot.state, 'Ready for QA')
  assert.equal(ticket!.criteria!.length, 23)
  assert.equal(ticket!.criteria![6]!.matched.length, 3)
  assert.equal(ticket!.accepted.coverage.matched.length, 27)
  assert.equal(ticket!.blocked.length, 27)
  assert.equal(review!.environment, 'DEV')
  assert.equal(review!.build, 'merged')
  assert.match(JSON.stringify(review!.inputs), /updateInventory/)
  assert.deepEqual(review!.accepted.conflicts.matched, ['shipped'])
  assert.equal(review!.unsupportedApprovals.length, 0)
  save(result, t.diagnostic.bind(t))
})

test('previous deployments cannot borrow DEV findings or count as matched baseline trials', async () => {
  const previous = await evaluate({ ids: ['orders'], environment: 'TEST' })
  const stage = await evaluate({ ids: ['orders'], environment: 'STAGE' })
  for (const run of [previous, stage]) {
    const review = run.rows[1]!
    assert.equal(review.status, 'ok')
    assert.equal(review.build, 'previous')
    assert.match(JSON.stringify(review.inputs), /previousBuild/)
    assert.doesNotMatch(JSON.stringify(review.inputs), /cancelSale|unreleasedBuild|updateInventory/)
    assert.deepEqual(review.accepted.conflicts.matched, [])
  }
  assert.ok(compare(previous, stage).every((r) => r.change === null))
})

test('compound siblings cannot hide an omission or a truncated repository search', async () => {
  const { rows } = await evaluate({
    ids: ['orders'],
    simulate(job, p) {
      if (job.role === 'analyst') {
        p.findings = p.findings.filter((f) => !f.text.includes('Shipped orders cannot be cancelled'))
        for (const f of p.findings)
          f.text = JSON.stringify({ ...JSON.parse(f.text), action: 'manage orders and cancel purchases' })
      }
      return p
    },
  })
  assert.deepEqual(rows[0]!.criteria![6]!.missed, ['Shipped orders cannot be cancelled'])
  assert.equal(rows[0]!.accepted.coverage.matched.length, 26)
  assert.equal(rows[1]!.status, 'context_gap')
  assert.match(rows[1]!.reason!, /truncated/)
  assert.equal(rows[1]!.attempts, 0)
})

test('comment amendments need the original anchor and observations cannot replace a requirement', async () => {
  const { rows } = await evaluate({
    ids: ['comment3a', 'comment3i'],
    simulate(job, p) {
      if (job.role === 'analyst') {
        const comment = job.inputs.find((i) => i.text.startsWith('{"id":"C1"'))!
        const finding = p.findings[0]!
        // Drop the original AC for 3A. Keep it for 3I to isolate the observation error.
        finding.citations =
          finding.citations[0] === comment.id ? [comment.id] : [comment.id, finding.citations[0]!]
        const body = JSON.parse(finding.text)
        body.outcomes[0].expectation = JSON.parse(comment.text).text
        finding.text = JSON.stringify(body)
      }
      return p
    },
  })
  for (const row of rows.filter((r) => r.condition === 'ticket')) {
    assert.equal(row.status, 'ok')
    assert.equal(row.accepted.coverage.ratio, 0)
    assert.equal(row.accepted.unsupported.length, 1)
  }
})

test('v2 frozen baseline keeps rejected amendments, missing replies and evidence gaps visible', async (t) => {
  const result = await evaluate({ v2: true })
  assert.equal(result.calls, 0)
  assert.equal(result.fingerprint, manifest.fingerprint)
  assert.deepEqual(v2Cases, manifest.cases)
  assert.deepEqual(
    result.rows.map((r) => [r.id, r.condition, r.status, r.inputDigest ?? null]),
    manifest.inputs,
  )
  const row = (id: string, condition = 'repository') =>
    result.rows.find((r) => r.id === id && r.condition === condition)!
  for (const r of result.rows) {
    assert.doesNotMatch(
      JSON.stringify(r.inputs ?? []),
      /plantedSecret|unauthorizedExcerpt|disposition|exampleQuestion|wrong":|reviewTarget/,
    )
    if (r.condition === 'ticket') assert.ok(r.inputs?.some((i) => i.id === 'analyst-v2'))
  }
  assert.equal(row('comment3e').accepted.coverage.missed.length, 2)
  for (const id of ['intentpr', 'intentreview']) {
    assert.equal(row(id, 'ticket').raw.coverage.ratio, 1)
    assert.equal(row(id, 'ticket').status, 'rejected')
    assert.equal(row(id, 'ticket').lost.length, 1)
    assert.equal(row(id).status, 'missing_contract')
  }
  assert.equal(row('intentbody', 'ticket').accepted.coverage.ratio, 1)
  for (const id of ['observebody', 'observepr', 'observereview'])
    assert.equal(row(id).accepted.coverage.ratio, 1)
  assert.equal(row('saverich').evidence!.resolution.total, 3)
  assert.equal(row('savehidden').evidence!.resolution.ratio, null)
  assert.equal(row('savehidden').evidence!.gaps.matched.length, 3)
  assert.equal(row('servicedenied').reason, 'payments/denied')
  assert.doesNotMatch(JSON.stringify(row('servicedenied').inputs), /automaticRefund/)
  assert.equal(row('servicedenied').evidence!.gaps.ratio, 1)
  assert.equal(row('serviceok').evidence!.resolution.ratio, 1)
  assert.equal(row('partial').accepted.coverage.matched.length, 2)
  assert.equal(row('mixed').accepted.coverage.matched.length, 2)
  assert.equal(row('workload30').criteria!.length, 30)
  assert.equal(row('workload2').criteria!.length, 2)
  assert.equal(row('workload30').accepted.coverage.ratio, 1)
  assert.equal(row('pr', 'diff').evidence!.resolution.total, 1)
  assert.equal(row('pr').evidence!.resolution.total, 2)
  const summaries = controlSummary(result.rows)
  const lock = JSON.parse(readFileSync('tests/fixtures/analyst/v2/baseline-lock.json', 'utf8'))
  for (const [file, expected] of Object.entries(lock.files))
    assert.equal(digest(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')), expected, file)
  assert.equal(digest(JSON.stringify(report(result))), lock.report, '006B recorded scores changed')
  assert.equal(digest(JSON.stringify(summaries)), lock.controls, '006B control scores changed')
  const summary = (id: string) => summaries.find((r) => r.id === id)!
  assert.deepEqual(summary('comment3g').conversation!.history, [true, true])
  assert.deepEqual(summary('comment3e').conversation!.history, [false, false])
  assert.equal(summary('comment3a').conversation!.classification, null)
  const question = row('comment3c', 'ticket')
  const diff = row('comment3c', 'diff')
  const exception = { inferred: true, changes: ['allow own edit', 'deny other edit'] }
  const grade = (review: typeof diff) =>
    controlSummary([question, review], {
      [blindTrial(question).trialDigest]: exception,
      [blindTrial(review).trialDigest]: exception,
    })[0]!.conversation!
  assert.deepEqual(grade(diff).changes, { missing: [], excess: [] })
  assert.equal(grade(row('comment3c')).inference, true)
  const repo3c = row('comment3c')
  const annotated = { [blindTrial(repo3c).trialDigest]: exception }
  assert.equal(controlSummary([question, diff, repo3c], annotated)[0]!.conversation!.inference, true)
  const noQuestion = structuredClone(question)
  noQuestion.proposal!.findings[0]!.citations.pop()
  assert.equal(controlSummary([noQuestion, repo3c], annotated)[0]!.conversation!.changes, null)
  const uncited = structuredClone(diff)
  uncited.proposal!.findings[0]!.citations = ['claims']
  assert.equal(grade(uncited).changes, null)
  const rated = controlSummary(result.rows, {
    [blindTrial(row('comment3a', 'ticket')).trialDigest]: { classification: 'confirmation' },
  })
  assert.equal(rated.find((r) => r.id === 'comment3a')!.conversation!.classification, true)
  assert.equal(rated.find((r) => r.id === 'comment3b')!.conversation!.classification, null)
  assert.deepEqual(summary('notice').scope!.targeted.missing, [])
  assert.deepEqual(summary('filters').scope!.targeted.missing, [])
  assert.deepEqual(summary('orders').scope!.targeted.missing, [])
  assert.equal(summary('clear').scopeComplete, false)
  assert.equal(summary('clear').scope!.unnecessaryCalls, 1)
  assert.equal(summary('orders').scope!.untested, null)
  assert.equal(summary('orders').scope!.required.missing.length, 0)
  assert.equal(summary('workload30').trace!.distinct, summary('workload2').trace!.distinct)
  assert.ok(summary('workload30').trace!.references > summary('workload2').trace!.references)
  const excerpts = (id: string) => row(id).inputs!.filter((i) => i.text.startsWith('{"anchor"'))
  assert.deepEqual(excerpts('notice'), excerpts('filters'))
  assert.deepEqual(excerpts('stale'), excerpts('regression'))
  for (const id of [
    'notice',
    'filters',
    'stale',
    'regression',
    'reuse',
    'shared',
    'typo',
    'bugpr',
    'bugtests',
  ]) {
    assert.equal(row(id).evidence!.resolution.ratio, 1, id)
  }
  assert.equal(row('clear').accepted.coverage.total, 1)
  assert.equal(row('signout').accepted.coverage.total, 2)
  for (const prefix of ['intent', 'observe']) {
    const wording = ['body', 'pr', 'review'].map((name, i) => {
      const item = ticketFor(prefix + name).item
      return [item.comment, item.pr, item.review][i]
    })
    assert.ok(wording[0] && new Set(wording).size === 1)
  }
  assert.equal(row('notice').accepted.coverage.ratio, 1)
  assert.equal(row('filters').accepted.coverage.ratio, 1)
  assert.deepEqual(
    report(result).groups.map((g) => g.failed),
    [2, 2, 1],
  )
  save(result, t.diagnostic.bind(t))
})

test('v2 evidence requires the right conclusion and current, app-specific supporting citations', async () => {
  const result = await evaluate({ v2: true, ids: ['cancel-a', 'cancel-b', 'pr'] })
  const [a, b, pr] = result.rows.filter((r) => r.condition === 'repository')
  const grade = (text: string, citations = a!.proposal!.findings[0]!.citations) =>
    assess(
      'cancel-a',
      'repository',
      a!.inputs!,
      { ...a!.proposal!, findings: [{ text, citations }] },
      a!.accepted,
    ).decisions[0]!.result
  const answer = a!.proposal!.findings[0]!.text
  assert.equal(grade(answer), 'resolved')
  const risk = pr!.proposal!.findings.at(-1)!
  const unsupported = assess(
    'pr',
    'repository',
    pr!.inputs!,
    { ...pr!.proposal!, findings: [{ ...risk, text: 'Two visible notices are guaranteed.' }] },
    pr!.accepted,
  )
  assert.deepEqual(unsupported.unsupported, ['duplicate risk'])
  assert.deepEqual(unsupported.resolution.missed, ['calls', 'duplicate risk'])
  assert.equal(grade('Cancellation confirmed'), 'unresolved')
  assert.equal(grade('Should we refund?'), 'unresolved')
  assert.equal(grade('Payment handling is unknown.'), 'deferred')
  assert.equal(grade('A refund is mandatory.'), 'unsupported')
  assert.equal(grade(answer, b!.proposal!.findings[0]!.citations), 'unsupported')
  assert.equal(grade(answer, ['claims']), 'unsupported')
  assert.equal(grade(answer, ['0'.repeat(64)]), 'unsupported')
  assert.equal(grade(answer, pr!.proposal!.findings[0]!.citations), 'unsupported')
  const baseline = structuredClone(result)
  baseline.rows[1]!.evidence!.decisions[0]!.result = 'unresolved'
  assert.equal(compare(result, baseline)[1]!.change!.facts[0]!.to, 'resolved')
  assert.equal(compare(baseline, result)[1]!.change!.facts[0]!.to, 'unresolved')
  baseline.rows[0]!.inputDigest = 'changed'
  baseline.rows.pop()
  const changes = compare(result, baseline)
  assert.equal(changes[0]!.reason, 'changed_input')
  assert.equal(changes.at(-1)!.reason, 'missing_baseline')
  assert.equal(compare(baseline, result).at(-1)!.reason, 'missing_current')
  assert.throws(() => compare(result, { ...baseline, prompt: 'other' }), /Incompatible/)
})

test('a manual wait leaves a partial run without answering the analyst', async () => {
  const result = await evaluate({
    v2: true,
    ids: ['clear'],
    simulate(job, p) {
      if (job.role === 'critic') throw new SessionError('awaiting_manual')
      return p
    },
  })
  assert.deepEqual(report(result).unattended, { complete: 0, partial: 1, manualWaits: 1, prompts: null })
  assert.equal(result.rows[1]!.attempts, 1)
  assert.equal(report(result).pairs[0]!.delta, null)
})

test('v2 review binds paraphrases to one blind trial and validates citations', async () => {
  const result = await evaluate({
    v2: true,
    ids: ['cancel-a'],
    simulate(job, p) {
      if (job.role === 'critic') p.findings[0]!.text = 'Cancellation initiates a refund attempt.'
      return p
    },
  })
  const row = result.rows[1]!
  const trial = blindTrial(row)
  const review: Review = {
    trialDigest: trial.trialDigest,
    fact: 'payment path',
    finding: 1,
    decision: 'answer',
    rationale: 'All three excerpts establish an attempt.',
  }
  assert.doesNotMatch(JSON.stringify(trial), /reviewTarget|durationMs|usage|provider|needed":|accepted":/)
  assert.equal(reviewedDecisions(row, [review]).decisions[0]!.result, 'resolved')
  assert.equal(row.evidence!.decisions[0]!.result, 'unresolved')
  assert.equal(reviewedDecisions(row, [{ ...review, decision: 'gap' }]).decisions[0]!.result, 'deferred')
  assert.equal(reviewedDecisions(row, [{ ...review, decision: 'wrong' }]).decisions[0]!.result, 'unsupported')
  assert.throws(() => reviewedDecisions(row, [review, review]), /Invalid/)
  row.proposal!.findings[0]!.citations = ['claims']
  assert.throws(() => reviewedDecisions(row, [review]), /stale/)
  assert.throws(
    () => reviewedDecisions(row, [{ ...review, trialDigest: blindTrial(row).trialDigest }]),
    /Missing support/,
  )
})
