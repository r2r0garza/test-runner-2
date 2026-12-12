#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { ProjectConfig } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'
import { capabilities, pinLocal, PlaywrightRunner } from '@tickettest/runner'

const [command, root, ...args] = process.argv.slice(2)
if (command === '--version') {
  console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version)
} else if (command === 'doctor') {
  console.log('Runner capabilities', JSON.stringify(capabilities))
  try {
    if (!root) throw new Error()
    ProjectConfig.parse(JSON.parse(readFileSync(workspacePath(root, 'testing/project.json'), 'utf8')))
    console.log('Project configuration valid')
  } catch {
    console.error('invalid_config — provide a project root with valid testing/project.json (version 1)')
    process.exitCode = 2
  }
} else if (command === 'replay' && root && args[0] === '--trusted-local') {
  try {
    const projects = args.slice(1).filter(a => a.startsWith('--project=')).map(a => a.slice(10))
    const paths = args.slice(1).filter(a => !a.startsWith('--project='))
    const report = await new PlaywrightRunner().run(pinLocal(root), { build: null },
      { paths, projects, timeoutMs: 60000 })
    const { verdict, digest, playwright, attempts, errors } = report
    console.log(JSON.stringify({ verdict, digest, playwright, errors: errors.length,
      attempts: attempts.map(({ path, project, id, status }) => ({ path, project, id, status })) }))
    process.exitCode = verdict === 'passed' ? 0 : verdict === 'failed' ? 1 : 2
  } catch {
    console.error('incomplete — check suite root and spec paths')
    process.exitCode = 2
  }
} else {
  console.log('tickettest --help | --version | doctor <root> | replay <root> --trusted-local [--project=name] <spec> ...')
  if (command && command !== '--help') process.exitCode = 2
}
