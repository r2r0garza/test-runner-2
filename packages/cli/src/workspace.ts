import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { App, Connections, Team, type Profile } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'
import { validateProfile } from '@tickettest/targets'

import { Stop } from './output.js'

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

export function teamRoot(path: string) {
  let dir = realpathSync(path)
  while (true) {
    if (existsSync(join(dir, 'testing/team.json'))) return dir
    if (dirname(dir) === dir) return
    dir = dirname(dir)
  }
}

export function catalog(path: string) {
  const workspace = realpathSync(path)
  const read = (file: string) => JSON.parse(readFileSync(workspacePath(workspace, file), 'utf8'))
  const { team, apps } = Team.parse(read('testing/team.json'))
  const roots: string[] = []
  return apps.map((id) => {
    const file = 'testing/apps/' + id + '.json'
    let field = 'JSON'
    try {
      const parsed = App.safeParse(read(file))
      if (!parsed.success) {
        const issue = parsed.error.issues[0]!
        // Never echo arbitrary record keys or rejected values.
        field =
          issue.path
            .filter(
              (k) =>
                typeof k === 'string' &&
                Object.hasOwn({ ...App.shape, ...App.shape.targets.valueType.shape }, k),
            )
            .join('.') || 'app or routing'
        throw new Error()
      }
      const { suite, repositories, routing, ...fields } = parsed.data
      field = 'suite'
      const root = workspacePath(workspace, suite)
      const key = suite.normalize().toLowerCase() + '/'
      if (
        fields.app !== id ||
        !statSync(root).isDirectory() ||
        /^(testing|\.tickettest)\//.test(key) ||
        roots.some((r) => r.startsWith(key) || key.startsWith(r)) ||
        existsSync(workspacePath(root, 'testing/project.json'))
      )
        throw new Error('Conflicting suite')
      roots.push(key)
      field = 'targets or aliases'
      const profile = validateProfile(root, fields)
      return freeze({ workspace, team, root, profile, repositories, routing })
    } catch {
      throw new Stop('invalid_config', 'Check ' + file + ' field ' + field)
    }
  })
}
export type AppContext = ReturnType<typeof catalog>[number]

export function selectApp(path: string, app: string) {
  const context = catalog(path).find((c) => c.profile.app === app)
  if (!context) throw new Error('Unknown app')
  return context
}

export function connections(workspace: string) {
  const path = workspacePath(workspace, 'testing/trackers.local.json')
  return Connections.parse(JSON.parse(readFileSync(path, 'utf8'))).profiles
}

export function accepts(p: Profile, input: string) {
  if (p.provider === 'github')
    return (
      input.startsWith('https://' + p.host + '/' + p.repository + '/issues/') ||
      input.startsWith(p.repository + '#')
    )
  const alias = p.organization + '/' + p.project
  if (input.startsWith(alias + '#') || input.startsWith('query:')) return true
  const url = URL.parse(input)
  if (!url || url.username || url.password) return false
  const org = p.organization.toLowerCase()
  const parts = url.pathname
    .split('/')
    .slice(1)
    .map((s) => decodeURIComponent(s).toLowerCase())
  if (url.origin === 'https://' + org + '.visualstudio.com') {
    if (parts[0] === 'defaultcollection') parts.shift()
  } else if (url.origin !== 'https://' + p.host || parts.shift() !== org) return false
  return parts[0] === '_workitems' || parts[0] === p.project.toLowerCase()
}

export function connection(context: AppContext, id: string, input: string) {
  const profiles = connections(context.workspace)
  const matches =
    Object.hasOwn(profiles, id) &&
    profiles[id]!.filter((p) => {
      const rule = context.routing?.[p.provider]
      return (!rule || rule.profile === id) && accepts(p, input)
    })
  if (!matches || matches.length !== 1) throw new Error('Ambiguous tracker')
  return matches[0]!
}
