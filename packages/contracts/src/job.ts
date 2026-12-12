import { z } from 'zod'

export const Stage = z.enum([
  'register',
  'capture',
  'interpret',
  'discover',
  'author',
  'check',
  'prove',
  'review',
  'promote',
])
export const Digest = z.string().regex(/^[a-f0-9]{64}$/)
export const ArtifactRef = z.strictObject({
  version: z.literal(1),
  digest: Digest,
  bytes: z.int().nonnegative(),
})
export const Inputs = z.strictObject({
  source: Digest,
  contract: Digest,
  helper: Digest,
  config: Digest,
  target: Digest,
  claims: z.record(z.string().min(1), Digest).default({}),
})
export const Status = z.strictObject({
  authoring: z.enum(['pending', 'draft', 'accepted', 'rejected']),
  verdict: z.enum(['unverified', 'passed', 'failed', 'incomplete']),
  publication: z.enum(['unpublished', 'published', 'failed']),
})
export const Lease = z.strictObject({
  version: z.literal(1),
  job: z.uuid(),
  stage: Stage,
  actor: z.string().min(1),
  input: Digest,
  attempt: z.int().positive(),
  expires: z.int(),
})
export const Event = Lease.omit({ expires: true }).extend({
  attempt: z.int().nonnegative(),
  timestamp: z.int(),
  output: Digest.nullable(),
  kind: z.enum([
    'registered',
    'acquired',
    'expired',
    'committed',
    'reused',
    'invalidated',
    'cancelled',
    'stopped',
    'operation_started',
    'operation_resolved',
    'decision',
    'resumed',
  ]),
  detail: z.string().nullable(),
})
export const Checkpoint = z.strictObject({
  version: z.literal(1),
  kind: z.literal('checkpoint'),
  data: z.json(),
  status: Status.partial().optional(),
})
export const Stop = z.strictObject({
  version: z.literal(1),
  kind: z.literal('stop'),
  reason: z.enum([
    'needs_decision',
    'needs_access',
    'needs_environment',
    'budget_exhausted',
    'failed',
    'unsupported_capability',
    'cancelled',
    'incomplete',
    'needs_reconciliation',
    'busy',
    'stale',
  ]),
})
export const Result = z.discriminatedUnion('kind', [Checkpoint, Stop])
export type Stage = z.infer<typeof Stage>
export type ArtifactRef = z.infer<typeof ArtifactRef>
export type Inputs = z.infer<typeof Inputs>
export type Status = z.infer<typeof Status>
export type Lease = z.infer<typeof Lease>
export type Event = z.infer<typeof Event>
export type Checkpoint = z.infer<typeof Checkpoint>
export type Stop = z.infer<typeof Stop>
export type Result = z.infer<typeof Result>
