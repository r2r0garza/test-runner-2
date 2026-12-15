import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  Investigation,
  type BehaviorContract,
  type Claim,
  type Decision,
  type EvidenceAnchor,
  type Snapshot,
} from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import { SessionError, sessionTimeoutMs, type Broker } from '@tickettest/sessions'
import { clean, exportFile } from '@tickettest/trackers'
import { analyze } from './analyst.js'
import type { Excerpt } from './excerpts.js'
import { checks, missingExample, pendingPayment } from './checks.js'
import { applicableRows, conversation, interpret, related } from './conversation.js'
import { ownership } from './ownership.js'
import { impact } from './impact.js'
import { captureInventory, inventory, type RepositoryContext } from './repositories.js'
import { reconcile, traceSubset, type Policy } from './reconcile.js'

const hash = (value: unknown) => digest(JSON.stringify(value))
type Analysis = Awaited<ReturnType<typeof analyze>>
interface Options {
  analysis?: Analysis
  broker?: Broker
  review?: boolean
  previous?: BehaviorContract
  decisions?: Decision[]
  signal?: AbortSignal
  assertCurrent?: () => void
  probeDeployment?: () => Promise<NonNullable<RepositoryContext['deployment']>>
}
function read(file: string) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
}

function plan(contract: BehaviorContract, discussion: ReturnType<typeof conversation>) {
  const groups = new Map<string, Claim[]>()
  for (const c of contract.claims) {
    if (c.coverage !== 'required') continue
    const numbered =
      c.expectation &&
      /^(permission|rule) \d+\b/i.test(c.expectation) &&
      /\b(permission|authorization|access)\b/i.test(c.action)
    const scoped =
      numbered &&
      applicableRows(c.expectation!, discussion).some((r) =>
        [...r.context, r.item].some((e) => /\b(permission|rule) \d+\b/i.test(e.text)),
      )
    const rule =
      numbered && !scoped ? c.expectation!.replace(/^(permission|rule) \d+\b/i, '$1') : c.expectation
    const key = hash([
      c.actor,
      c.preconditions,
      c.observed,
      c.action,
      rule ?? c.id,
      c.projects,
      c.observable,
      c.negative,
      c.excluded,
      c.sources.map((s) => s.id),
      c.decision && [
        c.decision.answer === c.expectation ? rule : c.decision.answer,
        c.decision.observable,
        c.decision.owner,
        c.decision.source,
      ],
    ])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(c)
  }
  return [...groups.values()]
}

function search(
  { current, pinned }: ReturnType<typeof captureInventory>,
  subset: BehaviorContract,
  remaining: () => number,
) {
  if (remaining() <= 0) return { findings: [], gaps: current.gaps, limited: [] }
  const trace = impact(pinned, subset)
  const limited = new Set<string>()
  if (current.gaps.some((g) => g.reason === 'truncated') && trace.findings.length < 128) {
    for (const claim of subset.claims) limited.add(claim.id)
  } else if (trace.gaps.some((g) => g.reason === 'truncated')) {
    // The frozen tracer has one global limit. Give each claim a first observation before taking a second.
    const limit = 128
    const queues = []
    for (const claim of subset.claims) {
      pinned.signal?.throwIfAborted()
      if (queues.length >= limit || remaining() <= 0) {
        limited.add(claim.id)
        continue
      }
      const one = impact(pinned, traceSubset(subset, [claim]))
      if (one.gaps.some((g) => g.reason === 'truncated')) limited.add(claim.id)
      queues.push(one.findings.filter((f) => f.classification === 'observation'))
    }
    trace.findings = []
    for (let round = 0; queues.some((q) => q.length > round); round++) {
      for (const queue of queues) {
        const finding = queue[round]
        if (!finding) continue
        if (trace.findings.length < limit) trace.findings.push(finding)
        else limited.add(finding.claim)
      }
    }
  }
  return {
    findings: trace.findings.filter((f) => f.classification === 'observation'),
    gaps: trace.gaps,
    limited: [...limited],
  }
}

