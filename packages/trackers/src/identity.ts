import { Profile, type Gap } from '@tickettest/contracts'
import { fork } from 'node:child_process'
import { run } from '@tickettest/platform'
import { setTimeout as sleep } from 'node:timers/promises'

export class IntakeError extends Error {}
export class ReadError extends IntakeError {
  constructor(
    resource: string,
    readonly reason: Gap['reason'],
  ) {
    super(resource + ' read ' + reason)
  }
}
export type ResponsePage = { status: number; body?: any; next?: string; retry?: number }
export type Request = (path: string, query?: string) => Promise<ResponsePage>
export type Session = { request: Request; scope: string; principal: string }
type Launcher = typeof run

function cliEnvironment() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(PATH|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|SystemRoot|TEMP|TMP|LANG|USER)$/i.test(key),
    ),
  )
}

function transport(p: Profile, launch: Launcher) {
  const github = p.provider === 'github'
  const base = github
    ? p.host === 'github.com'
      ? 'https://api.github.com/'
      : 'https://' + p.host + '/api/v3/'
    : 'https://dev.azure.com/' + p.organization + '/'
  const env = cliEnvironment()
  // Linux gh may need the desktop session bus to read its keyring.
  if (github && process.platform === 'linux' && process.env.DBUS_SESSION_BUS_ADDRESS?.startsWith('unix:'))
    env.DBUS_SESSION_BUS_ADDRESS = process.env.DBUS_SESSION_BUS_ADDRESS
  env.GH_PROMPT_DISABLED = '1'
  env.AZURE_CORE_NO_COLOR = 'true'
  const login =
    process.env.CI || p.auth !== 'cli'
      ? 'Check declared tracker credentials'
      : github
        ? 'Run gh auth login --hostname ' + p.host
        : 'Run az login --tenant ' + p.tenant + ' --allow-no-subscriptions'
  async function cli(args: string[], include = false): Promise<string> {
    const result = await launch(github ? 'gh' : 'az', args, { env, maxBytes: 16 * 1024 * 1024 }).catch(() => {
      const program = github ? 'gh' : 'az'
      throw new IntakeError('Could not start ' + program + ' — check installation and PATH or use an offline export')
    })
    if (result.stdout.truncated || result.timedOut) throw new IntakeError('Tracker response exceeded limit')
    if (
      github && args[0] === 'auth' && args[2] === '--active' && result.code !== 0 &&
      /^unknown flag: --active\s*$/m.test(result.stderr.text)
    )
      return cli(['auth', 'status', '--hostname', p.host])
    if (result.code !== 0 && !(include && result.stdout.text.startsWith('HTTP/')))
      throw new IntakeError(login)
    return result.stdout.text
  }
  let authorization = ''
  async function start() {
    if (p.auth !== 'cli') {
      const secret = process.env[p.auth.env]
      if (!secret) throw new IntakeError(login)
      if (!github && p.auth.kind === 'workload') {
        const claims = JSON.parse(Buffer.from(secret.split('.')[1] ?? '', 'base64url').toString())
        if (claims.tid !== p.tenant) throw new IntakeError('Azure tenant mismatch')
      }
      authorization =
        !github && p.auth.kind === 'token'
          ? 'Basic ' + Buffer.from(':' + secret).toString('base64')
          : 'Bearer ' + secret
    } else if (process.env.CI) throw new IntakeError('Declare a tracker identity in CI')
    else if (github) await cli(['auth', 'status', '--active', '--hostname', p.host])
    else {
      const account = JSON.parse(await cli(['account', 'show', '--output', 'json']))
      if (account.tenantId !== p.tenant) throw new IntakeError('Azure tenant mismatch')
      const token = await new Promise<string>((resolve, reject) => {
        const child = fork(new URL('./azure-credential.js', import.meta.url), [p.tenant], {
          env,
          execArgv: [],
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
          timeout: 35000,
        })
        const fail = () => reject(new IntakeError(login))
        child.once('error', fail)
        child.once('exit', fail)
        child.once('message', (value) => (typeof value === 'string' && value ? resolve(value) : fail()))
      })
      authorization = 'Bearer ' + token
    }
  }
  const request: Request = async (path, query) => {
    const url = new URL(path, base)
    if (query && (path !== 'graphql' || !github || !query.startsWith('query ')))
      throw new IntakeError('Invalid query')
    if (!url.href.startsWith(base) || /[{}\\]/.test(path)) throw new IntakeError('Invalid tracker route')
    let status: number, headers: Headers, text: string
    if (github && p.auth === 'cli') {
      const raw = await cli(
        ['api', '--hostname', p.host, '--include', path, ...(query ? ['-f', 'query=' + query] : [])],
        true,
      )
      const [header, ...parts] = raw.split(/\r?\n\r?\n/)
      const [line, ...lines] = header!.split(/\r?\n/)
      status = Number(line!.split(' ')[1])
      headers = new Headers()
      for (const h of lines) {
        const i = h.indexOf(':')
        if (i > 0) headers.append(h.slice(0, i), h.slice(i + 1).trim())
      }
      text = parts.join('\n\n')
    } else {
      if (query && p.host !== 'github.com') url.pathname = '/api/graphql'
      const headersIn = new Headers({
        authorization,
        accept: 'application/json',
        'content-type': 'application/json',
      })
      // Match the Azure DevOps CLI SDK for personal Microsoft accounts using an Entra token.
      if (!github && p.auth === 'cli') headersIn.set('X-VSS-ForceMsaPassThrough', 'true')
      const res = await fetch(url, {
        headers: headersIn,
        method: query ? 'POST' : 'GET',
        body: query ? JSON.stringify({ query }) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
      })
      status = res.status
      headers = res.headers
      if (!github && status === 403 && path.startsWith('_apis/connectionData?') && p.auth === 'cli') {
        await res.body?.cancel()
        throw new IntakeError(
          'Azure DevOps denied access to ' +
            base +
            ' — verify organization membership and the active CLI identity.',
        )
      }
      if (!res.ok) {
        await res.body?.cancel()
        text = ''
      } else {
        const chunks: Uint8Array[] = []
        let bytes = 0
        if (res.body)
          for await (const chunk of res.body) {
            bytes += chunk.length
            if (bytes > 16 * 1024 * 1024) throw new IntakeError('Tracker response exceeded limit')
            chunks.push(chunk)
          }
        text = Buffer.concat(chunks).toString()
      }
    }
    if (headers.get('x-ratelimit-remaining') === '0' && status === 403) status = 429
    const next = github
      ? headers.get('link')?.includes('rel="next"')
        ? 'next'
        : undefined
      : (headers.get('x-ms-continuationtoken') ?? undefined)
    return {
      status,
      next,
      retry: Number(headers.get('retry-after')) || 0,
      body: status === 200 ? JSON.parse(text) : undefined,
    }
  }
  return { start, request }
}

