import { readFileSync } from 'node:fs'
import {
  HelperDescriptor,
  Observation,
  SourceRef,
  SpecPath,
  SpecProposal,
  TargetRef,
  type BehaviorContract,
  type HelperProposal,
  Regression,
} from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { verifyContract } from '@tickettest/intelligence'
import type { Broker } from '@tickettest/sessions'
import { author as workshop, type Job as HelperJob } from '@tickettest/helpers'
import { redact } from '@tickettest/platform'

export const instructions = readFileSync(new URL('../prompts/author.md', import.meta.url), 'utf8')
export interface Job {
  root: string
  ref: SourceRef
  contract: BehaviorContract
  target: TargetRef
  // Host-approved, credential-free consumer sources, including config and lockfile.
  files: ReadonlyMap<string, string>
  current: string[]
  example: string
  fixtures: Record<string, string>
  observations: { claim: string; observation: Observation }[]
  helpers: {
    decision: 'reuse' | 'staged'
    descriptor: HelperDescriptor
    callers: string[]
    patch?: HelperProposal
  }[]
  regressions?: Regression[]
  missing?: HelperJob[]
}

export function paths(input: SourceRef) {
  const { provider, host, scope, number } = SourceRef.parse(input)
  const key = provider + '-' + digest(JSON.stringify([host, scope])).slice(0, 24)
  return {
    create: 'tests/tickets/' + key + '/' + number + '.spec.ts',
    temporary: 'tests/temporary/' + key + '/' + number + '.spec.ts',
  }
}

export function context(job: Job) {
  const { ticket, claims, coverage, digest: contract } = verifyContract(job.contract)
  const ref = SourceRef.parse(job.ref)
  if (ticket !== ref.canonical || ticket !== [ref.provider, ref.host, ref.scope, ref.sourceId].join('/'))
    throw new Error('Wrong ticket')
  const approved = coverage.map((entry) => {
    const { key, action, preconditions } = claims.find((c) => c.id === entry.claim)!
    return { ...entry, key, action, preconditions }
  })
  const blocked = claims.filter((c) => c.status === 'blocked').map((c) => c.id)
  const target = TargetRef.parse(job.target)
  const observations = job.observations
    .filter(({ claim, observation }) =>
      approved.some(
        (c) =>
          c.claim === claim &&
          c.role === observation.role &&
          c.projects.includes(observation.project) &&
          observation.build === target.build,
      ),
    )
    .map(({ claim, observation }) => ({ claim, observation: Observation.parse(observation) }))
  const entries = paths(ref)
  const current = job.current.map((path) => {
    const contents = job.files.get(SpecPath.parse(path))
    if (!contents) throw new Error('Missing current spec')
    return { path, base: digest(contents), contents }
  })
  const allowedWrites = [...job.current, ...Object.values(entries).filter((path) => !job.files.has(path))]
  const helpers = job.helpers.map((h) => ({
    decision: h.decision,
    descriptor: HelperDescriptor.parse(h.descriptor),
    callers: h.callers,
    base: h.patch ? h.patch.base : h.descriptor.digest,
  }))
  const regressions = Regression.array().parse(job.regressions ?? [])
  for (const r of regressions) {
    if (r.inferred ? !blocked.includes(r.claim) : !approved.some((c) => c.claim === r.claim))
      throw new Error('Invalid regression scope')
  }
  const scenarios = [
    ...approved,
    ...claims
      .filter((c) => regressions.some((r) => r.inferred && r.claim === c.id))
      .map((c) => ({ claim: c.id, role: c.actor, projects: c.projects, preconditions: c.preconditions })),
  ]

  const data = {
    approved,
    observations,
    fixtures: job.fixtures,
    current,
    entries,
    helpers,
    regressions,
    example: job.example.slice(0, 2000),
    capabilities: job.missing?.map((m) => m.request.action) ?? [],
  }
  const bases = [...job.files].sort(([a], [b]) => a.localeCompare(b)).map(([p, s]) => [p, digest(s)])
  const input = digest(JSON.stringify([contract, blocked, scenarios, target, data, bases, instructions]))
  const sources = new Map([
    ['instructions', instructions],
    ['context', redact(JSON.stringify(data))],
    ['input', input],
  ])
  return {
    ticket,
    contract,
    approved,
    blocked,
    target,
    observations,
    current,
    entries,
    helpers,
    scenarios,
    regressions,
    input,
    sources,
    allowedWrites,
  }
}

export async function author(job: Job, broker: Broker) {
  const { ticket, scenarios, blocked, sources, allowedWrites, input } = context(job)
  if (!scenarios.length) return { kind: 'blocked' as const, blocked }
  const result = await broker.propose({
    ticket,
    role: 'author',
    allowedWrites,
    sources,
    allowedInputs: [...sources.keys()],
    requiredClaims: scenarios.map((c) => c.claim),
  })
  if (result.questions.length) {
    const missing = job.missing?.find((m) => result.questions.includes('helper:' + m.request.action))
    if (missing)
      return {
        kind: 'helper' as const,
        job: missing,
        proposal: await workshop(job.root, broker, ticket, missing),
      }
    return {
      kind: 'blocked' as const,
      blocked: [...new Set([...blocked, ...scenarios.map((c) => c.claim)])],
      questions: result.questions,
    }
  }
  if (result.findings.length !== 1) throw new Error('Expected one coverage map')
  const map = JSON.parse(result.findings[0]!.text)
  const changes = result.changes.map(({ path, contents }) => ({
    path,
    contents,
    base: job.files.has(path) ? digest(job.files.get(path)!) : null,
  }))
  return { kind: 'proposal' as const, proposal: SpecProposal.parse({ ...map, input, changes }) }
}
