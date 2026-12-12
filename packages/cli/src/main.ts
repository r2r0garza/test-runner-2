#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { ProjectConfig } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'
import { init } from './init.js'
import { replay } from './replay.js'
import { parseArgs } from 'node:util'
import { ApplicationTarget, loadProfile } from '@tickettest/targets'
import { capabilities } from '@tickettest/runner'

import { tickets } from './intake.js'
import { IntakeError } from '@tickettest/trackers'

const [command, root, ...args] = process.argv.slice(2)
if (command === '--version') {
  console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version)
} else if (command === 'init') {
  try { init(process.argv.slice(3)) }
  catch {
    console.error('invalid_config — check root, target URL and init options')
    process.exitCode = 2
  }
} else if (command && root && (['import', 'refresh'].includes(command) || (command === 'doctor' && args.length))) {
  try { await tickets(command, root, args) }
  catch (error) {
    console.error(error instanceof IntakeError ? error.message : 'Intake failed — check profile, export and tracker access')
    process.exitCode = 2
  }
} else if (command === 'doctor') {
  console.log('Runner capabilities', JSON.stringify(capabilities))
  try {
    if (!root) throw new Error()
    const config = ProjectConfig.parse(JSON.parse(readFileSync(workspacePath(root, 'testing/project.json'), 'utf8')))
    if ('targets' in config) loadProfile(root)
    console.log('Project configuration valid')
  } catch {
    console.error('invalid_config — provide a project root with valid testing/project.json (version 1)')
    process.exitCode = 2
  }
} else if (command === 'cleanup' && root && args[0] === '--trusted-local') {
  try {
    const { values } = parseArgs({ args: args.slice(1), options: {
      against: { type: 'string' }, role: { type: 'string' },
    } })
    if (!values.against || !values.role) throw new Error()
    const receipt = await new ApplicationTarget(root, values.against).recover(values.role)
    console.log(JSON.stringify(receipt))
    if (!receipt.clean) process.exitCode = 2
  } catch {
    console.error('Cleanup unavailable — check identity and failed or expired lease')
    process.exitCode = 2
  }
} else if (command === 'replay' && root && args[0] === '--trusted-local') {
  try {
    const report = await replay(root, args.slice(1))
    const { verdict, digest, playwright, attempts, errors } = report
    console.log(JSON.stringify({ verdict, digest, playwright, build: report.target.build, errors: errors.length,
      attempts: attempts.map(({ path, project, id, status }) => ({ path, project, id, status })) }))
    process.exitCode = verdict === 'passed' ? 0 : verdict === 'failed' ? 1 : 2
  } catch {
    console.error('incomplete — check profile, target controls and suite selection')
    process.exitCode = 2
  }
} else {
  console.log(`tickettest --help | --version | doctor <root>
tickettest import|refresh|doctor <root> (--file bundle.json | --tracker profile.json <ticket>) [--export new.json]
tickettest init [root] --target URL [--name app] [--session] [--dry-run] [--force]
tickettest replay <root> --trusted-local [--against target] [--role role] [--record kind] [--project=name] <spec> ...
tickettest cleanup <root> --trusted-local --against target --role role`)
  if (command && command !== '--help') process.exitCode = 2
}
