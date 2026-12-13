import { z } from 'zod'

export const WorkspaceId = z.string().regex(/^[a-zA-Z0-9][\w-]{0,63}$/)
const subtree = z
  .string()
  .regex(/^[\w.-]+(?:\/[\w.-]+)*$/)
  .refine((p) => p.split('/').every((s) => !s.startsWith('.') && !s.endsWith('.')))
export const Repositories = z
  .record(
    WorkspaceId,
    z.strictObject({
      github: z.string().regex(/^[\w-]+\/[\w-][\w.-]*$/),
      role: WorkspaceId,
      paths: z.array(subtree).min(1).optional(),
    }),
  )
  .refine((r) => new Set(Object.keys(r).map((k) => k.toLowerCase())).size === Object.keys(r).length)
export type Repositories = z.infer<typeof Repositories>

const commit = z.string().regex(/^[a-f0-9]{40}$/)
export const RepositoryBindings = z.strictObject({
  version: z.literal(1),
  repositories: z.record(
    WorkspaceId,
    z.strictObject({
      path: z.string().min(1),
      share: z.boolean().default(false),
      base: commit.optional(),
      head: commit.optional(),
      deployed: commit.optional(),
    }),
  ),
})
export type RepositoryBinding = z.infer<typeof RepositoryBindings>['repositories'][string]
export interface Revision {
  repository: string
  checkout: string
  selected: string | null
  base?: string
  head?: string
  deployed?: string
  dirty: boolean
  changed: string[]
}
export interface RepositoryGap {
  repository: string
  reason: 'denied' | 'missing-base' | 'missing-head' | 'missing-deployed' | 'dirty' | 'truncated' | 'unsafe'
}
export interface EvidenceAnchor {
  repository: string
  commit: string
  path: string
  start: number
  end: number
  digest: string
}
export interface ImpactFinding {
  claim: string
  classification: 'observation' | 'exploration'
  rationale: string
  evidence: EvidenceAnchor[]
}
