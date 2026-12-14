#!/usr/bin/env node
import { execute, selection } from './commands.js'
import { failure, output } from './output.js'

const argv = process.argv.slice(2)
const json = argv.includes('--json')
const dry = argv.includes('--dry-run')
const [command = '--help', ...args] = argv.filter(
  (a) => !['--json', '--non-interactive', '--dry-run'].includes(a),
)
let app: string | null = null
try {
  app = selection(args)
  const result = await execute(command, args, app, dry)
  output(command, app, { ...result, dryRun: dry }, json)
} catch (error) {
  output(command, app, { ...failure(error), dryRun: dry }, json)
}
