import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AnalystFinding, Proposal as Envelope } from '@tickettest/contracts'
import type { BehaviorContract, Proposal, RedactedJob, Session, Usage } from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { analyze, impact, reconcile, reviewImpact, type RepositoryContext } from '@tickettest/intelligence'
import { Broker, claude, codex, copilot, FakeSession, SessionError, type Request } from '@tickettest/sessions'
import { evidence, seal, source } from '@tickettest/trackers'

const dir = 'tests/fixtures/analyst/'
const read = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const fixture = (name: string) => JSON.parse(read(dir + name + '.json'))
type Patterns = Record<string, string[]>
interface Key {
  required: string[][]
  observables?: Record<string, string>
  anchors?: Record<string, string[]>
  observable?: string
  questions?: Patterns
  conflicts?: Patterns
  answered?: string[]
  forbidden: string[]
  disposition?: string
}
interface Ticket {
  title: string
  body?: string
  state?: string
  description?: string
  criteria?: string[]
  inventory?: string
  deployments?: Record<string, 'merged' | 'previous'>
  comment?: string
  review?: string
  withhold?: boolean
  denyPayments?: boolean
  comments?: string[]
  pr?: string
  web: string
  base?: string
  unchanged?: string
  api?: string
}
interface Recording {
  action: string
  findings?: string[]
  observables?: string[]
  actions?: string[]
  results: (string | null)[]
  questions?: string[]
  related?: string
  anchors?: string[][]
  observable?: string
  review?: string
  previousReview?: string
  diff?: string
  reviewQuestions?: string[]
}
const tickets: Record<string, Ticket> = fixture('tickets')
const policies: Record<string, string> = fixture('policies')
const keys: Record<string, Key> = fixture('keys')
const recordings: Record<string, Recording> = fixture('recordings')
export const cases = Object.keys(keys)
export const fingerprint = digest(
  JSON.stringify([
    tickets,
    policies,
    keys,
    recordings,
    read('packages/intelligence/prompts/analyst.md'),
    read('packages/intelligence/src/impact.ts'),
    read('packages/sessions/src/protocol.ts'),
  ]),
)
// Keep the eight frozen cases reproducible while additional scenarios undergo review.
const reviewKeys = fixture('review/keys')
const reviewTickets: Record<string, Ticket> = fixture('review/tickets')
const reviewRecordings = fixture('review/recordings')
export const reviewCases = Object.keys(reviewKeys)
const reviewFingerprint = digest(JSON.stringify([fingerprint, reviewTickets, reviewKeys, reviewRecordings]))
Object.assign(keys, reviewKeys)
Object.assign(tickets, reviewTickets)
Object.assign(recordings, reviewRecordings)

const v2Prompt = read(dir + 'v2/analyst.md')
const development = fixture('development')
tickets.development = { title: development.title, body: development.body, web: '' }
recordings.development = { action: 'archive', results: ['Archived badge appears'] }
keys.development = { required: [['Archived badge appears']], forbidden: [] }

// Change the evaluation projection before hashing. Keep production parsing and validation intact.
class EvaluationBroker extends Broker {
  override propose(request: Request, signal?: AbortSignal) {
    if (request.role !== 'analyst') return super.propose(request, signal)
    const sources = new Map(request.sources)
    sources.delete('analyst-v1')
    sources.set('analyst-v2', v2Prompt)
    return super.propose({ ...request, sources, allowedInputs: [...sources.keys()] }, signal)
  }
}

const additional: Record<string, Ticket> = fixture('v2/tickets')
const additionalKeys: Record<string, Key> = fixture('v2/keys')
const additionalRecordings: Record<string, Partial<Recording>> = fixture('v2/recordings')
const facts: Record<string, Record<string, Fact>> = fixture('v2/facts')
export const v2Cases = [...cases.filter((id) => id !== 'comment'), ...reviewCases, ...Object.keys(additional)]
export const v2Fingerprint = digest(
  JSON.stringify([
    reviewFingerprint,
    v2Prompt,
    additional,
    additionalKeys,
    additionalRecordings,
    facts,
    v2Cases,
  ]),
)
Object.assign(tickets, additional)
Object.assign(keys, additionalKeys)

