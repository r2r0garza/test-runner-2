import { z } from 'zod'
import { ArtifactRef, Digest } from './job.js'
import { RunReport, TargetRef } from './run.js'
import { ClaimBinding } from './spec.js'

const text = z.string().trim().min(1)
const labels = z.record(text, text)
export const Deployment = TargetRef.extend({
  app: text,
  environment: text,
  build: text,
  services: labels,
  tenant: text,
  role: text,
  flags: labels,
  fixture: text,
})
export const ProofPlan = z.strictObject({
  candidate: Digest,
  source: Digest,
  deployment: Deployment,
  control: text,
  contrast: z
    .discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('historical'), deployment: Deployment }),
      z.strictObject({
        kind: z.literal('simulation'),
        deployment: Deployment,
        isolated: z.literal(true),
        fault: text,
      }),
    ])
    .optional(),
  anchor: ClaimBinding,
  checks: z
    .array(
      ClaimBinding.extend({
        ac: text,
        source: text,
        expected: text,
        channel: z.enum(['browser', 'api', 'mixed']),
        prerequisites: z.array(text),
      }),
    )
    .min(1),
})
export const Comparison = z.enum([
  'verified',
  'simulated',
  'unproven',
  'both-green',
  'triage',
  'regression',
  'unstable',
  'inconclusive',
])
const offset = z.int().nonnegative()
export const Recording = z
  .strictObject({
    video: ArtifactRef,
    session: text,
    page: text,
    startMs: offset,
    endMs: offset,
    caption: z.string().regex(/^[\w -]{1,64}$/),
  })
  .refine((r) => r.endMs > r.startMs)
export const ObservationProof = z
  .strictObject({
    id: text,
    retry: offset,
    assertion: text,
    actual: text,
    status: z.enum(['passed', 'failed', 'setup', 'unreached']),
    strength: z.enum(['direct', 'indirect']),
    coverage: z.enum(['complete', 'partial', 'unobservable']),
    gap: text.optional(),
    request: z
      .strictObject({
        method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']),
        route: text,
        status: z.int().min(100).max(599),
        response: text,
      })
      .optional(),
    video: z.union([z.literal('inapplicable'), z.array(Recording)]),
  })
  .refine((o) => o.coverage === 'complete' || !!o.gap)
export const Finding = z.strictObject({
  kind: z.enum(['optional', 'incidental', 'exploration']),
  result: z.enum(['failed', 'passed', 'unverified']),
  ticket: text,
  run: text,
  observed: text,
  evidence: ArtifactRef.optional(),
})
export const ProofRun = z.strictObject({
  run: text,
  project: text,
  contrast: z.boolean(),
  deployment: Deployment,
  data: text,
  control: z.boolean(),
  cleanup: text.nullable(),
  report: RunReport.optional(),
  observations: z.array(ObservationProof),
  gaps: z.array(text),
})
export const EvidencePacket = z.strictObject({
  ticket: text,
  plan: ProofPlan,
  bundle: Digest,
  blocked: z.array(Digest),
  runs: z.array(ProofRun),
  findings: z.array(Finding),
  comparison: Comparison,
  verdict: z.enum(['passed', 'failed', 'incomplete']),
  incomplete: z.boolean(),
})
export const ReviewDecision = z.strictObject({
  candidate: Digest,
  source: Digest,
  packet: Digest,
  reviewer: text,
  decision: z.enum(['accept', 'known-defect', 'reject']),
  defect: z.strictObject({ owner: text, issue: text, reviewBy: z.iso.date(), signature: text }).optional(),
})
export type Deployment = z.infer<typeof Deployment>
export type ProofPlan = z.infer<typeof ProofPlan>
export type Comparison = z.infer<typeof Comparison>
export type Recording = z.infer<typeof Recording>
export type ObservationProof = z.infer<typeof ObservationProof>
export type Finding = z.infer<typeof Finding>
export type ProofRun = z.infer<typeof ProofRun>
export type EvidencePacket = z.infer<typeof EvidencePacket>
export type ReviewDecision = z.infer<typeof ReviewDecision>
