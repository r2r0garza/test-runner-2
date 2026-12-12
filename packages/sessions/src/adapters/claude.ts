import { json } from '../protocol.js'
import { CliSession, failed, malformed, record, tokens, type Options } from './cli.js'

export function claude(options: Options = {}) {
  return new CliSession(
    {
      name: 'claude',
      identity: {
        args: ['--safe-mode', '--setting-sources', '', 'auth', 'status', '--json'],
        accepts(text) {
          try {
            const status = JSON.parse(text)
            return (
              status.loggedIn === true &&
              status.authMethod === 'claude.ai' &&
              status.apiProvider === 'firstParty'
            )
          } catch {
            return false
          }
        },
      },
      help: ['--help'],
      flags: [
        '--print',
        '--safe-mode',
        '--setting-sources',
        '--tools',
        '--strict-mcp-config',
        '--no-session-persistence',
        '--output-format',
      ],
      args: (job) => [
        '-p',
        '--safe-mode',
        '--setting-sources',
        '',
        '--tools',
        '',
        '--strict-mcp-config',
        '--no-session-persistence',
        '--output-format',
        'json',
        ...(job.maxUSD ? ['--max-budget-usd', String(job.maxUSD)] : []),
      ],
      parse(stdout) {
        const event = record(json(stdout))
        if (event.type !== 'result') malformed()
        if (event.is_error === true || event.subtype !== 'success') failed(stdout)
        if (event.is_error !== false || typeof event.result !== 'string') malformed()
        const costUSD = event.total_cost_usd
        if (costUSD !== undefined && typeof costUSD !== 'number') malformed()
        return { text: event.result, costUSD, ...tokens(event.usage) }
      },
    },
    options,
  )
}