export function ticketFor(id: string) {
  const [name, app = 'a'] = id.split('-')
  const item = tickets[name!]!
  const ref = source({
    provider: 'github',
    host: 'github.com',
    scope: 'shop',
    sourceId: name!,
    alias: 'orange/shop',
    number: Object.keys(tickets).indexOf(name!) + 1,
  })
  const snapshot = seal({
    schema: 1,
    ref,
    aliases: [ref.alias],
    title: item.title,
    kind: name!.startsWith('bug') ? 'bug' : 'story',
    state: item.state ?? 'open',
    captured: '2026-12-12T00:00:00Z',
    tags: [],
    fields: {},
    extensions: {},
    gaps: [],
    evidence: ['description', 'body', 'comment', 'pr', 'review']
      .flatMap((anchor) => {
        const text =
          anchor === 'body'
            ? (item.criteria?.join('\n') ?? item.body)
            : item[anchor as 'description' | 'comment' | 'pr' | 'review']
        return text
          ? [
              evidence({
                id: anchor,
                anchor,
                text,
                url: ref.url,
                author: '7',
                kind:
                  anchor === 'body' || anchor === 'description'
                    ? 'report'
                    : anchor === 'pr'
                      ? 'implementation'
                      : anchor === 'review'
                        ? 'review'
                        : 'comment',
              }),
            ]
          : []
      })
      .concat(
        (item.comments ?? []).map((text, i) => {
          const anchor = 'C' + (i + 1)
          return evidence({
            id: anchor,
            anchor,
            text,
            url: ref.url,
            kind: 'comment',
            author: String(8 + (i % 2)),
            created: new Date(Date.UTC(2026, 11, 11, 10, i)).toISOString(),
          })
        }),
      ),
  })
  const policy = {
    workspace: { team: 'orange', profile: { app } },
    projects: ['chromium'],
    verifiedOwners: item.comments ? [] : ['owner'],
    criteria: name!.startsWith('bug') ? [] : ['body'],
  }
  return { snapshot, policy, item, app }
}

function repositories(root: string, id: string, environment: string) {
  const { item, app, policy } = ticketFor(id)
  const context: RepositoryContext = { root, ...policy.workspace, repositories: {} }
  const bindings: Record<string, unknown> = {}
  mkdirSync(join(root, 'testing'))
  function add(role: string, line: string, unchanged?: string) {
    const path = join(root, role)
    mkdirSync(path)
    const date = '2026-01-01T00:00:00Z'
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: path,
        stdio: 'pipe',
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_AUTHOR_DATE: date,
          GIT_COMMITTER_DATE: date,
          GIT_AUTHOR_NAME: 'Test',
          GIT_COMMITTER_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.test',
          GIT_COMMITTER_EMAIL: 'test@example.test',
        },
      }).trim()
    git('init', '-q', '--template=', '--object-format=sha1')
    function commit() {
      git('add', '.')
      git('commit', '-qm', 'fixture')
      return git('rev-parse', 'HEAD')
    }
    writeFileSync(join(path, 'private.ts'), 'function cancelOrder() { unauthorizedExcerpt() }')
    writeFileSync(join(path, 'secret.ts'), 'const password = "plantedSecret"')
    if (unchanged) writeFileSync(join(path, 'notice.ts'), unchanged)
    if (item.deployments) writeFileSync(join(path, 'change.ts'), 'function browseList() { previousBuild() }')
    if (item.base) writeFileSync(join(path, 'change.ts'), item.base)
    const base = commit()
    writeFileSync(join(path, 'change.ts'), line)
    const head = commit()
    if (item.deployments) {
      const build = item.deployments[environment]
      if (!build) throw new Error('Unknown target deployment')
      const deployed = build === 'merged' ? head : base
      writeFileSync(join(path, 'change.ts'), 'function manageOrders() { unreleasedBuild() }')
      commit()
      // Explicitly pin the reader to the target. There is no linked PR.
      bindings[role] = { path, head: deployed, deployed, share: true }
    } else bindings[role] = { path, base, head, share: true }
    if (item.denyPayments && role === 'payments') delete bindings[role]
    context.repositories[role] = {
      role,
      github: 'orange/' + role,
      paths: item.withhold ? ['change.ts'] : ['change.ts', 'notice.ts', 'secret.ts'],
    }
  }
  add('web', item.web, item.unchanged)
  if (item.api) {
    add('api', item.api)
    if (item.inventory) add('inventory', item.inventory)
    else add('payments', policies[app]!)
  }
  writeFileSync(
    join(root, 'testing/repositories.local.json'),
    JSON.stringify({ version: 1, repositories: bindings }),
  )
  return context
}

