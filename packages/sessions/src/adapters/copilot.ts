import { json, SessionError } from '../protocol.js'
import { CliSession, failed, malformed, record, type Options } from './cli.js'

export function copilot(options: Options = {}) {
  const flags = ['--no-ask-user', '--disable-builtin-mcps', '--no-custom-instructions', '--no-auto-update']
  return new CliSession(
    {
      name: 'copilot',
      npmPackage: '@github/copilot',
      help: ['--help'],
      flags: [...flags, '--output-format', '--stream', '--sync-session', '--available-tools', '--deny-tool'],
      // Piped stdin is the entire prompt. The human-readable renderer wraps long lines.
      args: () => [
        ...flags,
        '--output-format',
        'json',
        '--stream',
        'off',
        '--sync-session=off',
        '--available-tools=none',
        '--deny-tool=shell,write,read,url',
      ],
      errorText(stdout) {
        // Ignore user.message and assistant.message even on a nonzero exit.
        return stdout.split(/\r?\n/).filter(line => {
          try { return JSON.parse(line)?.type === 'session.error' } catch { return false }
        }).join('\n')
      },
      parse(stdout) {
        const lines = stdout.trim().split(/\r?\n/)
        let text: string | undefined
        for (const [index, line] of lines.entries()) {
          const event = record(json(line))
          if (typeof event.type !== 'string') malformed()
          if (event.type === 'session.error') failed(line, 'copilot session')
          if (event.type.startsWith('tool.')) throw new SessionError('unsupported_capability')
          if (event.type === 'assistant.message') {
            const data = record(event.data)
            if (
              data.toolRequests !== undefined &&
              (!Array.isArray(data.toolRequests) || data.toolRequests.length)
            )
              throw new SessionError('unsupported_capability')
            if (text !== undefined || typeof data.content !== 'string') malformed()
            text = data.content
          } else if (event.type === 'result') {
            if (index !== lines.length - 1 || event.exitCode !== 0 || !text) malformed()
            return { text }
          }
        }
        return malformed()
      },
    },
    options,
  )
}
