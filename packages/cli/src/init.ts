import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { TargetProfile } from '@tickettest/contracts'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import { Stop } from './output.js'
import { teamRoot, type AppContext } from './workspace.js'

export function init(args: string[], dry: boolean, context?: AppContext) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      target: { type: 'string' },
      name: { type: 'string' },
      force: { type: 'boolean' },
      session: { type: 'boolean' },
    },
  })
  const root = context?.root ?? positionals[0] ?? process.cwd()
  const template = (path: string) => readFileSync(new URL('../templates/' + path, import.meta.url), 'utf8')
  const files = new Map<string, string>()
  const profile = context?.profile ?? JSON.parse(template('testing/project.json'))
  if (context) {
    if (positionals.length || values.target || values.name)
      throw new Stop('invalid_config', 'Edit the registered app file to change targets')
  } else {
    if (!values.target || positionals.length > 1 || teamRoot(root)) throw new Error()
    const url = new URL(values.target)
    profile.app = values.name ?? url.hostname
    Object.assign(profile.targets.preview, { baseURL: url.href, allowedOrigins: [url.origin] })
    TargetProfile.parse(profile)
    files.set('testing/project.json', JSON.stringify(profile, null, 2) + '\n')
  }
  const session = 'tests/support/session.ts'
  if (values.session) files.set(session, template(session))
  const changes = [...files].map(([path, data]) => {
    const file = workspacePath(root, path)
    const exists = existsSync(file)
    return { path, file, data, exists }
  })
  const result = {
    status: 'success' as const,
    app: profile.app,
    profile,
    changes: changes.map(({ path, exists }) => ({ path, action: exists ? 'replace' : 'create' })),
  }
  if (dry) return result
  if (!values.force && changes.some((c) => c.exists))
    throw new Stop('invalid_config', 'Files already exist. Review with --dry-run before using --force.')
  for (const { file, data, exists } of changes) {
    mkdirSync(dirname(file), { recursive: true })
    if (exists) atomicWrite(file, data)
    else writeFileSync(file, data, { flag: 'wx' })
  }
  return result
}
