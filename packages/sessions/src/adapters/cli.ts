import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, delimiter, join } from 'node:path'
import { run, resolveProgram } from '@tickettest/platform'
import { Usage, type Capabilities, type Session, type RedactedJob } from '@tickettest/contracts'
import { capabilities, check, decode, prompt, SessionError, sessionTimeoutMs } from '../protocol.js'

export interface Options {
  program?: string
  usage?: (usage: Usage) => void
}
export interface Codec {
  name: 'claude' | 'codex' | 'copilot'
  npmPackage?: string
  identity?: { args: string[]; accepts: (text: string) => boolean }
  help: string[]
  flags: string[]
  features?: string[]
  args: (job: RedactedJob, features: ReadonlySet<string>) => string[]
  errorText?: (stdout: string) => string
  parse: (stdout: string) => { text: string; inputTokens?: number; outputTokens?: number; costUSD?: number }
}
// Provider streams can contain the complete prompt. Only report fixed categories and exit codes.
export function failed(message: string, stage = 'session'): never {
  const reason =
    /certificate|self.signed|unable_to_verify|CERT_HAS_EXPIRED/i.test(message) ? 'TLS certificate error'
    : /proxy|\b407\b/i.test(message) ? 'proxy error'
    : /ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|fetch failed|network error|socket hang up/i.test(message) ? 'network error'
    : /context length|context window|prompt too long|too many tokens|request entity too large|\b413\b/i.test(message) ? 'request too large'
    : /unknown option|unrecognized (option|argument)|invalid option/i.test(message) ? 'unsupported CLI option'
    : /forbidden|permission denied|access denied|\b403\b/i.test(message) ? 'access denied'
    : /model (?:is )?(?:unavailable|not found|not supported)|unsupported model/i.test(message) ? 'model unavailable'
    : ''
  if (reason) throw new SessionError('provider_failed', undefined, stage + ', ' + reason)
  if (/quota|rate.limit|\b429\b|insufficient.credit|usage limit/i.test(message))
    throw new SessionError('quota')
  if (
    /authenticat|login|log in|sign.in|api.key|unauthorized|\b401\b|not logged|missing bearer|access token/i.test(
      message,
    )
  )
    throw new SessionError('login_required')
  throw new SessionError('provider_failed', undefined, stage)
}
export function malformed(): never {
  throw new SessionError('malformed_output')
}
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) malformed()
  return value as Record<string, unknown>
}
export function tokens(usage: unknown) {
  if (usage === undefined) return {}
  const { input_tokens, output_tokens } = record(usage)
  if (typeof input_tokens !== 'number' || typeof output_tokens !== 'number') malformed()
  return { inputTokens: input_tokens, outputTokens: output_tokens }
}

