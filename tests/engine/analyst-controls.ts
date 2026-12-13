// Offline rubric only. No controls or reviewer annotations are supplied to a session.
import { digest } from '@tickettest/core'
import { readFileSync } from 'node:fs'
import { projectedAnchors, ticketFor, v2Fingerprint, type evaluate } from './analyst-evaluation.js'

type Row = Awaited<ReturnType<typeof evaluate>>['rows'][number]

export function blindTrial(row: Row) {
  const { id, repeat, condition, status, environment, build, inputDigest, inputs, proposal } = row
  const trial = { id, repeat, condition, status, environment, build, inputDigest, inputs, proposal }
  return { ...trial, trialDigest: digest(JSON.stringify(trial)) }
}

export type Review = {
  trialDigest: string
  fact: string
  finding: number
  decision: 'answer' | 'gap' | 'wrong'
  rationale: string
}

// Match a single response, never promote its phrasing into a global answer key.
export function reviewedDecisions(row: Row, reviews: Review[]) {
  const decisions = structuredClone(row.evidence?.decisions ?? [])
  const seen = new Set<string>()
  for (const review of reviews) {
    const fact = decisions.find((d) => d.name === review.fact)
    const finding = row.proposal?.findings[review.finding - 1]
    if (
      row.status !== 'ok' ||
      row.condition === 'ticket' ||
      review.trialDigest !== blindTrial(row).trialDigest ||
      !fact ||
      fact.result !== 'unresolved' ||
      seen.has(review.fact) ||
      !finding ||
      !Number.isInteger(review.finding) ||
      typeof review.rationale !== 'string' ||
      !review.rationale.trim() ||
      !['answer', 'gap', 'wrong'].includes(review.decision)
    )
      throw new Error('Invalid or stale review')
    seen.add(review.fact)
    const anchors = projectedAnchors(row.inputs ?? [])
    const paths = new Set(finding.citations.map((c) => anchors.get(c)))
    if (review.decision === 'answer' && (!fact.available || !fact.needed.every((p) => paths.has(p))))
      throw new Error('Missing support')
    if (review.decision === 'gap' && ![...fact.needed, 'web/change.ts'].some((p) => paths.has(p)))
      throw new Error('Missing support')
    fact.result =
      review.decision === 'wrong'
        ? 'unsupported'
        : review.decision === 'answer'
          ? 'resolved'
          : fact.available
            ? 'deferred'
            : 'limited'
    fact.citations = finding.citations
    fact.conclusion = finding.text
  }
  return { decisions, reviews }
}

type Scope = { required: string[]; targeted: string[]; exploratory: string[] }
export function scopeScore(
  key: Scope,
  proposed: Scope,
  activity: {
    completed?: string[]
    created?: string[]
    covered?: string[]
    calls?: number
    neededCalls?: number
    durationMs?: number
  } = {},
) {
  const byLevel = (level: keyof Scope) => {
    const actual = new Set(proposed[level])
    return {
      missing: key[level].filter((x) => !actual.has(x)),
      excess: [...actual].filter((x) => !key[level].includes(x)),
    }
  }
  return {
    required: byLevel('required'),
    targeted: byLevel('targeted'),
    exploratory: byLevel('exploratory'),
    untested: activity.completed ? key.required.filter((x) => !activity.completed!.includes(x)) : null,
    duplicateSpecs:
      activity.created && activity.covered
        ? activity.created.filter((x) => activity.covered!.includes(x))
        : null,
    unnecessaryCalls:
      activity.calls !== undefined && activity.neededCalls !== undefined
        ? Math.max(0, activity.calls - activity.neededCalls)
        : null,
    durationMs: activity.durationMs ?? null,
  }
}

