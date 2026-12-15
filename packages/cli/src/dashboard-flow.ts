import { realpathSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { draft, draftScope, helperCatalog } from '@tickettest/authoring'
import type { Snapshot } from '@tickettest/contracts'
import { ownership, resolveEvidence } from '@tickettest/intelligence'
import { workspacePath } from '@tickettest/platform'
import { Broker } from '@tickettest/sessions'
import { IntakeError } from '@tickettest/trackers'
import { catalog, type AppContext } from './workspace.js'
import { session } from './verification.js'
import { library, recording } from './dashboard-sample.js'

function support(root: string) {
  const files = new Map<string, string>()
  const dir = workspacePath(root, 'tests/support')
  if (existsSync(dir)) for (const file of readdirSync(dir, { withFileTypes: true })) {
    if (!file.isFile() || !/^[\w-]+\.ts$/.test(file.name)) continue
    const path = 'tests/support/' + file.name
    const source = workspacePath(root, path)
    if (statSync(source).size > 256000 || files.size >= 100)
      throw new IntakeError('Helper catalog exceeds the dashboard limit of 100 files, 256 KB each.')
    files.set(path, readFileSync(source, 'utf8'))
  }
  return files
}

type Run = {
  snapshot: Snapshot
  analysis?: Awaited<ReturnType<typeof resolveEvidence>>
  broker?: Broker
  files?: Map<string, string>
  busy?: boolean
}

export function workflow(workspace?: string, route = session) {
  const rootPath = workspace && realpathSync(workspace)
  const apps = rootPath && existsSync(workspacePath(rootPath, 'testing/team.json')) ? catalog(rootPath) : []
  const suite = rootPath && !apps.length ? rootPath : undefined
  if (suite && !existsSync(workspacePath(suite, 'tests'))) throw new IntakeError('Select a team or Playwright suite with a tests directory.')
  const runs = new Map<string, Run>()
  const choices = apps.map(({ profile }) => ({
    id: profile.app, targets: Object.keys(profile.targets), projects: profile.projects,
  }))
  function capture(snapshot: Snapshot) {
    const key = crypto.randomUUID()
    if (runs.size >= 16) runs.delete(runs.keys().next().value!)
    runs.set(key, { snapshot })
    const { ref, fields, title, evidence, gaps } = snapshot
    return {
      key, number: ref.number, project: ref.alias, title, description: fields.description || fields.repro,
      criteria: fields.acceptance || fields.expected, gaps: gaps.length, sample: snapshot === library,
      evidence: evidence.map(({ id, kind, text }) => ({ id, kind, text })),
    }
  }
  async function analyze(run: Run, app: AppContext | undefined, name: string) {
    const { snapshot } = run
    const sample = snapshot === library
    if (!sample && !['codex', 'claude', 'copilot'].includes(name)) throw new IntakeError('Choose an AI provider.')
    const root = sample || !app ? workspacePath(process.cwd(), '.tickettest/dashboard') : app.root
    mkdirSync(root, { recursive: true, mode: 0o700 })
    const context = app ?? {
      profile: { app: ownership(snapshot, ['draft'])?.owner ?? 'draft' }, team: 'dashboard', repositories: {}, root,
    }
    const provider = sample ? recording : route(root, name)
    const broker = new Broker(root, { analyst: provider, critic: provider, author: provider })
    const criteria = snapshot.evidence.filter(e => e.kind === 'report' ||
      (e.kind === 'field' && [snapshot.fields.acceptance, snapshot.fields.expected].includes(e.text))).map(e => e.id)
    const result = await resolveEvidence(context, snapshot, {
      criteria, projects: app?.profile.projects ?? ['chromium'], verifiedOwners: [],
    }, { broker, review: true })
    const files = app ? support(app.root) : suite && !sample ? support(suite) : new Map<string, string>()
    Object.assign(run, { analysis: result, files, broker })
    const scope = draftScope(result.contract)
    return {
      claims: result.contract.claims.map(c => ({
        id: c.id, key: c.key, action: c.action, assertion: c.expectation, actor: c.actor,
        sources: c.sources.map(s => s.id), draftable: scope.some(s => s.claim === c.id),
        conflicts: c.conflicts.filter(f => f.kind !== 'review').map(f => f.question),
        notes: result.summary.find(s => s.id === c.id)?.next, coverage: c.coverage,
      })),
      questions: result.analysis.questions, helpers: helperCatalog(files),
      limitations: result.limitations.length, digest: result.contract.digest,
    }
  }
  async function handle(path: string, input: Record<string, string>) {
    if (path === '/sample') return capture(library)
    const run = runs.get(input.key!)
    if (!run || run.busy) throw new IntakeError('Ticket expired or busy. Reload the ticket and retry.')
    run.busy = true
    try {
      const sample = run.snapshot === library
      const app = sample ? undefined : apps.find(a => a.profile.app === input.app)
      if (!sample && apps.length && !app) throw new IntakeError('Select a configured application.')
      if (path === '/analyze') return await analyze(run, app, input.provider!)
      const { analysis, files, broker } = run
      if (!analysis || !files || !broker || input.digest !== analysis.contract.digest ||
          (app && app.profile.app !== analysis.app)) throw new IntakeError('Analyze this ticket again.')
      const policy = input.policy
      if (policy !== 'auto' && policy !== 'reuse' && policy !== 'inline') throw new IntakeError('Select a helper policy.')
      if (app && !Object.hasOwn(app.profile.targets, input.target!)) throw new IntakeError('Select a configured target.')
      const url = URL.parse(sample ? 'http://127.0.0.1:43827/' : app ? app.profile.targets[input.target!]!.baseURL : input.url!)
      if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
        throw new IntakeError('Use an HTTP(S) test URL without credentials, query or fragment.')
      const helperRoot = app?.root ?? suite
      if (!sample && helperRoot && policy !== 'inline' && !isDeepStrictEqual(files, support(helperRoot)))
        throw new IntakeError('The helper catalog changed. Go back and analyze the ticket again.')
      return await draft(broker, run.snapshot.ref, analysis.contract, url.href, policy, files, input.helper)
    } finally {
      run.busy = false
    }
  }
  return { choices, capture, handle, suite: !!suite }
}