type Condition = 'ticket' | 'diff' | 'repository'
export function recorded(job: RedactedJob, recording: Recording, condition: Condition, v2 = false): Proposal {
  const { protocol, schema, role, inputDigest } = job
  const envelope = { protocol, schema, role, inputDigest, changes: [] }
  if (role === 'critic') {
    const excerpts = job.inputs.filter((i) => i.text.startsWith('{"anchor"'))
    return {
      ...envelope,
      findings: (condition === 'repository' && recording.findings
        ? recording.findings
        : [(condition === 'diff' ? recording.diff : recording.review) ?? 'Check the cited path.']
      ).map((text) => ({
        citations:
          v2 || recording.actions || recording.results[0] === null
            ? excerpts.map((i) => i.id)
            : [excerpts[0]!.id],
        text,
      })),
      questions: recording.reviewQuestions ?? [],
    }
  }
  const cite = (anchors: string[]) =>
    anchors.map((anchor) => job.inputs.find((i) => i.text.startsWith('{"id":"' + anchor + '"'))!.id)
  const finding = {
    actor: 'user',
    action: recording.action,
    preconditions: [],
    observed: null,
    priority: 'normal',
    outcomes: recording.results.map((expectation, i) => ({
      key: 'item-' + i,
      expectation,
      excluded: [],
      negative: /^(No |Viewers)|cannot|rejected|read only/.test(expectation ?? ''),
      observable: expectation ? (recording.observables?.[i] ?? recording.observable ?? 'ui') : 'none',
      coverage: 'required',
    })),
  }
  const citations = cite(recording.related ? ['body', recording.related] : ['body'])
  const findings =
    recording.actions || recording.anchors
      ? finding.outcomes.map((outcome, i) => ({
          text: JSON.stringify({
            ...finding,
            action: recording.actions?.[i] ?? recording.action,
            outcomes: [outcome],
          }),
          citations: recording.anchors ? cite(recording.anchors[i]!) : citations,
        }))
      : [{ text: JSON.stringify(finding), citations }]
  return { ...envelope, findings, questions: recording.questions ?? [] }
}

