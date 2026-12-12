import { z } from 'zod'
import { Digest } from './job.js'

const text = z.string().trim().min(1)
const list = z.array(text)
const observable = z.enum(['ui', 'request', 'none'])
const context = {
  actor: text,
  preconditions: list,
  action: text,
  observed: text.nullable(),
  priority: z.enum(['high', 'normal', 'low']),
}
const outcome = {
  key: z.string().regex(/^[\w-]{1,64}$/),
  expectation: text.nullable(),
  excluded: list,
  negative: z.boolean(),
  observable,
  coverage: z.enum(['required', 'exploration']),
}
export const AnalystFinding = z.strictObject({
  ...context,
  outcomes: z.array(z.strictObject(outcome)).min(1),
})
export type AnalystFinding = z.infer<typeof AnalystFinding>

const Anchor = z.strictObject({ id: text, anchor: text, hash: Digest })
export const Conflict = z.strictObject({
  kind: z.enum(['implementation', 'clarification', 'competing', 'missing', 'review']),
  source: text,
  question: text.nullable(),
})
export const Decision = z.strictObject({
  owner: text,
  scope: Digest,
  source: text,
  answer: text,
  observable: z.enum(['ui', 'request']),
})
export const Claim = z
  .strictObject({
    ...context,
    ...outcome,
    id: Digest,
    scope: Digest,
    projects: list.min(1),
    sources: z.array(Anchor).min(1),
    conflicts: z.array(Conflict),
    status: z.enum(['approved', 'blocked', 'proposed']),
    decision: Decision.optional(),
  })
  .refine((c) => {
    if (c.coverage === 'exploration') return c.status === 'proposed' && !c.decision
    if (c.status === 'approved') return c.decision?.scope === c.scope
    return c.status === 'blocked' && !c.decision && c.conflicts.some((conflict) => conflict.question)
  }, 'Invalid claim status or decision scope')
export const CoveragePlan = z.array(
  z.strictObject({
    claim: Digest,
    role: text,
    projects: list.min(1),
    negative: z.boolean(),
    assertion: text,
    excluded: list,
    observable: z.enum(['ui', 'request']),
  }),
)
export const BehaviorContract = z
  .strictObject({
    schema: z.literal(1),
    ticket: text,
    revision: Digest,
    claims: z.array(Claim).min(1),
    questions: list,
    coverage: CoveragePlan,
    digest: Digest,
  })
  .refine(({ claims, coverage }) => {
    const scenarios = new Map(coverage.map((s) => [s.claim, s]))
    if (
      new Set(claims.map((c) => c.id)).size !== claims.length ||
      scenarios.size !== coverage.length ||
      coverage.length !== claims.filter((c) => c.decision).length
    )
      return false
    return claims.every((c) => {
      const scenario = scenarios.get(c.id)
      if (!c.decision) return !scenario
      return (
        scenario?.role === c.actor &&
        scenario.assertion === c.decision.answer &&
        scenario.observable === c.decision.observable &&
        scenario.negative === c.negative &&
        JSON.stringify(scenario.projects) === JSON.stringify(c.projects) &&
        JSON.stringify(scenario.excluded) === JSON.stringify(c.excluded)
      )
    })
  }, 'Invalid coverage plan')
export type Claim = z.infer<typeof Claim>
export type Decision = z.infer<typeof Decision>
export type Conflict = z.infer<typeof Conflict>
export type CoveragePlan = z.infer<typeof CoveragePlan>
export type BehaviorContract = z.infer<typeof BehaviorContract>
