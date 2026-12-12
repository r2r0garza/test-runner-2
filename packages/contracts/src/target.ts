import { z } from 'zod'

const name = z.string().trim().min(1)
const names = z.array(name).refine(a => new Set(a).size === a.length)
export const Role = name
const url = z.url({ protocol: /^https?$/ }).refine(value => {
  const u = URL.parse(value)
  return u && !u.username && !u.password && !u.search && !u.hash
})
export const TargetConfig = z.strictObject({
  baseURL: url,
  allowedOrigins: z.array(url.refine(s => URL.parse(s)?.pathname === '/')).min(1).optional(),
  mode: z.enum(['public', 'authenticated', 'isolated-writes']).default('public'),
  tenant: name.optional(),
  fixtureModule: name.optional(),
  disposable: z.boolean().default(false),
  maxWorkers: z.int().positive().default(1),
  control: name.optional(),
  buildHeader: z.string().regex(/^[\w-]+$/).default('x-build-id'),
  capabilities: names.default([]),
}).refine(c => c.mode === 'public' || (c.tenant && c.fixtureModule))
  .refine(c => c.mode !== 'isolated-writes' || c.disposable)
export const TargetProfile = z.strictObject({
  version: z.literal(1),
  app: name,
  targets: z.record(name, TargetConfig).refine(t => Object.keys(t).length > 0),
  roles: names.default([]),
  projects: names.default([]),
  aliases: z.record(name, name).default({}),
  publish: z.literal('local-only'),
})
export const Identity = z.strictObject({ account: name, secretRef: name.optional() })
export const LocalIdentities = z.strictObject({
  version: z.literal(1),
  targets: z.record(name, z.record(Role, Identity)),
})
export const Constraints = z.strictObject({
  projects: names.default([]),
  role: Role.optional(),
  capabilities: names.default([]),
  records: names.default([]),
})
export const TargetLease = z.strictObject({
  version: z.literal(1), id: z.uuid(), verification: z.uuid(), target: name,
  tenant: name.nullable(), role: Role.nullable(), run: name,
  worker: z.int().nonnegative(), attempt: z.int().positive(), expires: z.int(),
})
export const FixtureHandles = z.strictObject({ lease: z.uuid(), records: z.array(z.uuid()) })
export const CleanupReceipt = z.strictObject({
  version: z.literal(1), lease: z.uuid(), clean: z.boolean(), pending: z.array(z.uuid()),
})
export type TargetProfile = z.infer<typeof TargetProfile>
export type TargetConfig = z.infer<typeof TargetConfig>
export type Identity = z.infer<typeof Identity>
export type TargetLease = z.infer<typeof TargetLease>
export type DataPlan = z.input<typeof Constraints>
export type FixtureHandles = z.infer<typeof FixtureHandles>
export type CleanupReceipt = z.infer<typeof CleanupReceipt>
export interface BuildAndPolicy {
  verification: string
  url: string
  build: string | null
  allowedOrigins: string[]
  projects: string[]
}
export interface Target {
  verify(): Promise<BuildAndPolicy>
  provision(plan: DataPlan, lease: TargetLease): Promise<FixtureHandles>
  release(lease: TargetLease): Promise<CleanupReceipt>
}
