import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { ProjectConfig, WorkspaceId } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'
import { capabilities } from '@tickettest/runner'
import { ApplicationTarget, loadProfile, resolveURL } from '@tickettest/targets'
import { init } from './init.js'
import { tickets } from './intake.js'
import { Stop, type Result } from './output.js'
import { replay } from './replay.js'
import { inspect } from './review.js'
import { work } from './work.js'
import { selectApp, teamRoot } from './workspace.js'

const help = `tickettest --help | --version | doctor <root>|--app ID
All commands support --json --non-interactive --dry-run. Team commands replace <root> with --app ID.
tickettest init [root] --target URL [--name app] [--session] [--force]
tickettest init --app ID [--session] [--force]
tickettest import|refresh|doctor <root> (--file bundle.json | --tracker profile.json <ticket>) [--export new.json]
tickettest work [--app ID] [--tracker ID] (<ticket-url> | --file bundle.json | --ticket KEY) [--preview]
  [--analysis FILE | --analyst PROVIDER] [--against TARGET --trusted-local [--author PROVIDER] [--fresh]]
tickettest review --app ID --ticket KEY [--decisions FILE --digest HASH]
tickettest accept --app ID --ticket KEY --against TARGET --trusted-local --digest HASH --reviewer NAME
tickettest replay <root> --trusted-local [--against TARGET] [--role ROLE] [--record KIND] [--project NAME]
  [<spec> ... | --ticket KEY | --tag TAG | --impacted FILE]
tickettest diagnose|export --app ID --ticket KEY [--out DIRECTORY] [--workplace] [--timing]
tickettest cleanup <root> --trusted-local --against TARGET --role ROLE`

export function selection(args: string[]) {
  const index = args.findIndex((arg) => /^--app(=|$)/.test(arg))
  if (index < 0) return null
  const [flag, value] = args.splice(index, args[index] === '--app' ? 2 : 1)
  return WorkspaceId.parse(flag === '--app' ? value : flag!.slice(6))
}

export async function execute(
  command: string,
  args: string[],
  app: string | null,
  dry: boolean,
): Promise<Result> {
  if (command === '--help') return { status: 'success', text: help }
  if (command === '--version')
    return {
      status: 'success',
      text: JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version,
    }
  const flags = args
    .filter((a) => a.startsWith('--'))
    .map((a) => a.split('=')[0])
    .filter((a) => !['--project', '--record', '--impacted'].includes(a!))
  if (flags.includes('--app') || flags.length !== new Set(flags).size) throw new Error()
  const context = app ? selectApp(process.cwd(), app) : undefined
  if (command === 'init') return init(args, dry, context)
  if (command === 'work') return work(args, dry, context)
  if (['review', 'accept', 'diagnose', 'export'].includes(command)) {
    if (!context) throw new Stop('invalid_config', 'Select --app ID in the team workspace')
    return inspect(command, context, args, dry)
  }
  const root = context?.root ?? args.shift()
  if (!root || (!context && teamRoot(root))) throw new Error()
  if (
    command === 'import' ||
    command === 'refresh' ||
    (command === 'doctor' && args.some((a) => /^--(tracker|file)(=|$)/.test(a)))
  )
    return tickets(command, root, args, dry, context)
  if (command === 'doctor') {
    const { values } = parseArgs({ args, options: { against: { type: 'string' } } })
    const file = app ? 'testing/apps/' + app + '.json' : 'testing/project.json'
    try {
      const config =
        context?.profile ?? ProjectConfig.parse(JSON.parse(readFileSync(workspacePath(root, file), 'utf8')))
      const profile = context?.profile ?? ('targets' in config ? loadProfile(root) : undefined)
      if (values.against && (!profile || !Object.hasOwn(profile.targets, values.against))) throw new Error()
      const targets = Object.fromEntries(
        Object.entries(profile?.targets ?? {})
          .filter(([name]) => !values.against || name === values.against)
          .map(([name, target]) => [name, resolveURL(target).url]),
      )
      return {
        status: 'success',
        capabilities,
        file,
        team: context?.team,
        app: profile?.app ?? null,
        targets,
        repositories: Object.keys(context?.repositories ?? {}),
      }
    } catch {
      throw new Stop('invalid_config', 'Check ' + file + ' version and targets')
    }
  }
  const trusted = args.indexOf('--trusted-local')
  if (trusted < 0) throw new Error()
  args.splice(trusted, 1)
  if (command === 'replay') return replay(root, args, dry, context)
  if (command === 'cleanup') {
    const { values } = parseArgs({ args, options: { against: { type: 'string' }, role: { type: 'string' } } })
    if (!values.against || !values.role) throw new Error()
    if (dry) return { status: 'success', changes: ['recover expired lease'], ...values }
    const receipt = await new ApplicationTarget(root, values.against, undefined, context).recover(values.role)
    return { ...receipt, status: receipt.clean ? 'success' : 'infrastructure' }
  }
  throw new Error()
}
