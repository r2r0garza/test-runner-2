import { z } from 'zod'
import { Digest } from './job.js'

const label = z.string().trim().min(1).max(256)
const identifier = z.string().regex(/^[a-zA-Z_$][\w$]*$/)
const action = z.strictObject({
  suite: label,
  app: label,
  role: label,
  build: label,
  action: label,
  args: z.array(z.strictObject({ name: identifier, type: label })),
  preconditions: z.array(label),
  effects: z.array(label),
  cleanup: label,
})
export const CapabilityRequest = action.extend({
  callers: z.array(label).min(1),
  complexSetup: z.boolean().default(false),
})
export const HelperDescriptor = action.extend({
  path: label,
  name: identifier,
  signature: label,
  observed: label,
  digest: Digest,
})
export const HelperProposal = z
  .strictObject({
    path: z.string().regex(/^tests\/support\/[\w-]+\.ts$/),
    base: Digest.nullable(),
    contents: z.string().min(1).max(64000),
    example: label,
    positive: label,
    failure: label,
  })
  .refine((p) => p.positive !== p.failure)
export type CapabilityRequest = z.infer<typeof CapabilityRequest>
export type HelperDescriptor = z.infer<typeof HelperDescriptor>
export type HelperProposal = z.infer<typeof HelperProposal>
