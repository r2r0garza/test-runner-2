import { existsSync, readFileSync } from 'node:fs'
import { ownership, resolveEvidence } from '@tickettest/intelligence'
import { Broker, SessionError } from '@tickettest/sessions'
import { identityFor, verifyBuild } from '@tickettest/targets'
import { parseArgs } from 'node:util'
import type { Snapshot } from '@tickettest/contracts'
import { digest, Journal } from '@tickettest/core'
import { workspacePath } from '@tickettest/platform'
import { IntakeError, exportFile, fileTracker, intake, latest, tracker } from '@tickettest/trackers'
import {
  checkpoint,
  hash,
  read,
  save,
  ticket as imported,
  verdict,
  packetFor,
  type Checkpoint,
} from './checkpoint.js'
import { batch, failure, Stop, type Result } from './output.js'
import { replay } from './replay.js'
import { session, storeFor, verify } from './verification.js'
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
      throw new Stop('blocked', 'Routing metadata unavailable — retry with --app ID')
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
        throw new Stop('blocked', 'Area Path unavailable — retry with --app ID')
      else if (fields.area) match('area\0' + fields.area)
    }
    return [...selected.values()]
  }
}

export async function work(args: string[], dry: boolean, explicit?: AppContext): Promise<Result> {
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
      analysis: { type: 'string' },
      ticket: { type: 'string' },
      role: { type: 'string' },
      author: { type: 'string' },
      'trusted-local': { type: 'boolean' },
      fresh: { type: 'boolean' },
    },
  })
  if (
    (values.ticket && (!explicit || values.file || values.tracker)) ||
    (values.file && values.tracker) ||
    (values.analyst && values.analysis) ||
    ((values.author || values.fresh) && !values['trusted-local'])
  )
    throw new Error()
  if (positionals.length !== (values.file || values.ticket ? 0 : 1)) throw new Error('Expected one ticket')
  if (
    [values.analyst, values.author].some(
      (v) => v !== undefined && !['manual', 'codex', 'claude', 'copilot'].includes(v),
    )
  )
    throw new IntakeError('Unknown provider route')
  const apps = explicit ? [explicit] : catalog(process.cwd())
  const { team, workspace } = apps[0]!
  const offline = values.file ? fileTracker(readFileSync(values.file, 'utf8')) : undefined
  if (values.ticket && explicit) {
    const plan = previewFor(explicit)
    if (dry || values.preview) return { status: 'success', plan }
    const j = new Journal(explicit.root)
    try {
      const snapshot = imported(j, values.ticket)
      const {state: prior, key} = checkpoint(explicit, snapshot)
      const source = read(workspacePath(explicit.root, '.tickettest/sources/' + key + '.json'))
      return await advance(
        j,
        explicit,
        snapshot,
        prior?.hints ?? [],
        prior?.refresh ?? source ?? ['tickettest', 'refresh', '--app', explicit.profile.app, '--file', 'BUNDLE'],
        plan,
      )
    } finally {
      j.close()
    }
  }
  if (!(explicit && offline) && !existsSync(workspacePath(workspace, 'testing/trackers.local.json')))
    throw new Stop(
      'invalid_config',
      'Configure testing/trackers.local.json or retry with --app ID --file BUNDLE',
    )
  const profiles = explicit && offline ? {} : connections(workspace)
  const route = lookup(explicit ? [] : apps, profiles)
  function connection(input: string) {
    const matches = Object.entries(profiles).flatMap(([id, list]) =>
      list
        .filter(
          (p) =>
            accepts(p, input) &&
            (!values.tracker || id === values.tracker) &&
            (!explicit || !explicit.routing?.[p.provider] || explicit.routing[p.provider]?.profile === id),
        )
        .map((profile) => ({ id, profile })),
    )
    if (matches.length !== 1)
      throw new IntakeError('No unique connection — retry with --app ID and --tracker ID or --file')
    return matches[0]!
  }
  const input = positionals[0] ?? ''
  const live = offline ? undefined : connection(input)
  const provider = offline ?? tracker(live!.profile)
  await provider.probe()
  const refs = await provider.resolve(input)
  if (!refs.length || (refs.length > 1 && values.analysis)) throw new Error()
  const items: Result[] = []
  for (const ref of refs) {
    try {
      const account = live ?? (explicit ? undefined : connection(ref.url))
      items.push(await dispatch(await provider.capture(ref), account?.id))
    } catch (error) {
      items.push({ ticket: ref.canonical, ...failure(error) })
    }
  }
  return items.length === 1 ? items[0]! : { status: batch(items), results: items }

  async function dispatch(snapshot: Snapshot, account?: string): Promise<Result> {
    const validated = fileTracker(exportFile([snapshot]))
    let destinations = explicit ? [] : route(snapshot, account!)
    if (!destinations.length) {
      if (!explicit) throw new Stop('blocked', 'No unique route — retry with --app ID')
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
    if (blocked && !dry && !values.preview)
      return {
        status: mismatch ? 'invalid_config' : 'blocked',
        ...preview,
        retry: 'Verify ownership and retry with --app ID',
      }
    if (dry || values.preview)
      return {
        ...preview,
        status: 'success',
        plans: destinations.map((d) => previewFor(apps.find((a) => a.profile.app === d.app)!)),
      }
    const results: Result[] = []
    for (const { app, hints } of destinations) {
      const context = apps.find((a) => a.profile.app === app)!
      let journal: Journal | undefined
      try {
        const plan = previewFor(context)
        journal = new Journal(context.root)
        const prior = latest(journal, ticket)
        const captured =
          prior.snapshot?.revision === snapshot.revision && hash(prior.snapshot.tags) === hash(snapshot.tags)
            ? {
                id: prior.id,
                key: ticket,
                revision: snapshot.revision,
                path: journal.db.prepare('SELECT path FROM obligations WHERE ticket=?').get(prior.id!)?.path,
              }
            : (await intake(journal, validated, '')).results[0]!
        const refresh = [
          'tickettest',
          'refresh',
          '--app',
          app,
          ...(values.file ? ['--file', values.file] : ['--tracker', account!, input]),
        ]
        results.push({
          app,
          ...captured,
          ...(await advance(journal, context, snapshot, hints, refresh, plan)),
        })
      } catch (error) {
        results.push({ app, ...failure(error) })
      } finally {
        journal?.close()
      }
    }
    if ((changed || !previous) && results.every((r) => r.id)) save(file, JSON.stringify(ids))
    return { ...preview, status: batch(results), results }
  }

  function previewFor(context: AppContext) {
    const { profile, root } = context
    const target = values.against
    if (target !== undefined && !Object.hasOwn(profile.targets, target))
      throw new IntakeError('Unknown target for selected application')
    const config = target ? profile.targets[target] : undefined
    if (values.role && (!target || !profile.roles.includes(values.role) || config?.mode === 'public'))
      throw new Error()
    if (values['trusted-local'] && (!config || (config.mode !== 'public' && !values.role))) throw new Error()
    return {
      app: profile.app,
      target,
      role: values.role,
      account: values.role
        ? identityFor(root, target!, values.role).account
        : config?.mode === 'public'
          ? 'anonymous'
          : null,
      mode: config?.mode,
      actions: config?.capabilities ?? [],
      reads: ['ticket', 'configured repositories', ...(target ? ['target control'] : [])],
      model: {
        analyst: values.analyst,
        author: values.author,
        visibility: [
          ...(values.analyst ? ['sanitized ticket and authorized evidence excerpts'] : []),
          ...(values.author ? ['approved claims, fixtures, examples and selected specs'] : []),
        ],
      },
      changes: ['.tickettest', ...(values['trusted-local'] ? ['isolated candidate and proof'] : [])],
    }
  }

  async function advance(
    j: Journal,
    app: AppContext,
    snapshot: Snapshot,
    hints: string[],
    refresh: string[],
    plan: ReturnType<typeof previewFor>,
  ): Promise<Result> {
    const { root, profile } = app
    const { file, previous, state, key } = checkpoint(app, snapshot)
    const args = ['--app', profile.app, '--ticket', snapshot.ref.canonical]
    const resume = [
      'tickettest',
      'work',
      ...args,
      ...(values.against ? ['--against', values.against] : []),
      ...(values.role ? ['--role', values.role] : []),
      ...(values.analyst ? ['--analyst', values.analyst] : []),
      ...(values['trusted-local'] ? ['--trusted-local'] : []),
      ...(values.author ? ['--author', values.author] : []),
    ]
    console.error(JSON.stringify(plan))
    const provider = values.analyst && session(root, values.analyst)
    const broker = provider ? new Broker(root, { analyst: provider, critic: provider }) : undefined
    const criteria = snapshot.evidence
      .filter(
        (e) =>
          e.kind === 'report' ||
          (e.kind === 'field' && [snapshot.fields.acceptance, snapshot.fields.expected].includes(e.text)),
      )
      .map((e) => e.id)
    const target = values.against
    const owners = verifiedOwners(root)
    const policy = { criteria, projects: profile.projects, verifiedOwners: owners }
    const fallback = {
      ticket: snapshot.ref.canonical,
      revision: snapshot.revision,
      findings: [],
      questions: [],
    }
    const analysis = values.analysis
      ? read(values.analysis)
      : provider && !state?.analysis.findings.length
        ? undefined
        : (state?.analysis ?? fallback)
    if (values.analysis && !analysis) throw new Error()
    try {
      const result = await resolveEvidence({ ...app, hints }, snapshot, policy, {
        broker,
        previous,
        analysis,
        review: !!provider,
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
          if (latest(j, snapshot.ref.canonical).snapshot?.revision !== snapshot.revision)
            throw new Stop('blocked', 'Ticket changed. Refresh and retry')
        },
      })
      const { contract, analysis: used, ...resolution } = result
      const keep =
        state &&
        hash(contract) === hash(state.contract) &&
        target === state.target &&
        state.role === values.role &&
        state.config === hash(profile)
      const accepted = read(workspacePath(root, '.tickettest/promotion/' + key + '.json'))
      if (
        keep &&
        state.ref &&
        accepted?.ref?.digest === state.ref.digest &&
        !values.fresh &&
        !result.incomplete
      ) {
        const paths = accepted.paths as string[]
        if (!paths.length)
          return {
            status: 'success',
            lane: 'temporary',
            review: ['tickettest', 'review', ...args],
            fresh: [...resume, ...(values['trusted-local'] ? [] : ['--trusted-local']), '--fresh'],
          }
        const selection = [
          '--against',
          target!,
          '--ticket',
          snapshot.ref.canonical,
          ...(values.role ? ['--role', values.role] : []),
        ]
        if (values['trusted-local']) return replay(root, selection, false, app)
        return {
          status: 'blocked',
          next: ['tickettest', 'replay', '--app', profile.app, '--trusted-local', ...selection],
        }
      }
      const next: Checkpoint = {
        app: profile.app,
        contract,
        analysis: used,
        target,
        hints,
        refresh,
        config: hash(profile),
        role: values.role,
        base: previous && hash(previous),
        investigations: result.investigations,
        policy: result.policy,
        summary: result.summary,
        elapsedMs: keep ? state.elapsedMs : result.elapsedMs,
        files: keep ? state.files : undefined,
        candidate: keep ? state.candidate : undefined,
        ref: keep ? state.ref : undefined,
        host: keep ? state.host : undefined,
      }
      save(file, JSON.stringify(next))
      const details = {
        plan,
        refresh,
        resume,
        review: ['tickettest', 'review', ...args],
        resolution: { ...resolution, contractDigest: contract.digest },
      }
      if (
        values['trusted-local'] &&
        contract.coverage.length &&
        previous &&
        hash(previous) === hash(contract)
      ) {
        const proof = await verify(app, snapshot, next, file, !!values.fresh, values.author)
        const packet = packetFor(next, storeFor(root))
        if (packet)
          return {
            ...details,
            ...proof,
            status: verdict(packet) === 'success' ? 'blocked' : verdict(packet),
            comparison: packet.comparison,
            next: 'review',
            digest: hash(next),
          }
        return { ...details, ...proof }
      }
      return {
        ...details,
        status: 'blocked',
        digest: hash(next),
        next: contract.coverage.length
          ? 'verification'
          : used.findings.length
            ? 'review'
            : 'supply --analysis or --analyst',
      }
    } catch (error) {
      if (error instanceof Stop) return { ...failure(error), resume, refresh }
      if (!(error instanceof SessionError) && values.analysis && !values['trusted-local'])
        return {
          status: 'invalid_config',
          retry: 'Check analysis, ticket revision and source citations',
          refresh,
        }
      const reason = error instanceof SessionError ? error.code : 'invalid_analysis_or_verification'
      return {
        status: /timeout|unavailable|provider_failed/.test(reason) ? 'infrastructure' : 'blocked',
        resume,
        refresh,
        resolution: {
          incomplete: true,
          reason,
          summary: snapshot.evidence
            .filter((e) => criteria.includes(e.id))
            .map((e) => ({ original: e.text, source: e.id, status: 'unverified' })),
        },
      }
    }
  }
}

export function verifiedOwners(root: string): string[] {
  const owners = read(workspacePath(root, 'testing/owners.json')) ?? []
  if (!Array.isArray(owners) || owners.some((v) => typeof v !== 'string' || !v.trim())) throw new Error()
  return owners
}