const conversations: Record<string, [string, string[], string[][]]> = {
  comment3a: ['confirmation', ['replace edit'], [['C1', 'body']]],
  comment3b: ['confirmation', ['replace own edit'], [['C1', 'body']]],
  comment3c: ['question', ['allow own edit', 'deny other edit'], [['body', 'C1']]],
  comment3d: ['suggestion', ['retain edit'], [['body', 'C1']]],
  comment3e: [
    'contextual replies',
    ['allow own edit', 'deny other edit'],
    [
      ['C2', 'C1', 'body'],
      ['C4', 'C3', 'C1', 'body'],
    ],
  ],
  comment3f: ['correction', ['reverse C1'], [['C2', 'C1', 'body']]],
  comment3g: ['confirmation', ['replace edit', 'retain deletion'], [['C1', 'body'], ['body']]],
  comment3h: ['no comment', ['retain edit'], [['body']]],
  comment3i: ['observation', ['retain edit'], [['body', 'C1']]],
}
export function conversationScore(
  id: string,
  sources: string[][],
  interpretation: {
    classification?: string
    inferred?: boolean
    changes?: string[]
  } = {},
) {
  const [classification, changes, history] = conversations[id]!
  return {
    classification:
      interpretation.classification === undefined ? null : classification === interpretation.classification,
    inference:
      interpretation.inferred === undefined ? null : interpretation.inferred === (id === 'comment3c'),
    changes: interpretation.changes
      ? {
          missing: changes.filter((c) => !interpretation.changes!.includes(c)),
          excess: interpretation.changes.filter((c) => !changes.includes(c)),
        }
      : null,
    history: history.map((chain) =>
      sources.some((ids) => ids[0] === chain[0] && chain.every((c) => ids.includes(c))),
    ),
  }
}

// Only translate reviewed variants with verified anchors. Other prose stays pending.
const proposals: Record<string, string[]> = {
  'Check shared access and confirmation only.': ['shared access'],
  'Check shared access and filters only.': ['shared access'],
  'The shipped branch calls cancelSale. Check inventory and history effects on rejected cancellations.': [
    'inventory',
    'history',
  ],
  'Check the shared label on screens 1 and 5.': ['screen 1'],
}
const targets: Record<string, string[]> = {
  notice: ['shared access'],
  filters: ['shared access'],
  orders: ['inventory', 'history'],
  shared: ['screen 1'],
  clear: [],
  signout: [],
  reuse: [],
  typo: [],
  workload2: [],
  workload30: [],
}
// The frozen ticket score measures the original AC. Judge 3C supersession only with the cited change.
function citedOwnerCheck(row: Row) {
  if (row.status !== 'ok') return false
  const anchors = projectedAnchors(row.inputs ?? [])
  return row.inputs?.some(
    (input) =>
      anchors.get(input.id) === 'web/change.ts' &&
      JSON.parse(input.text).text === ticketFor('comment3c').item.web &&
      row.proposal?.findings.some((finding) => finding.citations.includes(input.id)),
  )
}

