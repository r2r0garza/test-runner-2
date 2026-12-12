import { z } from 'zod'
import { Digest } from './job.js'

export const SessionRole = z.enum(['analyst', 'scout', 'author', 'helper-author', 'critic', 'diagnostician'])
export type SessionRole = z.infer<typeof SessionRole>
const protocol = z.literal(1)
const provider = z.enum(['manual', 'fake', 'codex', 'claude', 'copilot'])
export const Capabilities = z.strictObject({
  protocol,
  provider,
  version: z.string().min(1),
  tools: z.literal('none'),
  roles: z.array(SessionRole).min(1),
  budgetUSD: z.boolean(),
})
export type Capabilities = z.infer<typeof Capabilities>

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:@/-]{0,255}$/)
const path = z.string().min(1).max(1024)
const binding = {
  protocol,
  role: SessionRole,
  inputDigest: Digest,
  schema: z.literal('Proposal/v1'),
}
export const RedactedJob = z.strictObject({
  ...binding,
  inputs: z.array(z.strictObject({ id, text: z.string() })).min(1),
  allowedWrites: z.array(path),
  requiredClaims: z.array(id),
  deadline: z.int().positive(),
  bytesOut: z.int().positive().max(1_000_000),
  maxUSD: z.number().positive().optional(),
  correction: z.boolean(),
})
export type RedactedJob = z.infer<typeof RedactedJob>

// Contents are proposed replacements, never a diff whose headers can redirect a write.
export const Proposal = z.strictObject({
  ...binding,
  findings: z.array(z.strictObject({ text: z.string().trim().min(1), citations: z.array(id).min(1) })),
  changes: z.array(z.strictObject({ path, contents: z.string(), claims: z.array(id) })),
  questions: z.array(z.string().trim().min(1)),
})
export type Proposal = z.infer<typeof Proposal>
export const Usage = z.strictObject({
  provider,
  bytes: z.int().nonnegative(),
  inputTokens: z.int().nonnegative().optional(),
  outputTokens: z.int().nonnegative().optional(),
  costUSD: z.number().nonnegative().optional(),
})
export type Usage = z.infer<typeof Usage>
export const SessionFailure = z.strictObject({
  protocol,
  code: z.enum([
    'missing_provider',
    'login_required',
    'quota',
    'malformed_output',
    'timeout',
    'cancelled',
    'unsupported_capability',
    'budget_exhausted',
    'invalid_job',
    'invalid_proposal',
    'output_limit',
    'provider_failed',
    'awaiting_manual',
  ]),
})
export type SessionFailure = z.infer<typeof SessionFailure>
export interface Session {
  probe(signal?: AbortSignal): Promise<Capabilities>
  propose(job: RedactedJob, signal: AbortSignal): Promise<Proposal>
}
