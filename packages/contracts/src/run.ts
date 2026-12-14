import { z } from 'zod'
import { Digest } from './job.js'

const name = z.string().min(1)
export const ImmutableBundle = z.strictObject({
  root: name,
  digest: Digest,
  trust: z.enum(['trusted-local', 'unfamiliar', 'generated']),
})
export const TargetRef = z.strictObject({
  url: z.url({ protocol: /^https?$/ }).optional(),
  build: name.nullable(),
})
export const Matrix = z.strictObject({
  paths: z.array(name).min(1),
  projects: z.array(name),
  timeoutMs: z.int().positive().max(2147483647),
})
export const Inventory = z.strictObject({
  path: name,
  project: z.string(),
  id: name,
  browser: name,
})
const location = z.strictObject({ file: name, line: z.int(), column: z.int() })
export const Attempt = Inventory.extend({
  title: name.optional(),
  pages: z.array(z.int()).optional(),
  steps: z.array(z.strictObject({
    location, failed: z.boolean(), startMs: z.int(), endMs: z.int(),
  })).optional(),
  status: z.enum(['passed', 'failed', 'timedOut', 'skipped', 'interrupted']),
  expectedStatus: z.enum(['passed', 'failed', 'skipped']),
  retry: z.int().nonnegative(),
  started: z.iso.datetime(),
  durationMs: z.int().nonnegative(),
  errors: z.array(name),
  location: location.optional(),
  assertion: name.optional(),
  attachments: z.array(z.strictObject({ name, contentType: name, digest: Digest, bytes: z.int().nonnegative() })),
})
export const RunReport = z.strictObject({
  version: z.literal(1),
  digest: Digest,
  target: TargetRef,
  matrix: Matrix,
  playwright: name.optional(),
  expected: z.array(Inventory),
  attempts: z.array(Attempt),
  errors: z.array(name),
  verdict: z.enum(['passed', 'failed', 'incomplete']),
})
export type ImmutableBundle = z.infer<typeof ImmutableBundle>
export type TargetRef = z.infer<typeof TargetRef>
export type Matrix = z.infer<typeof Matrix>
export type Inventory = z.infer<typeof Inventory>
export type Attempt = z.infer<typeof Attempt>
export type RunReport = z.infer<typeof RunReport>
export interface Runner {
  run(bundle: ImmutableBundle, target: TargetRef, matrix: Matrix): Promise<RunReport>
}