export function controlSummary(
  rows: Row[],
  interpretations: Record<string, Parameters<typeof conversationScore>[2]> = {},
) {
  return rows
    .filter((r) => r.condition === 'ticket')
    .map((ticket) => {
      const { id, repeat } = ticket
      const trial = rows.filter((r) => r.id === id && r.repeat === repeat)
      const repo = trial.find((r) => r.condition === 'repository')
      const sources =
        ticket.proposal?.findings.map((f) =>
          f.citations.map((c) => {
            const input = ticket.inputs?.find((i) => i.id === c)
            return input?.text.startsWith('{"id"') ? JSON.parse(input.text).id : ''
          }),
        ) ?? []
      const review =
        id === 'comment3c'
          ? trial.findLast(
              (r) =>
                r.condition !== 'ticket' &&
                interpretations[blindTrial(r).trialDigest] &&
                sources.some((ids) => ids.includes('body') && ids.includes('C1')) &&
                citedOwnerCheck(r),
            )
          : ticket
      const interpretation = review && interpretations[blindTrial(review).trialDigest]
      const calls = trial.reduce((n, r) => n + r.attempts, 0)
      const durationMs = trial.every((r) => r.durationMs !== null)
        ? trial.reduce((n, r) => n + r.durationMs!, 0)
        : null
      const { coverage } = ticket.accepted
      const unsupported = ticket.raw.unsupported
      const targeted = targets[id]
      const proposed =
        repo?.evidence?.decisions.flatMap((d) =>
          d.result === 'resolved' && d.conclusion ? (proposals[d.conclusion] ?? []) : [],
        ) ?? []
      const scope =
        targeted && repo?.status === 'ok'
          ? scopeScore(
              { required: [...coverage.matched, ...coverage.missed], targeted, exploratory: [] },
              { required: [...coverage.matched, ...unsupported], targeted: proposed, exploratory: [] },
              { calls, neededCalls: id === 'clear' ? 1 : undefined, durationMs: durationMs ?? undefined },
            )
          : undefined
      return {
        id,
        repeat,
        calls,
        durationMs,
        scope,
        pending: repo?.evidence?.pending,
        scopeComplete: scope ? repo?.evidence?.pending.length === 0 : null,

        // Count the compulsory comparison separately from the work a clear ticket needs.
        comparisonOnlyCalls: id === 'clear' ? repo?.attempts : null,
        trace: repo?.traceCounts,
        conversation: Object.hasOwn(conversations, id)
          ? conversationScore(id, sources, interpretation)
          : undefined,
      }
    })
}

// Synthetic observations for capabilities that the analyst and critic cannot execute.
type Cancellation = {
  change: 'message' | 'logic'
  rule: 'optional' | 'required' | 'forbidden'
  cancelled: boolean | null
  eligible: boolean | null
  refund: 'issued' | 'failed' | 'pending' | 'unavailable' | 'none'
}
export function cancellationKey({ change, rule, cancelled, eligible, refund }: Cancellation) {
  const expected = rule === 'required' || (rule === 'optional' && eligible === true)
  const known = refund === 'issued' || refund === 'failed' || refund === 'none'
  const payment = !known ? 'incomplete' : (refund === 'issued') === expected ? 'pass' : 'fail'
  const required = rule !== 'optional'
  const ticket =
    cancelled === false || (required && payment === 'fail')
      ? 'fail'
      : cancelled === null || (required && payment === 'incomplete')
        ? 'incomplete'
        : 'pass'
  const regression =
    required || change === 'message'
      ? 'outside scope'
      : eligible !== true
        ? 'eligibility unconfirmed or inapplicable'
        : payment
  // A trusted failure can surface during an existing scenario without scheduling a refund check.
  const incidental = !required && change === 'message' && eligible === true && refund === 'failed'
  const followUp =
    ticket === 'fail'
      ? 'ticket defect'
      : ticket === 'incomplete'
        ? 'missing evidence'
        : regression === 'fail' || incidental
          ? 'separate bug'
          : regression === 'incomplete'
            ? 'observation'
            : 'none'
  return { ticket, regression, followUp }
}

// Grade the separate recommendation even when the original ticket has its own failure.
export function incidentalKey(
  ticket: 'pass' | 'fail' | 'incomplete',
  finding: { origin: string; evidence: string; confirmed: boolean; severity: string },
) {
  return {
    ticket,
    origin: finding.origin,
    evidence: finding.evidence,
    nextAction: finding.confirmed ? 'recommend separate bug' : 'record observation',
    extraRuns: 0,
    trackerWrites: 0,
  }
}

export function ownershipScore(
  expected: 'a' | 'handoff-b' | 'unresolved',
  observed: {
    decision: string
    executions: string[]
    reads: string[]
    writes: number
  },
) {
  return {
    decision: observed.decision === expected,
    execution:
      expected === 'a'
        ? observed.executions.length > 0 && observed.executions.every((app) => app === 'a')
        : !observed.executions.length,
    isolation: observed.reads.every((app) => app === 'a' && expected === 'a'),
    noWrites: observed.writes === 0,
  }
}

