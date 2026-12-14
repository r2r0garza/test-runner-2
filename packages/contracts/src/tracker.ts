import { z } from 'zod'
import { Digest } from './job.js'

export const TicketRef = z.strictObject({ version: z.literal(1), canonical: z.string().trim().min(1) })
const id = z.string().regex(/^[\w=:+-]+$/)
const host = z.hostname().toLowerCase()
const repo = z
  .string()
  .regex(/^[\w-]+\/[\w.-]+$/)
  .refine((s) => !/\/\.{1,2}$/.test(s))
const project = z.string().regex(/^[\w-][\w .-]*$/)
const connection = {
  principal: id,
  auth: z
    .union([
      z.literal('cli'),
      z.strictObject({ kind: z.enum(['token', 'workload']), env: z.string().regex(/^[A-Z_][A-Z0-9_]*$/) }),
    ])
    .default('cli'),
}
export const Profile = z.discriminatedUnion('provider', [
  z.strictObject({
    ...connection,
    provider: z.literal('github'),
    host: host.default('github.com'),
    repository: repo,
    allowedRepositories: z.array(repo).default([]),
  }),
  z.strictObject({
    ...connection,
    provider: z.literal('ado'),
    host: z.literal('dev.azure.com').default('dev.azure.com'),
    organization: z.string().regex(/^[\w-]+$/),
    project,
    tenant: id,
    fields: z.record(z.string().regex(/^\w+$/), z.string().regex(/^[\w.]+$/)).default({}),
  }),
])
export const SourceRef = TicketRef.extend({
  provider: z.enum(['github', 'ado']),
  host,
  scope: id,
  sourceId: id,
  number: z.int().positive(),
  alias: z.string(),
  url: z.url(),
})
export const Gap = z.strictObject({
  resource: z.string().min(1),
  reason: z.enum(['denied', 'hidden', 'throttled', 'truncated', 'missing', 'unavailable']),
  cursor: z.string().optional(),
})
export const Evidence = z.strictObject({
  id: z.string().min(1),
  kind: z.enum([
    'report',
    'field',
    'comment',
    'event',
    'implementation',
    'review',
    'candidate',
    'relation',
    'revision',
  ]),
  url: z.url(),
  anchor: z.string().min(1),
  author: id.optional(),
  created: z.iso.datetime().optional(),
  updated: z.iso.datetime().optional(),
  text: z.string(),
  thread: z.string().min(1).optional(),
  parent: z.string().min(1).optional(),
  base: id.optional(),
  head: id.optional(),
  merge: id.optional(),
  paths: z.array(z.string()).optional(),
  hash: Digest,
})
export const Snapshot = z.strictObject({
  schema: z.literal(1),
  ref: SourceRef,
  aliases: z.array(z.string()),
  captured: z.iso.datetime(),
  title: z.string(),
  kind: z.string(),
  state: z.string(),
  tags: z.array(z.string()),
  fields: z.record(z.string(), z.string()),
  extensions: z.record(z.string(), z.string()),
  revision: Digest,
  evidence: z.array(Evidence),
  gaps: z.array(Gap),
})
export const Tracker = z.object({ probe: z.function(), resolve: z.function(), capture: z.function() })
export type Profile = z.infer<typeof Profile>
export type TicketRef = z.infer<typeof TicketRef>
export type SourceRef = z.infer<typeof SourceRef>
export type Gap = z.infer<typeof Gap>
export type Evidence = z.infer<typeof Evidence>
export type Snapshot = z.infer<typeof Snapshot>
export interface Tracker {
  probe(profile?: Profile): Promise<void>
  resolve(
    input: string,
    known?: (scope: string, url: string) => SourceRef | undefined,
  ): Promise<readonly SourceRef[]>
  capture(ref: SourceRef, previous?: Snapshot): Promise<Snapshot>
}
