import { z } from 'zod'
import { TargetProfile } from './target.js'
import { Repositories, WorkspaceId as id } from './repository.js'
import { Profile } from './tracker.js'

export const Team = z.strictObject({
  version: z.literal(1),
  team: id,
  apps: z
    .array(id)
    .min(1)
    .refine((a) => new Set(a.map((s) => s.toLowerCase())).size === a.length),
})
const key = z.string().trim().min(1)
const hints = z.record(z.string().min(1), id.nullable()).default({})
export const App = TargetProfile.extend({
  app: id,
  suite: z.string().min(1),
  repositories: Repositories.default({}),
  routing: z
    .strictObject({
      ado: z.strictObject({ profile: id, areas: z.array(key).default([]), tags: hints }).optional(),
      github: z.strictObject({ profile: id, defaults: z.array(id).default([]), labels: hints }).optional(),
    })
    .optional(),
}).refine(({ repositories, routing }) =>
  [
    ...Object.values(routing?.ado?.tags ?? {}),
    ...Object.values(routing?.github?.labels ?? {}),
    ...(routing?.github?.defaults ?? []),
  ].every((hint) => hint === null || Object.hasOwn(repositories, hint)),
)
export type App = z.infer<typeof App>
export const Connections = z.strictObject({
  version: z.literal(1),
  profiles: z.record(id, z.array(Profile).min(1)),
})
