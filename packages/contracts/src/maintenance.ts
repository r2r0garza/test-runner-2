import { z } from 'zod'
import { ArtifactRef, Digest } from './job.js'
import { ClaimBinding } from './spec.js'
import { HelperProposal } from './helper.js'
import { Deployment } from './proof.js'

const text = z.string().trim().min(1)
const scope = z.strictObject({ app: text, environment: text, role: text })
const category = z.enum(['data', 'environment', 'prerequisite', 'locator', 'assertion', 'timeout', 'unknown'])
const failure = z.strictObject({ checkpoint: text, category })
export const FailureSignature = failure.extend({ claim: Digest, project: text })
export const KnownDefect = z.strictObject({
  ticket: text,
  owner: text,
  issue: text,
  reviewBy: z.iso.date(),
  scope,
  signature: FailureSignature,
})
// The host supplies first-attempt summaries in execution order. Raw reports stay in private storage.
export const MaintenanceAttempt = z.strictObject({
  ticket: text,
  binding: ClaimBinding,
  project: text,
  deployment: Deployment,
  bundle: Digest,
  seed: text,
  run: text,
  evidence: ArtifactRef,
  expected: text,
  observed: text,
  failure: failure.nullable(),
  changes: z.array(text),
})
export const FailureGroup = z.strictObject({
  cause: category,
  experiment: text,
  incidents: z
    .array(
      z.strictObject({
        ticket: text,
        signature: FailureSignature,
        first: MaintenanceAttempt,
        lastGood: MaintenanceAttempt.optional(),
        reruns: z.array(MaintenanceAttempt),
        unstable: z.boolean(),
        assessment: z.enum([
          'unstable',
          'test-drift',
          'possible-regression',
          'possible-defect',
          'data',
          'environment',
          'prerequisite',
          'timeout',
          'unknown',
        ]),
        replay: z.array(text).nullable(),
      }),
    )
    .min(1),
})
export const RepairProposal = z
  .strictObject({
    incident: ArtifactRef,
    contract: Digest,
    path: HelperProposal.shape.path,
    base: Digest,
    role: text,
    from: text.max(160),
    to: text.max(160),
  })
  .refine((p) => p.from !== p.to)
export type MaintenanceAttempt = z.infer<typeof MaintenanceAttempt>
export type FailureGroup = z.infer<typeof FailureGroup>
export type KnownDefect = z.infer<typeof KnownDefect>
export type RepairProposal = z.infer<typeof RepairProposal>