export async function resolveEvidence(
  context: RepositoryContext,
  snapshot: Snapshot,
  input: Policy,
  options: Options = {},
) {
  const start = Date.now()
  const {
    team,
    profile: { app },
    root,
  } = context
  if (input.workspace && (team !== input.workspace.team || app !== input.workspace.profile.app))
    throw new Error('Foreign workspace')
  exportFile([snapshot])
  const mismatch = ownership(snapshot, [app])
  if (mismatch) throw new Error(mismatch.reason)
  const policy = { ...input, workspace: { team, profile: { app } }, investigate: true }
  const ticket = snapshot.ref.canonical
  const file = workspacePath(root, '.tickettest/resolution/' + hash([team, app, ticket]) + '.json')
  const saved = read(file)
  const identity = hash([14, team, app, ticket, policy])
  const prior =
    saved?.data && saved?.identity === identity && saved.digest === hash(saved.data) ? saved.data : undefined
  const resumed = prior?.revision === snapshot.revision
  const spent = resumed ? (prior.spentMs ?? 0) : 0
  const deadline = start + sessionTimeoutMs - spent
  const remaining = () => deadline - Date.now()
  const { signal, broker, assertCurrent } = options
  assertCurrent?.()
  signal?.throwIfAborted()
  const analysis: Analysis =
    options.analysis ??
    (resumed && !(broker && !prior.analysis?.findings.length) ? prior.analysis : undefined) ??
    (broker ? await analyze(broker, snapshot, signal, assertCurrent) : undefined)
  if (!analysis) throw new SessionError('missing_provider')
  assertCurrent?.()
  const contract = reconcile(snapshot, analysis, policy, options.previous, options.decisions)
  const investigations: Investigation[] = []
  const contentKeys: Record<string, string> = {}
  let review: string | { text: string; anchors: EvidenceAnchor[]; investigations: string[] }[] | undefined
  let reviewKey: string | undefined
  let lookup: { key: string; result: ReturnType<typeof search> } | undefined
  function checkpoint(finished = false) {
    const spentMs = finished ? 0 : Math.max(0, sessionTimeoutMs - remaining())
    const data = {
      revision: snapshot.revision,
      analysis,
      investigations,
      contentKeys,
      lookup,
      reviewKey,
      review,
      spentMs,
    }
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    atomicWrite(file, JSON.stringify({ identity, data, digest: hash(data) }))
  }
  if (!resumed) checkpoint()
  async function probe() {
    try {
      const selected = options.probeDeployment ? await options.probeDeployment() : context.deployment
      signal?.throwIfAborted()
      assertCurrent?.()
      return selected
    } catch (error) {
      checkpoint()
      throw error
    }
  }
  const deployment = remaining() > 0 ? await probe() : undefined
  const discussion = conversation(snapshot, policy.criteria)
  const rows = new Map(discussion.map((r) => [r.item.id, r]))
  const groups = plan(contract, discussion)
  const selected = {
    ...context,
    repositories: remaining() > 0 ? context.repositories : {},
    deployment,
    revision: 'deployed' as const,
    signal,
    deadline,
    historyTicket: snapshot.evidence.some((e) => e.kind === 'implementation')
      ? undefined
      : snapshot.ref.number,
  }
  const subset = traceSubset(
    contract,
    groups.map((g) => g[0]!),
  )
  signal?.throwIfAborted()
  const capture = captureInventory(selected)
  const { current } = capture
  const lookupKey = hash([identity, subset, deployment, capture.key])
  const searchReused = remaining() > 0 && prior?.lookup?.key === lookupKey
  const result: ReturnType<typeof search> = searchReused
    ? prior.lookup.result
    : search(capture, subset, remaining)
  if (remaining() > 0) lookup = { key: lookupKey, result }
  const limited = new Set(result.limited)
  const trace = { ...result, revisions: current.results.map((r) => r.revision) }
  const verified = new Set(
    trace.revisions
      .filter((r) => deployment?.build && r.deployed && r.selected === r.deployed)
      .map((r) => r.repository),
  )
  // A base comparison is useful only for a selected path that actually changed.
  const touched = new Set(trace.findings.flatMap((f) => f.evidence.map((a) => a.repository + '/' + a.path)))
  const baseRepos = Object.fromEntries(
    trace.revisions
      .filter(
        (r) =>
          r.base &&
          (!deployment || verified.has(r.repository)) &&
          r.changed.some((path) => touched.has(r.repository + '/' + path)),
      )
      .map((r) => [r.repository, context.repositories[r.repository]!]),
  )
  const base =
    remaining() > 0 && Object.keys(baseRepos).length
      ? inventory({ ...context, repositories: baseRepos, signal, deadline, revision: 'base' })
      : undefined
  const proposed =
    remaining() > 0 &&
    trace.revisions.some(
      (r) => r.head && (r.head !== r.selected || (deployment && !verified.has(r.repository))),
    )
      ? impact({ ...context, signal, deadline, revision: undefined }, subset)
      : undefined
  const { sourceReader, localLimit, viewerEditRule } = await import('./excerpts.js')
  const reader = sourceReader(current)
  const baseReader = base && sourceReader(base)
  const permissions = current.results.map((r) => [r.revision.repository, r.share])
  const changes = discussion.filter((r) => r.item.kind === 'implementation')
  const bases = new Map(trace.revisions.map((r) => [r.repository, r.base]))
  function matchesChange(item: Snapshot['evidence'][number], anchor: EvidenceAnchor) {
    const repo = /^pr:([^#]+)#/.exec(item.id)?.[1]
    return (
      (!repo || repo.toLowerCase() === context.repositories[anchor.repository]?.github.toLowerCase()) &&
      (!item.head || item.head === anchor.commit || item.merge === anchor.commit) &&
      (!item.base || item.base === bases.get(anchor.repository)) &&
      (!item.paths?.length || item.paths.some((p) => p.replace(/^\//, '') === anchor.path))
    )
  }
  function original(c: Claim) {
    if (c.key.startsWith('unmapped-')) return c.action
    const clauses = snapshot.evidence
      .filter((e) => policy.criteria.includes(e.id) && c.sources.some((s) => s.id === e.id))
      .flatMap((e) =>
        e.text
          .split(/[;\n]+/)
          .map((t) => t.trim())
          .filter(Boolean),
      )
    if (c.expectation && clauses.some((line) => line.includes(c.expectation!))) return c.expectation
    const matches = clauses.filter((line) => related(line, c.expectation ?? c.action))
    return matches.length === 1 ? matches[0]! : (c.expectation ?? c.action)
  }
  const summary = []
  const candidates = new Map<string, EvidenceAnchor>()
  const guides = new Map<string, string>()
  const reviewFacts: {
    key: string
    fact: string
    actor: string
    preconditions: string[]
    observable: string
    gaps: string[]
    excerpts: string[]
  }[] = []
  const targeted = []
  const reasons = []
  let reused = 0
  const assigned = new Set<string>()
  for (const group of groups) {
    const began = Date.now()
    const claim = group[0]!
    const fact = original(claim)
    const observable = claim.decision?.observable ?? claim.observable
    const directRequest =
      observable === 'request' &&
      /^(GET|POST|PUT|DELETE|PATCH) \/\S+ returns [1-5]\d\d[.]?$/i.test(claim.decision?.answer ?? fact)

    const observations = trace.findings.filter((f) => f.claim === claim.id)
    const source: Excerpt[] = []
    const gaps = new Set<string>()
    if (limited.has(claim.id)) gaps.add('Source search truncated for this claim. Additional paths may exist.')
    const claims = group.map(({ id, scope }) => ({ id, scope }))
    const paths = new Map<string, Excerpt[]>()
    for (const f of observations) {
      if (signal?.aborted || remaining() <= 0) break
      if (deployment && !f.evidence.every((a) => verified.has(a.repository))) continue
      const via = /“(.+)”/.exec(f.rationale)?.[1]
      if (!via) continue
      const parent = f.evidence.at(-2)
      const chain = parent ? paths.get(hash(parent)) : []
      if (!chain) continue
      const last = f.evidence.at(-1)!
      const parts = reader.select(
        last,
        via,
        gaps,
        chain.filter((s) => s.anchor.repository === parent?.repository && s.anchor.path === parent.path),
      )
      if (!parts.length) continue
      const path = [...chain, ...parts]
      paths.set(hash(last), path)
      source.push(...parts)
      reasons.push({ claims, reason: f.rationale, evidence: path.map((s) => s.anchor) })
    }
    const refs = source.map((s) => s.anchor)
    const before = baseReader ? source.flatMap(baseReader.previous) : []
    const old = before.map((s) => s.code).join('\n')
    const ownerChange = source.some(
      (part) =>
        viewerEditRule(part) === 'own' &&
        (!changes.length ||
          changes.some((r) => r.kind !== 'excluded' && matchesChange(r.item, part.anchor))) &&
        before.some(
          (b) =>
            b.anchor.path === part.anchor.path &&
            b.anchor.repository === part.anchor.repository &&
            b.anchor.commit === bases.get(part.anchor.repository) &&
            viewerEditRule(b) === 'none',
        ),
    )
    const interpretation = interpret(fact, discussion, ownerChange)
    const ids = new Set([
      ...group.flatMap((c) => c.sources.map((s) => s.id)).filter((id) => rows.get(id)?.kind !== 'excluded'),
      ...interpretation.history.flatMap((r) => [r.id, ...r.context]),
    ])
    for (const item of snapshot.evidence) {
      if (item.kind === 'report' && !policy.criteria.includes(item.id) && related(fact, item.text))
        ids.add(item.id)
    }
    for (const { item, kind } of changes)
      if (kind !== 'excluded' && item.paths?.length && refs.some((a) => matchesChange(item, a)))
        ids.add(item.id)
    const evidence = snapshot.evidence
      .filter((e) => ids.has(e.id))
      .map(({ id, anchor, hash }) => ({ id, anchor, hash }))
    const pins = trace.revisions
      .filter((r) => !refs.length || refs.some((a) => a.repository === r.repository))
      .map(({ repository, selected, head, base, deployed }) => [repository, selected, head, base, deployed])
    const checkedRepos = new Set(pins.map((pin) => pin[0]))
    const content = hash([
      identity,
      deployment,
      pins.map(([repository, , , base, deployed]) => [repository, base, deployed]),
      claims,
      group.map((c) => c.decision),
      context.repositories,
      permissions.filter(([repo]) => checkedRepos.has(String(repo))),
      refs.map(({ commit, ...anchor }) => anchor),
      before.map((b) => b.anchor),
      [...gaps],
      trace.gaps,
      snapshot.gaps,
      interpretation,
      evidence
        .filter((e) => !policy.criteria.includes(e.id))
        .map((e) => [e.id, e.anchor, rows.get(e.id)?.scopeHash ?? e.hash]),
    ])
    const key = hash([content, pins])
    // Only rebind plain conclusions after re-tracing every excerpt on the new head.
    const cached = Investigation.safeParse(
      prior?.investigations?.find(
        (i: Investigation) =>
          i.key === key ||
          (!deployment &&
            refs.length &&
            !i.maintenance &&
            !i.conflicts.length &&
            prior.contentKeys?.[i.key] === content),
      ),
    )
    contentKeys[key] = content
    const stopped = signal?.aborted ? 'cancelled' : remaining() <= 0 ? 'budget_exhausted' : undefined
    const result: Investigation = {
      schema: 1,
      key,
      claims,
      fact: group.length > 1 && /^(permission|rule) \d+/i.test(fact) ? claim.action : fact,
      checked: [...ids, ...trace.revisions.map((r) => r.repository + '@' + r.selected)],
      support: [...evidence, ...refs, ...before.map((b) => b.anchor)],
      conflicts: [],
      conclusion: [],
      hints: [],
      gaps: [...gaps],
      blockers: [],
      attempts: 1 + refs.length + before.length,
      elapsedMs: 0,
      stop: 'no-new-anchors',
    }
    const material = (gap: string) =>
      gap === pendingPayment ? result.blockers.includes(gap) : !directRequest || gap !== missingExample
    if (stopped) {
      result.stop = stopped
      result.blockers.push('Investigation interrupted: ' + stopped)
      result.gaps.push(...result.blockers)
    } else if (cached.success && !['cancelled', 'budget_exhausted'].includes(cached.data.stop)) {
      Object.assign(result, cached.data, {
        key,
        support: result.support,
        conflicts: cached.data.conflicts.map((a) =>
          'id' in a ? (evidence.find((e) => e.id === a.id) ?? a) : a,
        ),
        checked: result.checked,
        attempts: 0,
        elapsedMs: 0,
      })
      reused++
    } else {
      const expected = claim.decision?.answer ?? interpretation.outcomes.map((o) => o.text).join('\n')
      if (interpretation.conflictingReplies.length) {
        result.conflicts.push(...evidence.filter((e) => interpretation.conflictingReplies.includes(e.id)))
        if (!claim.decision)
          result.blockers.push('Opposing replies leave the affected permission unresolved.')
      }
      checks(fact, source, old, expected, result)
      if (interpretation.outcomes.some((o) => o.basis !== 'original'))
        result.conclusion.push(...interpretation.outcomes.map((o) => o.basis + ': ' + o.text))
      if (
        deployment &&
        trace.findings.some(
          (f) => f.claim === claim.id && f.evidence.some((a) => !verified.has(a.repository)),
        )
      )
        result.gaps.push('Selected build lacks a verified mapping for part of the source path.')
      if (!refs.length) result.gaps.push('No matching implementation path verified.')
      if (observable === 'none') result.blockers.push('Identify an observable result.')
      if (
        !claim.expectation &&
        !claim.decision &&
        !interpretation.outcomes.some((o) => o.basis === 'confirmed')
      )
        result.blockers.push('Expected outcome unverified.')
      result.gaps.push(...result.blockers)
      if (observable === 'request')
        result.hints.push('Verify the specified HTTP response independently of the UI.')
      if (!result.conclusion.length && !result.hints.length && !result.gaps.length)
        result.gaps.push('Confirm the observable for this action on the selected build.')
      const denied = trace.gaps.filter(
        (g) =>
          g.reason === 'denied' &&
          (!trace.revisions.length ||
            related(
              [fact, ...result.gaps].join(' '),
              g.repository + ' ' + context.repositories[g.repository]?.role,
            )),
      )
      if (result.gaps.some(material) && denied.length)
        result.gaps.push('Repository access denied: ' + denied.map((g) => g.repository).join(', '))
      if (result.conflicts.length) result.stop = 'conflict'
      else if (limited.has(claim.id) || gaps.has(localLimit)) result.stop = 'truncated'
      else if (result.gaps.some(material) && denied.length) result.stop = 'denied'
      else if (!result.gaps.some(material) && (result.conclusion.length || result.hints.length))
        result.stop = 'sufficient'
      result.elapsedMs = Date.now() - began
    }
    const reviewGaps = result.gaps.filter(material)
    const excerpts: string[] = []
    for (const { anchor, text } of source) {
      assigned.add(anchor.repository + '/' + anchor.path)
      if (
        options.review &&
        result.stop === 'no-new-anchors' &&
        reviewGaps.length &&
        current.results.some((r) => r.share && r.revision.repository === anchor.repository)
      ) {
        const id = hash(anchor)
        guides.set(id, JSON.stringify({ anchor, text: clean(text) }))
        excerpts.push(id)
      }
    }
    if (excerpts.length)
      reviewFacts.push({
        key,
        fact: result.fact,
        actor: claim.actor,
        preconditions: claim.preconditions,
        observable,
        gaps: reviewGaps,
        excerpts,
      })
    for (const { test, anchor } of source) if (test) candidates.set(hash(anchor), anchor)
    for (const hint of result.hints.filter((h) => /shared|eligibility|inferred|unintended/i.test(h)))
      targeted.push({ claims, reason: fact, hint, evidence: result.support })

    investigations.push(Investigation.parse(result))
    if (investigations.length % 16 === 0) checkpoint()
    for (const c of group) {
      const working = c === claim ? interpretation : interpret(original(c), discussion, ownerChange)
      const criterion = c.sources.find((a) => policy.criteria.includes(a.id))
      const assertions = c.decision
        ? [
            {
              text: c.decision.answer,
              basis: 'approved',
              citations: c.decision.source === 'local' ? [] : [c.decision.source],
            },
          ]
        : working.outcomes
            .filter(
              (o) =>
                o.basis === 'confirmed' ||
                (o.basis === 'original' && c.expectation && !working.conflictingReplies.length),
            )
            .map((o) => ({
              ...o,
              citations: o.citations.length ? o.citations : [(criterion ?? c.sources[0]!).id],
            }))
      for (const outcome of working.outcomes)
        if (outcome.basis === 'inferred' && !c.decision)
          targeted.push({
            claims: [{ id: c.id, scope: c.scope }],
            reason: working.original,
            hint: 'Inferred check: ' + outcome.text,
            evidence: result.support,
          })
      summary.push({
        criterion,
        assertions,
        observed: c.observed,
        blockers: result.blockers,
        actor: c.actor,
        preconditions: c.preconditions,
        action: c.action,
        observable: c.decision?.observable ?? c.observable,
        decision: c.decision,
        source: c.sources[0],
        id: c.id,
        scope: c.scope,
        status: c.status,
        investigation: key,
        ...working,
        effect:
          result.blockers.length || !assertions.length
            ? 'incomplete'
            : c.decision
              ? 'approved'
              : 'pending approval',
        next: result.gaps,
      })
    }
  }
  assertCurrent?.()
  if (broker && options.review && guides.size && !signal?.aborted) {
    checkpoint()
    const sources = new Map(guides)
    sources.set(
      'review',
      'Identify verification paths and possible conflicts only. Cite excerpt IDs. Never approve or change requirements.',
    )
    sources.set(
      'claims',
      JSON.stringify({
        team,
        app,
        ticket,
        revision: snapshot.revision,
        deployment: deployment && hash(deployment),
        facts: reviewFacts,
      }),
    )
    function checkBudget() {
      signal?.throwIfAborted()
      if (remaining() <= 0) throw new SessionError('budget_exhausted')
    }
    async function beforeDispatch() {
      checkBudget()
      if (options.probeDeployment && hash(await options.probeDeployment()) !== hash(deployment))
        throw new Error('Stale deployment')
      assertCurrent?.()
      checkBudget()
      const fresh = captureInventory(selected)
      checkBudget()
      if (fresh.key !== capture.key) throw new Error('Stale impact')
    }
    const fingerprint = hash([lookupKey, [...sources]])
    try {
      if (prior?.reviewKey === fingerprint && Array.isArray(prior.review)) {
        await beforeDispatch()
        review = prior.review
        reviewKey = fingerprint
      } else {
        const timeoutMs = remaining()
        if (timeoutMs <= 0) throw new SessionError('budget_exhausted')
        const draft = await broker.propose(
          {
            ticket,
            role: 'critic',
            sources,
            allowedInputs: [...sources.keys()],
            timeoutMs,
            beforeDispatch,
          },
          signal,
        )
        await beforeDispatch()
        review = draft.findings.map((f) => {
          if (!f.citations.length || f.citations.some((id) => !guides.has(id)))
            throw new SessionError('invalid_proposal')
          const anchors = f.citations.map((id) => JSON.parse(guides.get(id)!).anchor as EvidenceAnchor)
          const matches = reviewFacts.filter((i) => f.citations.every((id) => i.excerpts.includes(id)))
          if (!matches.length) throw new SessionError('invalid_proposal')
          return { text: clean(f.text), anchors, investigations: matches.map((i) => i.key) }
        })
        reviewKey = fingerprint
      }
    } catch (error) {
      if (!(error instanceof SessionError)) {
        checkpoint()
        throw error
      }
      review = error.code
    }
  }
  checkpoint(
    !signal?.aborted &&
      review !== 'cancelled' &&
      review !== 'timeout' &&
      review !== 'budget_exhausted' &&
      !investigations.some((i) => i.stop === 'budget_exhausted'),
  )
  const approvedIds = new Set(contract.coverage.map((c) => c.claim))
  const verification = investigations.flatMap(({ key, claims, fact, hints, gaps, blockers, support }) => {
    const approved = claims.filter((c) => approvedIds.has(c.id))
    return approved.length
      ? [{ investigation: key, claims: approved, reason: fact, hints, gaps, blockers, support }]
      : []
  })
  const revisions = trace.revisions.map((r) => ({
    ...r,
    targetVerified: verified.has(r.repository),
  }))
  const unassigned = revisions.flatMap((r) =>
    r.changed
      .filter((p) => !assigned.has(r.repository + '/' + p))
      .map((path) => ({
        repository: r.repository,
        path,
        reason:
          trace.gaps.some((g) => g.repository === r.repository && g.reason === 'truncated') || limited.size
            ? 'Search truncated before a claim link was verified.'
            : 'No verified statement or dependency linked this change to a claim.',
      })),
  )
  return {
    schema: 1,
    team,
    app,
    ticket,
    revision: snapshot.revision,
    policy,
    analysis,
    contract,
    summary,
    investigations,
    conversation: discussion.map(({ item, kind, context, excludedReason }) => ({
      excludedReason,
      id: item.id,
      kind,
      context: context.map((e) => e.id),
    })),
    deployment,
    revisions,
    unassigned,
    proposed: proposed && { revisions: proposed.revisions, gaps: proposed.gaps, findings: proposed.findings },
    testingCandidates: [...candidates.values()],
    maintenance: investigations.flatMap((i) =>
      i.maintenance
        ? [
            {
              ...i.maintenance,
              claims: i.claims,
              investigation: i.key,
              targetVerified: [...i.maintenance.tests, ...i.maintenance.implementation].every((a) =>
                verified.has(a.repository),
              ),
              intent: i.support.filter((a) => 'id' in a),
            },
          ]
        : [],
    ),
    targeted,
    reasons,
    limitations: [
      ...snapshot.gaps,
      ...trace.gaps,
      ...(base?.gaps ?? []).filter((g) => !trace.gaps.some((t) => hash(t) === hash(g))),
    ],
    review,
    searchReused,
    reused,
    elapsedMs: Date.now() - start,
    approved: contract.coverage,
    exploration: contract.claims.filter((c) => c.coverage === 'exploration'),
    verification,
    incomplete: summary.some((c) => c.effect !== 'approved'),
    unresolved: summary.filter((c) => c.status !== 'approved'),
    conflicts: investigations.filter((i) => i.conflicts.length),
  }
}
