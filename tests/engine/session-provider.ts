// Copied beside each fixture's private control files. No real service is contacted.
import { spawn } from 'node:child_process'
import { realpathSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'

const control = (name: string) => join(import.meta.dirname, name)
const args = process.argv.slice(2)
const mode = readFileSync(control('mode'), 'utf8')
if (mode === 'slow-probe') appendFileSync(control('probe-clock'), 'x')
if (args.includes('--version')) {
  if (mode === 'no-version') process.exit(1)
  console.log(
    mode === 'nightly'
      ? 'development snapshot'
      : mode === 'old'
        ? 'cli 0.1.0'
        : mode === 'new'
          ? 'cli 800.9.2-rc.1'
          : 'cli 1.2.3',
  )
  process.exit()
}
if (args.includes('--help')) {
  if (mode === 'help-failure') {
    console.error('private-host')
    process.exit(7)
  }
  if (mode === 'windows-probe' && process.platform === 'win32') {
    if (!process.env.PATH?.split(';').includes(join(process.env.SystemRoot!, 'System32')) ||
        process.env.PATHEXT !== '.EXE;.COM' ||
        process.env.APPDATA !== process.env.COPILOT_HOME ||
        process.env.LOCALAPPDATA !== process.env.COPILOT_HOME) process.exit(3)
  }
  console.log(
    mode === 'unsafe'
      ? '--allow-all-tools'
      : (mode === 'no-isolation' ? '' : '--ignore-user-config --ignore-rules ') +
        '--skip-git-repo-check --ephemeral --sandbox --disable --json --print --tools --output-format --safe-mode --setting-sources --stream --sync-session --strict-mcp-config --no-session-persistence --max-budget-usd --silent --prompt --no-ask-user --disable-builtin-mcps --no-custom-instructions --no-auto-update --available-tools --deny-tool',
  )
  process.exit()
}
if (args[0] === 'features') {
  for (const feature of [
    'shell_tool',
    'unified_exec',
    'plugins',
    'apps',
    'hooks',
    'multi_agent',
    'multi_agent_v2',
    'memories',
    'image_generation',
    'view_image',
  ])
    if (mode !== 'old' || feature !== 'multi_agent_v2') console.log(feature, 'stable true')
  process.exit()
}
if (args.includes('status')) {
  if (args.includes('login'))
    console.error(mode === 'apikey' ? 'Logged in using an API key' : 'Logged in using ChatGPT')
  else
    console.log(
      JSON.stringify({
        loggedIn: true,
        authMethod: mode === 'apikey' ? 'api_key' : 'claude.ai',
        apiProvider: 'firstParty',
      }),
    )
  process.exit()
}
const input = readFileSync(0, 'utf8')
const { job } = JSON.parse(input)
const name = args[0] === 'exec' ? 'codex' : args.includes('--safe-mode') ? 'claude' : 'copilot'
if (
  input !== readFileSync('job.json', 'utf8') ||
  (name === 'codex' && realpathSync(process.env.HOME!) !== realpathSync(process.cwd())) ||
  (name === 'copilot' && realpathSync(process.env.COPILOT_HOME!) !== realpathSync(process.cwd())) ||
  process.env.ANTHROPIC_API_KEY ||
  process.env.CODEX_API_KEY ||
  process.env.OPENAI_API_KEY ||
  process.env.COPILOT_GITHUB_TOKEN ||
  process.env.GITHUB_TOKEN ||
  process.env.TICKETTEST_PLANTED ||
  process.env.GH_TOKEN ||
  /planted-secret/.test(input) ||
  args.join(' ').includes('malicious') ||
  (name === 'codex' &&
    (!args.includes('read-only') ||
      !args.includes('--ignore-user-config') ||
      !args.includes('forced_login_method="chatgpt"') ||
      args.includes('multi_agent_v2') !== (mode !== 'old'))) ||
  (name === 'claude' &&
    (!args.includes('--strict-mcp-config') ||
      !args.includes('--no-session-persistence') ||
      args[args.indexOf('--tools') + 1] !== '' ||
      args[args.indexOf('--setting-sources') + 1] !== '')) ||
  (name === 'copilot' &&
    (args.includes('-p') ||
      !args.includes('--sync-session=off') ||
      args[args.indexOf('--output-format') + 1] !== 'json' ||
      !args.includes('--available-tools=none') ||
      !args.includes('--deny-tool=shell,write,read,url') ||
      args.includes('--deny-tool=*')))
)
  process.exit(2)
appendFileSync(
  control('calls'),
  JSON.stringify({ cwd: process.cwd(), job, name, ghConfig: process.env.GH_CONFIG_DIR }) + '\n',
)
const response = {
  protocol: 1,
  role: job.role,
  schema: job.schema,
  inputDigest: job.inputDigest,
  findings: [{ text: 'Observed', citations: ['excerpt'] }],
  questions: [],
  changes: [],
}
const text = mode === 'broken' || (mode === 'correct' && !job.correction) ? '{' : JSON.stringify(response)
const usage = { input_tokens: 10, output_tokens: 5 }
console.error('streaming progress')
if (mode === 'login' || mode === 'quota') {
  console.error(mode)
  process.exit(1)
}
if (mode === 'certificate' || mode === 'silent-exit') {
  console.log(JSON.stringify({ type: 'user.message', data: { content: 'login quota private-ticket' } }))
  if (mode === 'certificate') console.log(JSON.stringify({
    type: 'session.error', data: { message: 'self-signed certificate private-host' },
  }))
  process.exitCode = 7
} else if (name === 'codex') {
  console.log(JSON.stringify({ type: 'thread.started' }))
  console.log(JSON.stringify({ type: 'item.completed', item: { type: 'reasoning' } }))
  console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }))
  if (mode !== 'truncated') console.log(JSON.stringify({ type: 'turn.completed', usage }))
} else if (name === 'claude') {
  const stdout = JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: text,
    usage,
    total_cost_usd: 0.01,
  })
  console.log(mode === 'truncated' ? stdout.slice(0, -1) : stdout)
} else {
  console.log(JSON.stringify({ type: 'user.message', data: { content: input } }))
  console.log(JSON.stringify({ type: 'assistant.message', data: { content: text, toolRequests: [] } }))
  if (mode !== 'truncated') console.log(JSON.stringify({ type: 'result', exitCode: 0 }))
}
if (mode === 'crash') process.kill(process.pid, 'SIGKILL')
if (mode === 'fail') process.exitCode = 1
if (mode === 'hang') {
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' })
  writeFileSync(control('pids'), JSON.stringify([process.pid, child.pid]))
  setInterval(() => {}, 1000)
}
