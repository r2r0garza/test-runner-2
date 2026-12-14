import { z } from 'zod'
import { TargetProfile } from './target.js'
export * from './job.js'
export * from './target.js'

const LegacyConfig = z.strictObject({
  version: z.literal(1),
  hosts: z.record(z.string(), z.url()).optional(),
  owners: z.array(z.string().min(1)).optional(),
})
export const ProjectConfig = z.union([LegacyConfig, TargetProfile])
export * from './tracker.js'
export const Diagnostic = z.strictObject({
  version: z.literal(1),
  code: z.enum(['invalid_config', 'unsupported_capability', 'incomplete', 'failed']),
  message: z.string(),
  retryable: z.boolean(),
  remediation: z.string().optional(),
})
export type ProjectConfig = z.infer<typeof ProjectConfig>
export type Diagnostic = z.infer<typeof Diagnostic>
export * from './run.js'
export * from './session.js'
export * from './behavior.js'
export * from './workspace.js'
export * from './repository.js'
export * from './discovery.js'
export * from './helper.js'
export * from './spec.js'
export * from './proof.js'
export * from './maintenance.js'
