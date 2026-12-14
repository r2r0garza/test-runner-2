import { z } from 'zod'
import { Digest } from './job.js'
import { HelperDescriptor } from './helper.js'
import { ImmutableBundle, Inventory, Matrix, TargetRef } from './run.js'

const text = z.string().trim().min(1)
export const SpecPath = z.string().regex(/^tests\/(?:[\w-]+\/)*[\w-]+\.spec\.ts$/)
const test = { path: SpecPath, title: text }
export const Regression = z.strictObject({
  claim: Digest,
  impact: z.array(text).min(1),
  inferred: z.strictObject({ expectation: text, evidence: Digest }).optional(),
})
export type Regression = z.infer<typeof Regression>
export const ClaimBinding = z.strictObject({
  ...test,
  claim: Digest,
  assertion: text,
  impact: z.array(text).min(1).optional(),
})
export const FileChange = z.strictObject({
  path: SpecPath,
  base: Digest.nullable(),
  contents: z.string().min(1).max(64000),
})
export const SpecProposal = z.strictObject({
  input: Digest,
  selections: z
    .array(
      z.strictObject({
        ...test,
        mode: z.enum(['reuse', 'extend', 'create', 'temporary']),
        rationale: text,
      }),
    )
    .min(1),
  bindings: z.array(ClaimBinding).min(1),
  changes: z.array(FileChange),
})
export const CollectedTest = Inventory.extend({ title: text })
export const CandidateBundle = z.strictObject({
  schema: z.literal(1),
  ticket: text,
  contract: Digest,
  blocked: z.array(Digest),
  regressions: z.array(Regression),
  observations: z.array(Digest),
  helpers: z.array(
    z.strictObject({
      decision: z.enum(['reuse', 'staged']),
      descriptor: HelperDescriptor,
      callers: z.array(SpecPath).min(1),
      base: Digest.nullable(),
    }),
  ),
  proposal: SpecProposal,
  target: TargetRef,
  matrix: Matrix,
  expected: z.array(CollectedTest).min(1),
  source: Digest.optional(),
  sites: z.array(z.strictObject({
    start: z.int(), end: z.int(), role: text, ac: text, expected: text, api: z.boolean(),
  })).optional(),
  review: text,
  bundle: ImmutableBundle.extend({ trust: z.literal('generated') }),
  digest: Digest,
})
export type ClaimBinding = z.infer<typeof ClaimBinding>
export type FileChange = z.infer<typeof FileChange>
export type SpecProposal = z.infer<typeof SpecProposal>
export type CandidateBundle = z.infer<typeof CandidateBundle>
export type CollectedTest = z.infer<typeof CollectedTest>
