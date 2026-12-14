import { z } from 'zod'
import { Digest, Inventory, WorkspaceId } from '@tickettest/contracts'
import { digest } from '@tickettest/core'

const unique = z.array(z.string().min(1)).refine(a => new Set(a).size === a.length)
const positive = z.int().positive()
const Plan = z.strictObject({
  team: WorkspaceId, app: WorkspaceId, build: z.string().trim().min(1), suite: Digest,
  seed: z.int(), mode: z.enum(['pr', 'full', 'release']),
  projects: z.array(z.string()).min(1), inventory: Inventory.array().min(1),
  impacted: unique, controls: unique, known: unique, uncertain: z.boolean(),
  durations: z.record(z.string(), z.int().nonnegative()),
  shards: positive, workers: positive, capacity: positive, policy: positive,
  role: WorkspaceId, slots: unique.refine(a => a.length > 0 && a.every(s => WorkspaceId.safeParse(s).success)),
})
export type Plan = z.infer<typeof Plan>
export interface Shard {
  team: string
  app: string
  index: number
  project: string
  expected: Inventory[]
}
export const hash = (value: unknown) => digest(JSON.stringify(value))
export const byId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0

export function manifest(input: Plan) {
  const p = Plan.parse(input)
  p.inventory.sort(byId)
  const known = new Set(p.known)
  const requested = new Set([...p.impacted, ...p.controls])
  const ids = new Set(p.inventory.map(t => t.id))
  if (ids.size !== p.inventory.length || new Set(p.projects).size !== p.projects.length ||
      p.inventory.some(t => !p.projects.includes(t.project)) ||
      [...p.impacted, ...p.controls, ...p.known].some(id => !ids.has(id)) ||
      p.controls.some(id => known.has(id))) throw new Error('Invalid CI inventory')
  const file = (t: Inventory) => JSON.stringify([t.project, t.path])
  const files = new Set(p.inventory.filter(t => !known.has(t.id) && (p.uncertain || requested.has(t.id))).map(file))
  const impacted = p.inventory.filter(t => files.has(file(t)))
  const selected = p.mode === 'pr' ? impacted : p.inventory
  const durations = new Map(Object.entries(p.durations))
  const shards: Shard[] = []
  for (const project of p.projects) {
    const tests = selected.filter(t => t.project === project)
    if (!tests.some(t => !known.has(t.id))) throw new Error('Empty required project')
    // Playwright selects whole files. Keep their hooks and serial groups together.
    const groups = [...Map.groupBy(tests, t => t.path).values()].map(items => ({
      items, weight: items.reduce((n, t) => n + Math.max(1, durations.get(t.id) ?? 1), 0),
    })).sort((a, b) => b.weight - a.weight || byId(a.items[0]!, b.items[0]!))
    const bins = Array.from({ length: Math.min(groups.length, p.shards) },
      () => ({ weight: 0, expected: [] as Inventory[] }))
    for (const group of groups) {
      const bin = bins.reduce((a, b) => a.weight <= b.weight ? a : b)
      bin.weight += group.weight
      bin.expected.push(...group.items)
    }
    for (const { expected } of bins)
      shards.push({ team: p.team, app: p.app, index: shards.length, project, expected: expected.sort(byId) })
  }
  const limit = Math.min(p.workers, p.capacity, p.policy, p.slots.length, shards.length)
  const body = { plan: p, shards, limit, impacted: impacted.map(t => t.id) }
  return { ...body, id: hash(body) }
}
export type Manifest = ReturnType<typeof manifest>
export function verify(m: Manifest) {
  if (hash(manifest(m.plan)) !== hash(m)) throw new Error('Changed manifest')
}