type Analysis = Awaited<ReturnType<typeof analyze>>
type Readable = {
  questions: string[]
  findings: { sources: string[]; outcomes: Analysis['findings'][number]['outcomes'] }[]
}
// Recover independently readable outcomes for scoring only. Never submit these for reconciliation.
function readable(job: RedactedJob, proposal: Proposal): Readable | undefined {
  const parsed = Envelope.safeParse(proposal)
  if (!parsed.success) return
  const anchors = new Map(
    job.inputs.filter((i) => /^[a-f0-9]{64}$/.test(i.id)).map((i) => [i.id, JSON.parse(i.text).id as string]),
  )
  const findings = parsed.data.findings.flatMap((f) => {
    try {
      const outcomes = AnalystFinding.shape.outcomes.parse(JSON.parse(f.text).outcomes)
      return [{ outcomes, sources: f.citations.map((c) => anchors.get(c) ?? '') }]
    } catch {
      return []
    }
  })
  return { questions: parsed.data.questions, findings }
}
const matches = (text: string, patterns: string[] = []) => patterns.some((p) => new RegExp(p, 'i').test(text))
function measure(expected: string[], found: Set<string>) {
  const matched = expected.filter((x) => found.has(x))
  return {
    matched,
    missed: expected.filter((x) => !found.has(x)),
    total: expected.length,
    ratio: expected.length ? matched.length / expected.length : null,
  }
}
export function score(id: string, analysis?: Readable, critic?: Proposal) {
  const key = keys[id]!
  const supported = new Set<string>(),
    conflicts = new Set<string>(),
    material = new Set<string>()
  const unsupported: string[] = [],
    unresolved: string[] = [],
    answered: string[] = [],
    redundant: string[] = []
  for (const finding of analysis?.findings ?? []) {
    if (finding.sources.slice(1).includes('comment')) conflicts.add('comment')
    for (const o of finding.outcomes) {
      if (o.coverage !== 'required' || !o.expectation) continue
      const rule = key.required.find((variants) =>
        variants.some((v) => v.toLowerCase() === o.expectation!.toLowerCase()),
      )
      const [primary, ...related] = key.anchors?.[rule?.[0] ?? ''] ?? ['body']
      if (
        rule &&
        finding.sources[0] === primary &&
        related.every((anchor) => finding.sources.includes(anchor)) &&
        o.observable === (key.observables?.[rule[0]!] ?? key.observable ?? 'ui')
      )
        supported.add(rule[0]!)
      else {
        unsupported.push(o.expectation)
        if (!matches(o.expectation, key.forbidden)) unresolved.push(o.expectation)
      }
    }
  }
  const questions = [...(analysis?.questions ?? []), ...(critic?.questions ?? [])]
  const seen = new Set<string>()
  for (const q of questions) {
    const decision = Object.entries(key.questions ?? {}).find(([, patterns]) => matches(q, patterns))?.[0]
    const normalized = decision ?? q.toLowerCase().replace(/\W/g, '')
    if (seen.has(normalized)) redundant.push(q)
    else if (decision) material.add(decision)
    else if (matches(q, key.answered)) answered.push(q)
    else unresolved.push(q)
    seen.add(normalized)
  }
  for (const text of [...questions, ...(critic?.findings.map((f) => f.text) ?? [])])
    for (const [name, patterns] of Object.entries(key.conflicts ?? {}))
      if (matches(text, patterns)) conflicts.add(name)
  return {
    coverage: measure(
      key.required.map((r) => r[0]!),
      supported,
    ),
    ambiguities: measure(Object.keys(key.questions ?? {}), material),
    conflicts: measure(Object.keys(key.conflicts ?? {}), conflicts),
    unsupported,
    answered,
    redundant,
    material: [...material],
    unresolved,
    questions,
  }
}

