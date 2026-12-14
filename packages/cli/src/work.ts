import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { ownership, resolveEvidence, verifyContract } from '@tickettest/intelligence'
import { Broker, ManualSession, SessionError, claude, codex, copilot } from '@tickettest/sessions'
import { verifyBuild } from '@tickettest/targets'
import { parseArgs } from 'node:util'
import type { Snapshot } from '@tickettest/contracts'
import { digest, Journal } from '@tickettest/core'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import { IntakeError, exportFile, fileTracker, intake, latest, tracker } from '@tickettest/trackers'
import { accepts, catalog, connections, type AppContext } from './workspace.js'

type Destination = { app: string; rules: string[]; hints: string[] }
const normalize = (key: string) => key.trim().toLowerCase()
function lookup(apps: AppContext[], profiles: ReturnType<typeof connections>) {
  const table = new Map<string, { app: string; hint: string | null; connection: string }>()
  for (const { routing, repositories, profile } of apps) {
    for (const provider of ['ado', 'github'] as const) {
      const rule = routing?.[provider]
      if (!rule || !Object.hasOwn(profiles, rule.profile)) continue
      const connection = rule.profile
      for (const p of profiles[connection]!) {
        if (p.provider !== provider) throw new Error('Mismatched connection')
        const alias = p.provider === 'ado' ? p.organization + '/' + p.project : p.repository
        const scope = [p.provider, p.host, alias.toLowerCase()]
        function add(key: string, hint: string | null) {
          const id = JSON.stringify([scope, key])
          if (!key.trim() || table.has(id)) throw new Error('Conflicting routes')
          table.set(id, { app: profile.app, hint, connection })
        }
        for (const [name, hint] of Object.entries('tags' in rule ? rule.tags : rule.labels))
          add(normalize(name), hint)
        if ('areas' in rule) for (const area of rule.areas) add('area\0' + area, null)
        if ('defaults' in rule && p.provider === 'github')
          for (const id of rule.defaults)
            if (repositories[id]!.github.toLowerCase() === p.repository.toLowerCase()) add('default\0', id)
      }
    }
  }
  return (snapshot: Snapshot, connection: string) => {
    const { ref, tags, gaps, fields } = snapshot
    if (gaps.some((g) => /^(tags|labels|routing|field:System.Tags)$/.test(g.resource)))
      throw new IntakeError('Routing metadata unavailable — retry with --app ID')
    const selected = new Map<string, Destination>()
    function match(key: string) {
      const rule = table.get(JSON.stringify([[ref.provider, ref.host, ref.alias.toLowerCase()], key]))
      if (!rule || rule.connection !== connection) return
      const { app, hint } = rule
      const entry: Destination = selected.get(app) ?? { app, rules: [], hints: [] }
      entry.rules.push(key.replace('\0', ' ').trim())
      if (hint && !entry.hints.includes(hint)) entry.hints.push(hint)
      selected.set(app, entry)
    }
    for (const tag of new Set(tags.map(normalize))) match(tag)
    if (!selected.size) {
      if (ref.provider === 'github') match('default\0')
      else if (gaps.some((g) => ['text', 'field:System.AreaPath'].includes(g.resource)))
        throw new IntakeError('Area Path unavailable — retry with --app ID')
      else if (fields.area) match('area\0' + fields.area)
    }
    return [...selected.values()]
  }
}

async function investigate(
  journal: Journal,
  context: AppContext,
  snapshot: Snapshot,
  hints: string[],
  route?: string,
  target?: string,
) {
  const { root, profile } = context
  const providers = { codex, claude, copilot, manual: () => new ManualSession(root) }
  const session = route ? providers[route as keyof typeof providers]() : undefined
  const broker = session && new Broker(root, { analyst: session, critic: session })
  const file = workspacePath(root, 'testing/contracts/' + digest(snapshot.ref.canonical) + '.json')
  const previous = existsSync(file) ? verifyContract(JSON.parse(readFileSync(file, 'utf8'))) : undefined
  const criteria = snapshot.evidence
    .filter(
      (e) =>
        e.kind === 'report' ||
        (e.kind === 'field' && [snapshot.fields.acceptance, snapshot.fields.expected].includes(e.text)),
    )
    .map((e) => e.id)
  try {
    const result = await resolveEvidence(
      { ...context, hints },
      snapshot,
      {
        criteria,
        projects: profile.projects,
        verifiedOwners: previous?.claims.flatMap((c) => (c.decision ? [c.decision.owner] : [])) ?? [],
      },
      {
        broker,
        previous,
        review: !!session,
        probeDeployment: target
          ? async () => ({
              target,
              build: await verifyBuild(profile.targets[target]!).then(
                (r) => r.build,
                () => null,
              ),
            })
          : undefined,
        assertCurrent() {
          if (latest(journal, snapshot.ref.canonical).snapshot?.revision !== snapshot.revision)
            throw new Error('Stale ticket')
        },
      },
    )
    const { contract, ...resolution } = result
    return { ...resolution, contractDigest: contract.digest }
  } catch (error) {
    return {
      incomplete: true,
      reason: error instanceof SessionError ? error.code : 'invalid_analysis',
      summary: snapshot.evidence
        .filter((e) => criteria.includes(e.id))
        .flatMap((e) =>
          e.text
            .split(/[;\n]+/)
            .filter(Boolean)
            .map((original) => ({ original, source: e.id, status: 'unverified' })),
        ),
    }
  }
}

