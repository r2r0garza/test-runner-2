import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { Constraints, LocalIdentities, TargetProfile, type DataPlan, type TargetConfig } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'

export function resolveURL(config: TargetConfig, path = config.baseURL) {
  const url = new URL(path, config.baseURL)
  const origins = (config.allowedOrigins ?? [config.baseURL]).map(s => new URL(s).origin)
  if (!origins.includes(url.origin) || url.username || url.password || url.search || url.hash)
    throw new Error('Disallowed target URL')
  return { url: url.href, allowedOrigins: [...new Set(origins)] }
}

export function loadProfile(root: string) {
  return validateProfile(root, JSON.parse(readFileSync(workspacePath(root, 'testing/project.json'), 'utf8')))
}

export function validateProfile(root: string, input: unknown) {
  const profile = TargetProfile.parse(input)
  for (const config of Object.values(profile.targets)) {
    resolveURL(config)
    resolveURL(config, config.control)
    if (config.fixtureModule) moduleURL(root, config.fixtureModule)
  }
  for (const [alias, project] of Object.entries(profile.aliases))
    if (!profile.projects.includes(project) || profile.projects.includes(alias)) throw new Error('Invalid project alias')
  return profile
}

export function moduleURL(root: string, path: string) {
  const file = workspacePath(root, path.replace(/^\.\//, ''))
  if (!statSync(file).isFile()) throw new Error('Missing fixture module')
  return pathToFileURL(file).href
}

export function identityFor(root: string, target: string, role: string) {
  const file = workspacePath(root, 'testing/identities.local.json')
  if (!existsSync(file)) throw new Error('Local identity required')
  const result = LocalIdentities.safeParse(JSON.parse(readFileSync(file, 'utf8')))
  const roles = result.success && Object.hasOwn(result.data.targets, target) && result.data.targets[target]
  if (!roles || !Object.hasOwn(roles, role)) throw new Error('Local identity required')
  return roles[role]!
}

export function match(profile: TargetProfile, config: TargetConfig, plan: DataPlan) {
  const request = Constraints.parse(plan)
  const projects = request.projects.length ? request.projects.map(p =>
    Object.hasOwn(profile.aliases, p) ? profile.aliases[p]! : p) : profile.projects
  if (projects.some(p => !profile.projects.includes(p))) throw new Error('Unsupported project')
  if (config.mode === 'public' ? request.role : !request.role || !profile.roles.includes(request.role))
    throw new Error('Unsupported role')
  if (request.capabilities.some(c => !config.capabilities.includes(c))) throw new Error('Unsupported capability')
  if (request.records.length && (config.mode !== 'isolated-writes' || !config.disposable))
    throw new Error('Disposable target required')
  return { ...request, projects: [...new Set(projects)] }
}

export async function verifyBuild(config: TargetConfig) {
  const base = resolveURL(config)
  const control = resolveURL(config, config.control)
  // A redirect must never silently probe an undeclared host or a login page.
  async function probe(url: string) {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
    await response.body?.cancel()
    if (!response.ok) throw new Error('Target control failed')
    return response.headers.get(config.buildHeader)?.trim() || null
  }
  const build = await probe(base.url)
  if (control.url !== base.url) await probe(control.url)
  return { ...base, build, verification: randomUUID() }
}

export function compareBuilds(a: { build: string | null }, b: { build: string | null }) {
  return !a.build || !b.build ? 'unknown' : a.build === b.build ? 'same' : 'different'
}