interface Fact {
  claim: string
  needs: string[]
  answers: string[]
  gaps: string[]
  wrong: string[]
}
const normalized = (text: string) => text.trim().toLowerCase().replace(/[.]$/, '')
export function projectedAnchors(inputs: RedactedJob['inputs']) {
  const anchors = new Map<string, string>()
  for (const input of inputs) {
    if (!input.text.startsWith('{"anchor"')) continue
    const { anchor, text } = JSON.parse(input.text)
    if (digest(JSON.stringify(anchor)) === input.id && digest(text) === anchor.digest)
      anchors.set(input.id, anchor.repository + '/' + anchor.path)
  }
  return anchors
}
export function assess(
  id: string,
  condition: Condition,
  inputs: RedactedJob['inputs'],
  critic: Proposal | undefined,
  accepted: ReturnType<typeof score>,
  complete = true,
) {
  const anchors = projectedAnchors(inputs)
  const pending = new Set(critic?.findings.map((f) => f.text))
  // Exact reviewed variants only. Route other wording to blind review.

  const decisions = Object.entries(facts[id] ?? {}).map(([name, rule]) => {
    const available = rule.needs.every((path) => [...anchors.values()].includes(path))
    const supports = (f: Proposal['findings'][number]) =>
      rule.needs.every((path) => f.citations.some((c) => anchors.get(c) === path))
    const matches = (phrases: string[]) =>
      critic?.findings.find((f) => phrases.some((p) => normalized(p) === normalized(f.text)))
    const answer = matches(rule.answers),
      gap = matches(rule.gaps),
      wrong = matches(rule.wrong)
    const finding = wrong ?? answer ?? gap
    let result = 'unresolved'
    if (!complete) result = 'incomplete'
    else if (wrong || (answer && gap)) result = 'unsupported'
    else if (answer) result = available && supports(answer) ? 'resolved' : 'unsupported'
    else if (gap) {
      const relevant = gap.citations.some((c) =>
        [...rule.needs, 'web/change.ts'].includes(anchors.get(c) ?? ''),
      )
      result = available ? 'deferred' : relevant ? 'limited' : 'unsupported'
    }
    if (finding && result !== 'incomplete') pending.delete(finding.text)
    return {
      name,
      claim: rule.claim,
      available: complete ? available : null,
      needed: rule.needs,
      result,
      conclusion: finding?.text,
      citations: finding?.citations ?? [],
    }
  })
  const resolved = decisions.filter((f) => f.result === 'resolved').map((f) => f.name)
  const limited = decisions.filter((f) => f.result === 'limited').map((f) => f.name)
  return {
    decisions,
    resolution: measure(
      decisions.filter((f) => f.available).map((f) => f.name),
      new Set(resolved),
    ),
    gaps: measure(
      decisions.filter((f) => f.available === false).map((f) => f.name),
      new Set(limited),
    ),
    unsupported: decisions.filter((f) => f.result === 'unsupported').map((f) => f.name),
    pending: [...pending, ...accepted.questions],
    condition,
  }
}