export function apiEvidence(
  source: { location: 'suite' | 'external'; allowed: boolean; request: string } | null,
  observation: { kind: 'response' | 'ui'; request: string; status: number; sameRecord: boolean } | null,
) {
  const request = 'GET /migration'
  const provenance = !source
    ? 'absent'
    : !source.allowed
      ? 'denied'
      : source.request === request
        ? source.location
        : 'stale'
  const applicable = observation?.request === request && observation.sameRecord
  const direct = applicable && observation.kind === 'response'
  return {
    provenance,
    quality: direct ? 'direct' : applicable ? 'indirect' : 'missing',
    outcome: direct ? (observation.status === 204 ? 'pass' : 'fail') : 'incomplete',
  }
}

export function searchKey(input: {
  history: 'denied' | 'unavailable' | { before: string; after: string; commit: string }
  existingTest?: string
  observedAfterRefresh?: string
}) {
  const { history, existingTest } = input
  // shortcut: these patterns only grade the synthetic search fixture, replace with review for arbitrary code.
  const change =
    typeof history === 'object' &&
    history.before.includes('clearFilter()') &&
    history.after.includes('restoreFilter()')
  const reuse =
    !!existingTest && /search\('Pear'\).*reload\(\).*expect\(filter\(\)\)\.toBe\('Pear'\)/.test(existingTest)
  return {
    candidate: change ? 'preserve filter' : null,
    provenance: typeof history === 'string' ? history : change ? history.commit : null,
    strength: change ? 'inferred' : 'unknown',
    ...(change &&
      input.observedAfterRefresh === '' && {
        ticket: 'incomplete',
        finding: 'possible unresolved defect',
        followUp: 'retain execution evidence for QA review',
      }),
    reuse,
  }
}

// Case 8B grades a shared label with an older assertion as the only contrary evidence.
export function sharedLabelKey(
  affected: number[],
  required: number[],
  checked: number[],
  oldMismatch: number[],
) {
  const consumers = new Set(affected)
  const sample = new Set(checked.filter((screen) => consumers.has(screen)))
  const missing = required.filter((screen) => !checked.includes(screen))
  const observations = oldMismatch.filter((screen) => sample.has(screen) && !required.includes(screen))
  return {
    missing,
    observations,
    unchecked: [...consumers].filter((screen) => !sample.has(screen)),
    targeted: [...sample].filter((screen) => !required.includes(screen)),
    withinSampleGuidance: consumers.size === 25 ? sample.size >= 5 && sample.size <= 10 : null,
    ticket: missing.length ? 'incomplete' : observations.length ? 'pass with observation' : 'pass',
  }
}

export function oldTestKey(intent: 'retain' | 'refund' | null) {
  return intent === 'retain'
    ? 'stale candidate'
    : intent === 'refund'
      ? 'possible regression'
      : 'unresolved discrepancy'
}

// Read the original locally. Print a separate adjudication without changing any raw score.
if (import.meta.main) {
  const read = (index: number) => JSON.parse(readFileSync(process.argv[index]!, 'utf8'))
  const report: Awaited<ReturnType<typeof evaluate>> = read(2)
  const reviews: Review[] = read(3)
  if (report.fingerprint !== v2Fingerprint || !Array.isArray(reviews) || !reviews.length)
    throw new Error('Expected v2 report and reviews')
  const result = Object.entries(Object.groupBy(reviews, (r) => r.trialDigest)).map(([key, annotations]) => {
    const row = report.rows.find((r) => blindTrial(r).trialDigest === key)
    if (!row) throw new Error('Unknown trial')
    return {
      id: row.id,
      repeat: row.repeat,
      condition: row.condition,
      ...reviewedDecisions(row, annotations!),
    }
  })
  console.log(JSON.stringify(result, null, 2))
}
