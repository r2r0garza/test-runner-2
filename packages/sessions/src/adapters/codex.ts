import { json } from '../protocol.js'
import { CliSession, failed, malformed, record, tokens, type Options } from './cli.js'

const features = ['shell_tool', 'unified_exec', 'plugins', 'apps', 'hooks', 'image_generation', 'view_image']
export function codex(options: Options = {}) {
  return new CliSession(
    {
      name: 'codex',
      identity: {
        args: ['login', 'status'],
        accepts: (text) => /^Logged in using ChatGPT\b/im.test(text),
      },
      help: ['exec', '--help'],
      features,
      flags: [
        '--ephemeral',
        '--json',
        '--sandbox',
        '--disable',
        '--ignore-user-config',
        '--ignore-rules',
        '--skip-git-repo-check',
      ],
      args: (_, available) => [
        'exec',
        '--ephemeral',
        '--json',
        '--sandbox',
        'read-only',
        '--ignore-user-config',
        '--ignore-rules',
        '--skip-git-repo-check',
        ...[...features, 'multi_agent', 'multi_agent_v2', 'memories']
          .filter((f) => available.has(f))
          .flatMap((f) => ['--disable', f]),
        '-c',
        'project_doc_max_bytes=0',
        '-c',
        'forced_login_method="chatgpt"',
        '-c',
        'features.skip_host_skill_discovery=true',
        '-c',
        'suppress_unstable_features_warning=true',
        '-c',
        'web_search="disabled"',
        '-c',
        'approval_policy="never"',
        '-',
      ],
      parse(stdout) {
        const events = stdout
          .trim()
          .split(/\r?\n/)
          .map((line) => record(json(line)))
        let text: string | undefined
        for (const event of events) {
          switch (event.type) {
            case 'error':
            case 'turn.failed':
              failed(JSON.stringify(event))
            case 'thread.started':
            case 'turn.started':
              break
            case 'item.started':
            case 'item.completed': {
              const item = record(event.item)
              if (item.type === 'reasoning') break
              if (item.type !== 'agent_message') malformed()
              if (event.type === 'item.completed') {
                if (text !== undefined || typeof item.text !== 'string') malformed()
                text = item.text
              }
              break
            }
            case 'turn.completed':
              if (event !== events.at(-1) || text === undefined) malformed()
              return { text, ...tokens(event.usage) }
            default:
              malformed()
          }
        }
        return malformed()
      },
    },
    options,
  )
}