export class CliSession implements Session {
  private verified?: Capabilities
  private features = new Set<string>()
  constructor(
    private codec: Codec,
    private options: Options,
  ) {}
  private async invoke(args: string[], signal: AbortSignal, deadline: number, job?: RedactedJob) {
    check(signal, deadline)
    const stage = this.codec.name + ' ' + (job?.role ?? args.join(' '))
    const cwd = mkdtempSync(join(tmpdir(), 'tickettest-session-'))
    try {
      const env: NodeJS.ProcessEnv = {
        HOME: cwd,
        USERPROFILE: cwd,
        TMPDIR: cwd,
        TEMP: cwd,
        TMP: cwd,
        XDG_CONFIG_HOME: cwd,
        PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
        CODEX_HOME: cwd,
        CLAUDE_CONFIG_DIR: cwd,
        COPILOT_HOME: cwd,
        CI: '1',
        NO_COLOR: '1',
      }
      if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot
      if (this.codec.name === 'copilot' && process.platform === 'win32' && process.env.SystemRoot) {
        // Probes also run the Windows launcher, before the account environment is available.
        env.PATH = [dirname(process.execPath), join(process.env.SystemRoot, 'System32')].join(delimiter)
        env.PATHEXT = '.EXE;.COM'
        env.APPDATA = env.LOCALAPPDATA = cwd
      }
      if (job) {
        // Keep account discovery in the provider CLI. Never forward API keys, bearer
        // tokens, credential helpers or a copy of the caller's entire environment.
        if (this.codec.name === 'codex') {
          env.CODEX_HOME = process.env.CODEX_HOME || join(homedir(), '.codex')
        } else {
          env.HOME = env.USERPROFILE = homedir()
          for (const name of ['USER', 'LOGNAME', 'LANG', 'SHELL', 'APPDATA', 'LOCALAPPDATA'])
            if (process.env[name]) env[name] = process.env[name]
          if (this.codec.name === 'claude') {
            delete env.CLAUDE_CONFIG_DIR
            if (process.env.CLAUDE_CONFIG_DIR) env.CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR
            env.CLAUDE_CODE_SAFE_MODE = '1'
            env.DISABLE_AUTOUPDATER = '1'
          } else {
            env.COPILOT_DISABLE_LOGIN_SHELL_ENV = '1'
            env.COPILOT_CACHE_HOME = cwd
            // XDG_CONFIG_HOME is private here. Resolve gh's own lookup order
            // against the original environment before launching Copilot.
            env.GH_CONFIG_DIR =
              process.env.GH_CONFIG_DIR ||
              (process.env.XDG_CONFIG_HOME
                ? join(process.env.XDG_CONFIG_HOME, 'gh')
                : process.platform === 'win32' && process.env.APPDATA
                  ? join(process.env.APPDATA, 'GitHub CLI')
                  : join(homedir(), '.config', 'gh'))
            // Let Copilot invoke its built-in GitHub CLI fallback without inheriting the whole PATH.
            try {
              const [gh] = resolveProgram('gh', cwd)
              env.PATH = [dirname(gh), env.PATH].join(delimiter)
            } catch {
              // Copilot reports missing authentication when gh is unavailable.
            }
          }
        }
        if (this.codec.identity) {
          const status = await run(this.options.program ?? this.codec.name, this.codec.identity.args, {
            cwd,
            env,
            signal,
            supervise: true,
            timeoutMs: deadline - Date.now(),
          })
          check(signal, deadline)
          if (status.timedOut) throw new SessionError('timeout')
          if (
            status.code !== 0 ||
            status.stdout.truncated ||
            status.stderr.truncated ||
            !this.codec.identity.accepts(status.stdout.text || status.stderr.text)
          )
            throw new SessionError('login_required')
        }
      }
      const input = job ? prompt(job) : undefined
      if (input) writeFileSync(join(cwd, 'job.json'), input, { mode: 0o600 })
      const result = await run(this.options.program ?? this.codec.name, args, {
        cwd,
        env,
        input,
        npmPackage: this.options.program ? undefined : this.codec.npmPackage,
        signal,
        supervise: true,
        // Copilot's event stream echoes the job as both original and transformed input.
        maxBytes:
          (job?.bytesOut ?? 0) +
          131072 +
          (input && this.codec.name === 'copilot' ? 4 * Buffer.byteLength(input) : 0),
        timeoutMs: deadline - Date.now(),
      })
      check(signal, deadline)
      if (result.timedOut) throw new SessionError('timeout')
      if (result.stdout.truncated || result.stderr.truncated) throw new SessionError('output_limit')
      if (result.code !== 0) {
        const output = job && this.codec.errorText ? this.codec.errorText(result.stdout.text) : result.stdout.text
        const exit = result.code === null ? 'interrupted process or input pipe' : 'exit ' + result.code
        failed(result.stderr.text + '\n' + output, stage + ', ' + exit)
      }
      return result.stdout.text
    } catch (error) {
      check(signal, deadline)
      if (error instanceof SessionError) throw error
      if (
        error instanceof Error &&
        /Executable unavailable|Missing JS entry point|ENOENT/.test(error.message)
      )
        throw new SessionError('missing_provider')
      const code = (error as NodeJS.ErrnoException)?.code
      const reason = code && ['EACCES', 'EPERM', 'EPIPE', 'EINVAL', 'ENOSPC'].includes(code) ? code : 'process error'
      throw new SessionError('provider_failed', undefined, stage + ', ' + reason)
    } finally {
      rmSync(cwd, { force: true, recursive: true, maxRetries: 3 })
    }
  }
  async probe(signal = new AbortController().signal) {
    if (this.verified) return structuredClone(this.verified)
    const deadline = Date.now() + sessionTimeoutMs
    const probeCommand = async (args: string[]) => {
      const start = Date.now()
      try {
        return await this.invoke(args, signal, deadline)
      } catch (error) {
        const timedOut = error instanceof SessionError && error.code === 'timeout'
        if (!timedOut && signal.reason?.name !== 'TimeoutError') throw error
        const seconds = Math.round((Date.now() - start) / 1000)
        throw new SessionError('timeout', undefined, this.codec.name + ' ' + args.join(' ') + ', ' + seconds + 's')
      }
    }
    const banner = await probeCommand(['--version']).catch((error) => {
      if (error instanceof SessionError && error.code === 'provider_failed') return ''
      throw error
    })
    const version = banner.match(/\d+(?:\.\d+)+(?:[-+][a-zA-Z0-9.-]+)?/)?.[0] ?? 'unknown'
    const help = await probeCommand(this.codec.help)
    const flags = new Set(help.match(/--[a-z][a-z0-9-]*/gi))
    const missing = this.codec.flags.filter((flag) => !flags.has(flag))
    if (missing.length) throw new SessionError('unsupported_capability', missing.join(', '))
    if (this.codec.features) {
      const list = await probeCommand(['features', 'list'])
      this.features = new Set(
        list
          .split('\n')
          .filter((row) => !row.includes('removed'))
          .map((row) => row.trim().split(/\s+/)[0]!),
      )
      const unavailable = this.codec.features.filter((feature) => !this.features.has(feature))
      if (unavailable.length) throw new SessionError('unsupported_capability', unavailable.join(', '))
    }
    this.verified = capabilities(this.codec.name, version)
    this.verified.budgetUSD &&= flags.has('--max-budget-usd')
    return structuredClone(this.verified)
  }
  async propose(job: RedactedJob, signal: AbortSignal) {
    const caps = await this.probe(signal)
    if (job.maxUSD && !caps.budgetUSD) throw new SessionError('unsupported_capability')
    const stdout = await this.invoke(this.codec.args(job, this.features), signal, job.deadline, job)
    const { text, ...meta } = this.codec.parse(stdout)
    const usage = Usage.safeParse({ ...meta, provider: this.codec.name, bytes: Buffer.byteLength(text) })
    if (!usage.success) malformed()
    this.options.usage?.(usage.data)
    if (job.maxUSD && (meta.costUSD === undefined || meta.costUSD > job.maxUSD))
      throw new SessionError('budget_exhausted')
    return decode(job, text)
  }
}