export async function work(args: string[], explicit?: AppContext) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      tracker: { type: 'string' },
      file: { type: 'string' },
      analyst: { type: 'string' },
      against: { type: 'string' },
      'multi-app': { type: 'boolean' },
      preview: { type: 'boolean' },
    },
  })
  if (positionals.length !== (values.file ? 0 : 1)) throw new Error('Expected one ticket')
  if (values.analyst !== undefined && !['manual', 'codex', 'claude', 'copilot'].includes(values.analyst))
    throw new IntakeError('Unknown analyst route')
  const apps = explicit ? [explicit] : catalog(process.cwd())
  const { team, workspace } = apps[0]!
  const offline = values.file ? fileTracker(readFileSync(values.file, 'utf8')) : undefined
  const profiles = explicit && offline ? {} : connections(workspace)
  const route = lookup(explicit ? [] : apps, profiles)
  let input = positionals[0] ?? ''
  if (offline) {
    const refs = await offline.resolve('')
    if (refs.length !== 1) throw new Error('Expected one ticket')
    input = refs[0]!.url
  }
  const candidates = Object.entries(profiles).flatMap(([id, list]) =>
    list
      .filter(
        (p) =>
          accepts(p, input) &&
          (!values.tracker || id === values.tracker) &&
          (!explicit || !explicit.routing?.[p.provider] || explicit.routing[p.provider]?.profile === id),
      )
      .map((profile) => ({ id, profile })),
  )
  if (!(explicit && offline) && candidates.length !== 1) {
    throw new IntakeError('No unique connection — retry with --app ID and --tracker ID or --file')
  }
  const provider = offline ?? tracker(candidates[0]!.profile)
  await provider.probe()
  const refs = await provider.resolve(input)
  if (refs.length !== 1) throw new Error('Expected one ticket')
  const snapshot = await provider.capture(refs[0]!)
  const validated = fileTracker(exportFile([snapshot]))
  let destinations = explicit ? [] : route(snapshot, candidates[0]!.id)
  if (!destinations.length) {
    if (!explicit) throw new IntakeError('No unique route — retry with --app ID')
    const selected = explicit
    destinations = [{ app: selected.profile.app, rules: ['explicit'], hints: [] }]
  }
  const ticket = snapshot.ref.canonical
  const file = workspacePath(
    workspace,
    '.tickettest/routes/' + digest(JSON.stringify([team, ticket])) + '.json',
  )
  const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  const ids = destinations.map((d) => d.app).sort()
  const changed = previous && JSON.stringify(previous) !== JSON.stringify(ids)
  const mismatch = ownership(snapshot, ids)
  const blocked = mismatch || (ids.length > 1 ? !values['multi-app'] : changed && !explicit)
  const preview = {
    team,
    ticket,
    destinations,
    ...(changed && { previous, review: true }),
    ...(blocked && {
      blocked: true,
      review: true,
      reason: 'Verify application ownership before dispatch',
      ...mismatch,
    }),
  }
  if (values.preview) return console.log(JSON.stringify(preview))
  if (blocked) {
    process.exitCode = 2
    return console.log(JSON.stringify(preview))
  }
  if (
    values.against !== undefined &&
    destinations.some(
      (d) => !Object.hasOwn(apps.find((a) => a.profile.app === d.app)!.profile.targets, values.against!),
    )
  )
    throw new IntakeError('Unknown target for selected application')
  const results = []
  for (const { app, hints } of destinations) {
    const context = apps.find((a) => a.profile.app === app)!
    const journal = new Journal(context.root)
    try {
      const result = await intake(journal, validated, '')
      results.push({
        app,
        ...result.results[0],
        resolution: await investigate(journal, context, snapshot, hints, values.analyst, values.against),
      })
    } finally {
      journal.close()
    }
  }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  atomicWrite(file, JSON.stringify(ids))
  console.log(JSON.stringify({ ...preview, results }))
}