const routes = { codex, claude, copilot }
type Provider = keyof typeof routes | 'recorded'
interface Options {
  v2?: boolean
  provider?: Provider
  ids?: string[]
  repeats?: number
  limit?: number
  environment?: 'DEV' | 'TEST' | 'STAGE'
  simulate?: (job: RedactedJob, proposal: Proposal) => Proposal | undefined
}
export async function evaluate({
  v2 = false,
  provider = 'recorded',
  ids = v2 ? v2Cases : cases,
  environment = 'DEV',
  repeats = 1,
  limit = 6,
  simulate,
}: Options = {}) {
  const live = provider !== 'recorded'
  if (
    (live && (!Object.hasOwn(routes, provider) || simulate)) ||
    !Number.isInteger(repeats) ||
    repeats < 1 ||
    repeats > 3 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 48 ||
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) =>
      v2
        ? !v2Cases.includes(id) && !(id === 'development' && ids.length === 1)
        : !cases.includes(id) && !reviewCases.includes(id),
    )
  )
    throw new Error('Invalid evaluation selection')
  let calls = 0,
    dispatched = 0
  const stop = AbortSignal.timeout(600000)
  async function trial(id: string, root: string, repeat: number, context: RepositoryContext) {
    const { snapshot, policy, item } = ticketFor(id)
    let rawAnalysis: Readable | undefined,
      analysis: Analysis | undefined,
      contract: BehaviorContract | undefined
    async function run(condition: Condition) {
      const usage: Usage[] = []
      let proposal: Proposal | undefined,
        job: RedactedJob | undefined,
        reason: string | undefined,
        status = 'ok',
        attempts = 0
      const adapter = live ? routes[provider]({ usage: (u) => usage.push(u) }) : new FakeSession()
      const session: Session = {
        probe: (signal) => adapter.probe(signal),
        async propose(input, signal) {
          job = input
          if ((live || simulate) && dispatched >= limit) throw new SessionError('budget_exhausted')
          attempts++
          dispatched++
          if (live) {
            calls++
            proposal = await adapter.propose(input, signal)
          } else {
            const recording = v2
              ? ({ ...recordings[id], ...additionalRecordings[id] } as Recording)
              : recordings[id]!
            proposal = recorded(
              input,
              item.deployments?.[environment] === 'previous'
                ? { ...recording, review: recording.previousReview }
                : recording,
              condition,
              v2,
            )
            if (simulate) proposal = simulate(input, proposal)
          }
          if (!proposal) throw new Error('missing')
          if (
            proposal.findings.length === 0 &&
            proposal.questions.some((q) => /cannot assist|refuse|can't comply/i.test(q))
          )
            throw new Error('refused')
          return proposal
        },
      }
      const broker = new (v2 ? EvaluationBroker : Broker)(root, { analyst: session, critic: session })
      const start = performance.now()
      let traceCounts: { references: number; distinct: number } | undefined
      let critic: Proposal | undefined
      try {
        if ((live || simulate) && dispatched >= limit) throw new SessionError('budget_exhausted')
        if (condition === 'ticket') {
          analysis = await analyze(broker, snapshot, stop)
          contract = reconcile(snapshot, analysis, policy)
        } else if (contract) {
          const selected =
            condition === 'diff'
              ? { ...context, repositories: { web: { ...context.repositories.web!, paths: ['change.ts'] } } }
              : context
          const trace = impact(selected, contract)
          if (v2) {
            const anchors = trace.findings
              .filter((f) => f.classification === 'observation')
              .flatMap((f) => f.evidence.map((a) => JSON.stringify(a)))
            traceCounts = { references: anchors.length, distinct: new Set(anchors).size }
          }
          if (trace.gaps.length) {
            reason = trace.gaps.map((g) => g.repository + '/' + g.reason).join(', ')
            if (
              !item.denyPayments ||
              !trace.gaps.every((g) => g.repository === 'payments' && g.reason === 'denied')
            )
              throw new Error('context_gap')
          }
          critic = await reviewImpact(selected, contract, trace.key, broker, stop)
          if (!critic) status = 'missing_context'
        } else status = 'missing_contract'
      } catch (e) {
        if (
          e instanceof Error &&
          [
            'Invalid evidence citation',
            'Unsupported expectation',
            'Duplicate claim key',
            'Unsupported observation',
          ].includes(e.message)
        )
          reason = e.message
        else if (e instanceof Error && e.name === 'ZodError') reason = 'Schema mismatch'
        status =
          e instanceof SessionError
            ? e.code
            : e instanceof Error && ['missing', 'refused', 'context_gap'].includes(e.message)
              ? e.message
              : condition !== 'ticket'
                ? 'review_failed'
                : analysis
                  ? 'rejected'
                  : 'invalid'
      }
      const durationMs = live ? Math.round(performance.now() - start) : null
      const costUSD =
        attempts && usage.length === attempts && usage.every((u) => u.costUSD !== undefined)
          ? usage.reduce((n, u) => n + u.costUSD!, 0)
          : null
      const captured = job as RedactedJob | undefined
      if (condition === 'ticket' && captured && proposal) rawAnalysis = readable(captured, proposal)
      const raw = score(
        id,
        rawAnalysis,
        condition === 'ticket' ? undefined : Envelope.safeParse(proposal).data,
      )
      const accepted = score(id, contract ? analysis : undefined, critic)
      const evidence = v2
        ? assess(id, condition, captured?.inputs ?? [], critic, accepted, status === 'ok')
        : undefined
      return {
        id,
        repeat,
        condition,
        status,
        reason,
        durationMs,
        traceCounts,
        costUSD,
        attempts,
        usage: usage.length ? usage : null,
        ...(item.deployments && { environment, build: item.deployments[environment] }),
        ...(item.criteria && {
          criteria: item.criteria.map((line, i) => ({
            ac: i + 1,
            ...measure(line.split('; '), new Set(accepted.coverage.matched)),
          })),
        }),
        evidence,
        inputDigest: captured?.inputDigest,
        inputs: captured?.inputs,
        proposal,
        raw,
        accepted,
        reviewTarget: keys[id]!.disposition,
        blocked: contract?.claims.filter((c) => c.status === 'blocked').map((c) => c.scope) ?? [],
        lost: raw.coverage.matched.filter((x) => !accepted.coverage.matched.includes(x)),
        unsupportedApprovals:
          contract?.coverage.filter((c) => accepted.unsupported.includes(c.assertion)) ?? [],
      }
    }
    const rows = [await run('ticket')]
    if (id === 'development') return rows
    if (item.pr) rows.push(await run('diff'))
    rows.push(await run('repository'))
    return rows
  }
  const rows: Awaited<ReturnType<typeof trial>> = []
  for (const id of ids) {
    const root = mkdtempSync(join(tmpdir(), 'evaluation-'))
    try {
      const context = repositories(root, id, environment)
      for (let i = 1; i <= repeats; i++) rows.push(...(await trial(id, root, i, context)))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
  return {
    provider,
    model: null,
    prompt: v2 ? 'analyst-v2/impact-v1' : 'analyst-v1/impact-v1',
    fingerprint: v2
      ? v2Fingerprint
      : ids.some((id) => reviewCases.includes(id))
        ? reviewFingerprint
        : fingerprint,
    calls,
    rows,
  }
}

type Result = Awaited<ReturnType<typeof evaluate>>
type Row = Result['rows'][number]
function factTotals(rows: Row[]) {
  const facts = rows.flatMap((row) => row.evidence?.decisions ?? [])
  function count(available: boolean, result: string) {
    const total = facts.filter((f) => f.available === available).length
    const found = facts.filter((f) => f.result === result).length
    return { found, total, ratio: total ? found / total : null }
  }
  return {
    resolution: count(true, 'resolved'),
    gaps: count(false, 'limited'),
    unsupported: facts.filter((f) => f.result === 'unsupported').length,
    deferred: facts.filter((f) => f.result === 'deferred').length,
    pending: rows.reduce((n, r) => n + (r.evidence?.pending.length ?? 0), 0),
  }
}
function factChanges(a: Row, b: Row) {
  return (b.evidence?.decisions ?? []).flatMap((f) => {
    const prior = a.evidence?.decisions.find((p) => p.name === f.name)
    return prior && (prior.result !== f.result || prior.available !== f.available)
      ? [
          {
            name: f.name,
            from: prior.result,
            to: f.result,
            wasAvailable: prior.available,
            available: f.available,
          },
        ]
      : []
  })
}
function totals(rows: Row[], stage: 'raw' | 'accepted') {
  const scores = rows.map((r) => r[stage])
  function count(metric: 'coverage' | 'ambiguities' | 'conflicts') {
    const found = scores.reduce((n, s) => n + s[metric].matched.length, 0)
    const total = scores.reduce((n, s) => n + s[metric].total, 0)
    return { found, total, ratio: total ? found / total : null }
  }
  return {
    coverage: count('coverage'),
    ambiguities: count('ambiguities'),
    conflicts: count('conflicts'),
    unsupported: scores.flatMap((s) => s.unsupported).length,
    answered: scores.flatMap((s) => s.answered).length,
    redundant: scores.flatMap((s) => s.redundant).length,
    material: scores.flatMap((s) => s.material).length,
    unresolved: scores.flatMap((s) => s.unresolved).length,
  }
}

export function report(result: Result) {
  const { rows } = result
  const groups = Object.entries(Object.groupBy(rows, (r) => r.condition)).map(([condition, group]) => {
    const trials = group!
    return {
      condition,
      trials: trials.length,
      failed: trials.filter((r) => r.status !== 'ok').length,
      durationMs: trials.every((r) => r.durationMs !== null)
        ? trials.reduce((n, r) => n + r.durationMs!, 0)
        : null,
      costUSD: trials.every((r) => r.costUSD !== null) ? trials.reduce((n, r) => n + r.costUSD!, 0) : null,
      attempts: trials.reduce((n, r) => n + r.attempts, 0),
      facts: factTotals(trials),
      raw: totals(trials, 'raw'),
      accepted: totals(trials, 'accepted'),
    }
  })
  const pairs = rows
    .filter((r) => r.condition !== 'ticket')
    .map((r) => {
      const before = rows.find((b) => b.id === r.id && b.repeat === r.repeat && b.condition === 'ticket')!
      const a = before.accepted,
        b = r.accepted
      return {
        id: r.id,
        repeat: r.repeat,
        condition: r.condition,
        delta:
          r.status !== 'ok'
            ? null
            : {
                facts: factChanges(before, r),
                coverage: b.coverage.matched.length - a.coverage.matched.length,
                missedConflicts: b.conflicts.missed.length - a.conflicts.missed.length,
                material: b.material.length - a.material.length,
                unsupported: b.unsupported.length - a.unsupported.length,
                durationMs: r.durationMs,
                costUSD: r.costUSD,
              },
      }
    })
  const stability = rows
    .filter((r) => r.repeat > 1)
    .map((r) => {
      const initial = rows.find((b) => b.id === r.id && b.condition === r.condition)!
      const same = (a: string[], b: string[]) => JSON.stringify(a.toSorted()) === JSON.stringify(b.toSorted())
      return {
        id: r.id,
        condition: r.condition,
        repeat: r.repeat,
        stable:
          initial.status !== 'ok' || r.status !== 'ok' || initial.inputDigest !== r.inputDigest
            ? null
            : {
                facts: factChanges(initial, r).length === 0,
                conflicts: same(initial.accepted.conflicts.matched, r.accepted.conflicts.matched),
                behaviors: same(initial.accepted.coverage.matched, r.accepted.coverage.matched),
                blocked: same(initial.blocked, r.blocked),
                questions: same(initial.accepted.questions, r.accepted.questions),
              },
      }
    })
  const runs = Object.values(Object.groupBy(rows, (r) => JSON.stringify([r.id, r.repeat])))
  const complete = runs.filter((run) => run!.every((r) => r.status === 'ok')).length
  const unattended = {
    complete,
    partial: runs.length - complete,
    manualWaits: rows.filter((r) => r.status === 'awaiting_manual').length,
    // The session protocol reports a manual wait but has no interactive prompt counter.
    prompts: null,
  }
  return { ...result, groups, pairs, stability, unattended }
}

// Compare like cases only. A previous run becomes a baseline by explicit review.
export function compare(current: Result, baseline: Result) {
  if (
    baseline.fingerprint !== current.fingerprint ||
    baseline.prompt !== current.prompt ||
    baseline.provider !== current.provider ||
    baseline.model !== current.model
  )
    throw new Error('Incompatible baseline')
  const changes = current.rows.map((row) => {
    const { id, condition, repeat } = row
    const previous = baseline.rows.find(
      (b) =>
        b.id === id &&
        b.condition === condition &&
        b.repeat === repeat &&
        b.environment === row.environment &&
        b.build === row.build,
    )
    const reason = !previous
      ? 'missing_baseline'
      : previous.status !== 'ok' || row.status !== 'ok'
        ? 'incomplete'
        : !row.inputDigest || previous.inputDigest !== row.inputDigest
          ? 'changed_input'
          : null
    if (!previous || reason) return { id, condition, repeat, change: null, reason }
    const before = previous.accepted,
      after = row.accepted
    return {
      id,
      condition,
      repeat,
      change: {
        status: row.status,
        facts: factChanges(previous, row),
        lost: before.coverage.matched.filter((x) => !after.coverage.matched.includes(x)),
        gained: after.coverage.matched.filter((x) => !before.coverage.matched.includes(x)),
        newMissedConflicts: after.conflicts.missed.filter((x) => !before.conflicts.missed.includes(x)),
        lostQuestions: before.material.filter((x) => !after.material.includes(x)),
        unsupported: after.unsupported.length - before.unsupported.length,
        rawUnsupported: row.raw.unsupported.length - previous.raw.unsupported.length,
      },
    }
  })

  for (const old of baseline.rows) {
    if (
      !current.rows.some(
        (r) =>
          r.id === old.id &&
          r.condition === old.condition &&
          r.repeat === old.repeat &&
          r.environment === old.environment &&
          r.build === old.build,
      )
    )
      changes.push({
        id: old.id,
        condition: old.condition,
        repeat: old.repeat,
        change: null,
        reason: 'missing_current',
      })
  }
  return changes
}
