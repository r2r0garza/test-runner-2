import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  AnalystFinding,
  BehaviorContract,
  Decision,
  type Claim,
  type Conflict,
  type Evidence,
  type Snapshot,
} from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import { clean, exportFile } from '@tickettest/trackers'
import type { analyze } from './analyst.js'

type Analysis = Awaited<ReturnType<typeof analyze>>
export interface Policy {
  workspace?: { team: string, profile: { app: string } }
  projects: string[]
  criteria: string[]
  verifiedOwners: string[]
}

// shortcut: audit list items and semicolon clauses, review free prose for further splits.
const clauses = (e: Evidence) =>
  e.text
    .split(/[\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
const hash = (value: unknown) => digest(JSON.stringify(value))
const product = (e: Evidence) => ['report', 'field', 'comment'].includes(e.kind)
const implementation = (e: Evidence) => ['implementation', 'review', 'candidate'].includes(e.kind)

function assertClean(value: unknown) {
  JSON.stringify(value, (_, v) => {
    if (typeof v === 'string' && clean(v) !== v) throw new Error('Unsafe contract text')
    return v
  })
}

export function reconcile(
  snapshot: Snapshot,
  analysis: Analysis,
  policy: Policy,
  previous?: BehaviorContract,
  answers: Decision[] = [],
): BehaviorContract {
  exportFile([snapshot])
  if (previous) previous = verifyContract(previous)
  const ticket = snapshot.ref.canonical
  const workspace = policy.workspace
  const scopeId = workspace ? [workspace.team, workspace.profile.app] : []
  if (
    ticket !== analysis.ticket ||
    snapshot.revision !== analysis.revision ||
    (previous && previous.ticket !== ticket)
  )
    throw new Error('Stale or foreign analysis')
  const evidence = new Map(snapshot.evidence.map((e) => [e.id, e]))
  function lookup(id: string) {
    const item = evidence.get(id)
    if (!item) throw new Error('Unknown source')
    return item
  }
  const criteria = new Set(policy.criteria)
  const projects = [...new Set(policy.projects)].sort()
  const claims: Claim[] = []
  const pending = new Map(answers.map((d) => [d.scope, Decision.parse(d)]))
  if (pending.size !== answers.length) throw new Error('Duplicate decision')
  const findings = analysis.findings.map(({ sources, ...finding }) => ({
    ...AnalystFinding.parse(finding),
    sources,
  }))
  function missingClaim(id: string, line: string) {
    findings.push({
      actor: 'Unspecified',
      action: line,
      observed: null,
      preconditions: [],
      priority: 'normal',
      sources: [id],
      outcomes: [
        {
          key: 'unmapped-' + digest(line).slice(0, 32),
          expectation: null,
          excluded: [],
          negative: false,
          coverage: 'required',
          observable: 'none',
        },
      ],
    })
  }
  // An omitted criterion must remain visible even when the analyst returns only questions.
  for (const id of criteria) {
    const e = lookup(id)
    if (!product(e)) throw new Error('Invalid criterion source')
    const covered = findings
      .filter((f) => f.sources[0] === id)
      .flatMap((f) => f.outcomes)
      .filter((o) => o.coverage === 'required')
    const lines = new Set(clauses(e))
    if (!lines.size && !covered.length) missingClaim(id, id)
    for (const line of lines)
      if (!covered.some((o) => o.expectation && line.includes(o.expectation))) missingClaim(id, line)
  }
  if (!findings.some((f) => f.outcomes.some((o) => o.coverage === 'required'))) {
    const report = snapshot.evidence.find(product)
    if (!report) throw new Error('Missing ticket evidence')
    missingClaim(report.id, 'reproduce the reported issue')
  }
  for (const { sources, outcomes, ...context } of findings) {
    const [primary, ...related] = sources.map(lookup)
    if (!primary || new Set(sources).size !== sources.length) throw new Error('Invalid anchors')
    if (context.observed && !sources.some((id) => lookup(id).text.includes(context.observed!)))
      throw new Error('Unsupported observation')
    related.sort((a, b) => (a.id < b.id ? -1 : 1))
    const anchors = [primary, ...related].map(({ id, anchor, hash }) => ({ id, anchor, hash }))
    for (const outcome of outcomes) {
      const { expectation, key, coverage } = outcome
      const support = expectation && clauses(primary).filter((line) => line.includes(expectation))
      const unmapped = key.startsWith('unmapped-')
      if (
        (expectation && (!product(primary) || !support?.length)) ||
        outcome.excluded.some((s) => !product(primary) || !primary.text.includes(s))
      )
        throw new Error('Unsupported expectation')
      const matches = previous?.claims.filter(
        (c) =>
          c.sources[0]?.id === primary.id &&
          c.actor === context.actor &&
          c.action === context.action &&
          c.expectation === expectation,
      )
      const match = matches?.length === 1 && expectation ? matches[0] : undefined
      const keyed = previous?.claims.find((c) => c.sources[0]?.id === primary.id && c.key === key)
      const id = match?.id ?? keyed?.id ?? hash([ticket, primary.id, key])
      if (claims.some((c) => c.id === id)) throw new Error('Duplicate claim key')
      const prior = previous?.claims.find((c) => c.id === id)
      const conflicts: Conflict[] = related.map((e) => ({
        source: e.id,
        kind: implementation(e) ? 'implementation' : criteria.has(e.id) ? 'competing' : 'clarification',
        question: implementation(e) ? null : `Does ${e.id} change the result of ${context.action}?`,
      }))
      // Bind the quoted clause, not sibling criteria in the same edited description.
      const scope = hash([
        ...scopeId,
        id,
        primary.id,
        context,
        { ...outcome, key: undefined },
        projects,
        primary.kind,
        primary.kind === 'comment' ? primary.author : null,
        primary.anchor,
        criteria.has(primary.id),
        support || primary.hash,
        related.filter((e) => !implementation(e)).map((e) => [e.hash, criteria.has(e.id)]),
      ])
      let decision = pending.get(scope)
      pending.delete(scope)
      if (
        !decision &&
        prior?.decision?.scope === scope &&
        policy.verifiedOwners.includes(prior.decision.owner)
      )
        decision = prior.decision
      if (decision) {
        const { owner, source, answer } = decision
        if (!policy.verifiedOwners.includes(owner) || coverage !== 'required')
          throw new Error('Unauthorized decision')
        if (source !== 'local') {
          const item = lookup(source)
          const authorized = item.kind === 'comment' ? item.author === owner : criteria.has(source)
          if (
            !authorized ||
            !sources.includes(source) ||
            !item.text.includes(answer) ||
            (source === primary.id && answer !== expectation)
          )
            throw new Error('Unauthorized decision')
        }
        if (unmapped) throw new Error('Extract missing criteria before approval')
        for (const c of conflicts) c.question = null
      } else if (coverage === 'required') {
        const question = unmapped
          ? `What assertion covers “${context.action}”?`
          : !expectation || outcome.observable === 'none'
            ? `After ${context.action}, what should ${context.actor} see or receive?`
            : `After ${context.action}, should ${context.actor} expect “${expectation}”?`
        conflicts.push({ source: primary.id, kind: expectation ? 'review' : 'missing', question })
      }
      claims.push({
        ...context,
        ...outcome,
        id,
        scope,
        projects,
        sources: anchors,
        conflicts,
        status: decision ? 'approved' : coverage === 'required' ? 'blocked' : 'proposed',
        ...(decision && { decision }),
      })
    }
  }
  if (pending.size) throw new Error('Stale decision')

  claims.sort((a, b) => (a.id < b.id ? -1 : 1))
  const coverage = claims.flatMap((c) =>
    c.decision
      ? [
          {
            claim: c.id,
            role: c.actor,
            projects,
            negative: c.negative,
            assertion: c.decision.answer,
            excluded: c.excluded,
            observable: c.decision.observable,
          },
        ]
      : [],
  )

  const contract = BehaviorContract.parse({
    schema: 1,
    ticket,
    revision: snapshot.revision,
    claims,
    questions: analysis.questions,
    coverage,
    digest: approvedDigest(ticket, claims, coverage),
  })
  assertClean(contract)
  return contract
}

function approvedDigest(ticket: string, claims: Claim[], coverage: BehaviorContract['coverage']) {
  const approved = claims
    .filter((c) => c.decision)
    .map((c) => [
      c.id,
      c.scope,
      c.sources[0]?.id,
      c.actor,
      c.action,
      c.preconditions,
      c.observed,
      c.priority,
      c.expectation,
      c.observable,
      c.excluded,
      c.coverage,
      c.negative,
      c.projects,
      c.status,
      c.decision,
    ])
  return hash([ticket, approved, coverage])
}

export function semanticDiff(before: BehaviorContract, after: BehaviorContract) {
  const old = new Map(before.claims.map((c) => [c.id, c]))
  const added: string[] = [],
    changed: string[] = []
  for (const claim of after.claims) {
    const prior = old.get(claim.id)
    if (!prior) added.push(claim.id)
    else if (prior.scope !== claim.scope || hash([prior.decision]) !== hash([claim.decision]))
      changed.push(claim.id)
    old.delete(claim.id)
  }
  return { added, changed, removed: [...old.keys()] }
}

export function verifyContract(value: unknown) {
  const contract = BehaviorContract.parse(value)
  assertClean(contract)
  if (contract.digest !== approvedDigest(contract.ticket, contract.claims, contract.coverage))
    throw new Error('Approved contract digest mismatch')
  return contract
}

export function saveContract(root: string, value: BehaviorContract) {
  const contract = verifyContract(value)
  const key = digest(contract.ticket)
  const file = workspacePath(root, 'testing/contracts/' + key + '.json')
  const notes = workspacePath(root, 'testing/decisions/' + key + '.md')
  const data = JSON.stringify(contract, null, 2) + '\n'
  const decisions = contract.claims.flatMap((c) => (c.decision ? [c.decision] : []))
  const markdown =
    '# Approved decisions\n\n' +
    decisions
      .map(
        (d) =>
          [
            d.answer,
            'Owner ' + d.owner,
            'Source ' + d.source,
            'Scope ' + d.scope,
            'Observable ' + d.observable,
          ]
            .join('\n')
            .replace(/^/gm, '    ') + '\n\n',
      )
      .join('')
  mkdirSync(dirname(file), { recursive: true })
  mkdirSync(dirname(notes), { recursive: true })
  const old = existsSync(file) ? readFileSync(file, 'utf8') : undefined
  if (old !== undefined && old !== data) {
    const history = workspacePath(root, 'testing/contracts/history/' + key + '/' + digest(old) + '.json')
    mkdirSync(dirname(history), { recursive: true })
    atomicWrite(history, old)
  }
  if (!existsSync(notes) || readFileSync(notes, 'utf8') !== markdown) atomicWrite(notes, markdown)
  if (old !== data) atomicWrite(file, data)
  return { file, notes }
}