// First-use discovery only. The caller must confirm this identity before reading an item.
export async function azureIdentity(organization: string, project: string) {
  if (process.env.CI) throw new IntakeError('Interactive login is unavailable in CI')
  const login = 'Check Azure CLI installation and run az login --allow-no-subscriptions'
  const account = await run('az', ['account', 'show', '--output', 'json'], { env: cliEnvironment() })
    .catch(() => { throw new IntakeError(login) })
  if (account.code !== 0 || account.timedOut || account.stdout.truncated) throw new IntakeError(login)
  const tenant = JSON.parse(account.stdout.text).tenantId
  const profile = Profile.parse({ provider: 'ado', organization, project, tenant, principal: 'pending' })
  const cli = transport(profile, run)
  await cli.start()
  const who = await required(cli.request, '_apis/connectionData?api-version=7.1-preview.1', 'principal')
  const verified = Profile.parse({ ...profile, principal: who.authenticatedUser?.id })
  if (verified.provider !== 'ado') throw new IntakeError('Expected Azure DevOps')
  return {
    profile: verified,
    name: String(who.authenticatedUser?.providerDisplayName || who.authenticatedUser?.id),
  }
}

export async function connect(input: Profile, fixture?: Request, launch: Launcher = run): Promise<Session> {
  const p = Profile.parse(input)
  const cli = transport(p, launch)
  const send = fixture ?? cli.request
  const request: Request = async (path, query) => {
    for (let i = 0; ; i++) {
      const page = await send(path, query)
      if (page.status !== 429 || i >= 2 || (page.retry ?? 0) > 5) return page
      await sleep(Math.max((page.retry ?? 0) * 1000, 100 * 2 ** i) + Math.random() * 50)
    }
  }
  async function verify() {
    if (!fixture) await cli.start()
    const github = p.provider === 'github'
    const workload = github && p.auth !== 'cli' && p.auth.kind === 'workload'
    const who = workload
      ? (await request('graphql', 'query Viewer { viewer { id login } }')).body?.data?.viewer
      : await required(
          request,
          github ? 'user' : '_apis/connectionData?api-version=7.1-preview.1',
          'principal',
        )
    const principal = github ? who?.id : who.authenticatedUser?.id
    if (!principal || String(principal) !== p.principal) throw new IntakeError('Tracker principal mismatch')
    const scope = github
      ? (await required(request, 'repos/' + p.repository, 'repository')).id
      : who.instanceId
    if (!scope) throw new IntakeError('Missing tracker scope')
    return String(scope)
  }
  const scope = await verify()
  let refreshed = false
  return {
    scope,
    principal: p.principal,
    async request(path, query) {
      const result = await request(path, query)
      if (result.status !== 401 || refreshed || p.auth !== 'cli') return result
      refreshed = true
      if ((await verify()) !== scope) throw new IntakeError('Tracker scope changed')
      return request(path, query)
    },
  }
}

export function reason(status: number): Gap['reason'] {
  return status === 429
    ? 'throttled'
    : status === 404
      ? 'hidden'
      : [401, 403].includes(status)
        ? 'denied'
        : 'unavailable'
}

export async function required(request: Request, path: string, resource: string) {
  const page = await request(path)
  if (page.status !== 200 || !page.body) throw new ReadError(resource, reason(page.status))
  return page.body
}
