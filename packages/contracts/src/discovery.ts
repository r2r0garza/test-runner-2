import { z } from 'zod'
import { Digest } from './job.js'

const label = z.string().trim().min(1).max(160)
const element = z.string().regex(/^e\d+$/)
const handle = z.string().regex(/^[a-zA-Z][\w-]{0,63}$/)
export const LocatorCandidate = z.strictObject({
  frame: z.array(label).default([]),
  scope: z
    .strictObject({ role: z.enum(['region', 'form', 'dialog', 'group', 'navigation']), name: label })
    .optional(),
  role: z.enum([
    'button',
    'link',
    'textbox',
    'searchbox',
    'checkbox',
    'radio',
    'combobox',
    'heading',
    'status',
    'tab',
  ]),
  name: label,
})
export const ScoutAction = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('navigate'), route: label }),
  z.strictObject({ op: z.literal('inspect') }),
  z.strictObject({ op: z.literal('fill-from-handle'), element, handle }),
  z.strictObject({ op: z.literal('click'), element }),
  z.strictObject({ op: z.literal('stop') }),
])
export const DiscoveryScope = z.strictObject({
  suite: label,
  app: label,
  target: Digest,
  build: label.nullable(),
  role: label,
  project: label,
  locale: label,
  viewport: z.strictObject({ width: z.int().positive(), height: z.int().positive() }),
  precondition: Digest,
  goal: Digest,
})
export const Observation = DiscoveryScope.extend({
  route: label,
  frame: z.array(label),
  locator: LocatorCandidate.nullable(),
  before: Digest,
  after: Digest,
  evidence: Digest,
  request: z.strictObject({ method: label, status: z.int() }).optional(),
})
export const AppMapEntry = z.strictObject({
  scope: DiscoveryScope,
  actions: z.array(ScoutAction),
  observations: z.array(Observation),
  gap: label.nullable(),
})
export type LocatorCandidate = z.infer<typeof LocatorCandidate>
export type ScoutAction = z.infer<typeof ScoutAction>
export type DiscoveryScope = z.infer<typeof DiscoveryScope>
export type Observation = z.infer<typeof Observation>
export type AppMapEntry = z.infer<typeof AppMapEntry>
