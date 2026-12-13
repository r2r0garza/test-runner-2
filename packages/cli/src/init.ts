import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { TargetProfile } from '@tickettest/contracts'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import { teamRoot } from './workspace.js'

export function init(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    target: { type: 'string' }, name: { type: 'string' }, force: { type: 'boolean' },
    'dry-run': { type: 'boolean' }, session: { type: 'boolean' },
  } })
  if (!values.target || positionals.length > 1) throw new Error()
  const root = positionals[0] ?? process.cwd()
  if (teamRoot(root)) throw new Error()
  const url = new URL(values.target)
  const template = (path: string) => readFileSync(new URL('../templates/' + path, import.meta.url), 'utf8')
  const config = 'testing/project.json'
  const profile = JSON.parse(template(config))
  profile.app = values.name ?? url.hostname
  Object.assign(profile.targets.preview, { baseURL: url.href, allowedOrigins: [url.origin] })
  TargetProfile.parse(profile)
  const files = new Map([[config, JSON.stringify(profile, null, 2) + '\n']])
  const session = 'tests/support/session.ts'
  if (values.session) files.set(session, template(session))
  const changes = [...files].map(([path, data]) => {
    const file = workspacePath(root, path)
    const exists = existsSync(file)
    console.log(exists ? 'Replace' : 'Create', path)
    return { file, data, exists }
  })
  console.log(files.get(config))
  if (values['dry-run']) return
  if (!values.force && changes.some(c => c.exists)) {
    console.error('Files already exist. Review with --dry-run before using --force.')
    process.exitCode = 2
    return
  }
  for (const { file, data, exists } of changes) {
    mkdirSync(dirname(file), { recursive: true })
    if (exists) atomicWrite(file, data)
    else writeFileSync(file, data, { flag: 'wx' })
  }
}
