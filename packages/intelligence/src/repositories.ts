import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import {
  Repositories,
  RepositoryBindings,
  WorkspaceId,
  type RepositoryBinding,
  type RepositoryGap,
  type Revision,
} from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { redact, workspacePath } from '@tickettest/platform'

export interface RepositoryContext {
  team: string
  profile: { app: string }
  root: string
  repositories: Repositories
  hints?: readonly string[]
  revision?: 'deployed' | 'base'
  deployment?: { target: string; build: string | null }
  historyTicket?: number
  signal?: AbortSignal
  deadline?: number
}
interface File {
  path: string
  lines: string[]
  recent: boolean
}
interface Inventory {
  files: File[]
  truncated: boolean
  unsafe: boolean
}
const cache = new Map<string, { key: string; inventory: Inventory }>()
const sha = /^[0-9a-f]{40}$/
const excluded =
  /(^|\/)(\.|node_modules\/|vendor\/|build\/|coverage\/|dist\/|out\/|target\/|generated\/)|(?:secret|credential|password|private[-_]?key|storageState|\.local\.json$|\.generated\.|\.min\.|\.lock$|lock\.json$)/i
const source =
  /\.(?:[cm]?[jt]sx?|vue|svelte|py|rb|go|rs|php|cs|java|kt|swift|sql|graphql|proto|ya?ml|json|md|html|feature|txt)$/i
function safe(path: string, paths: string[]) {
  return (
    (!paths.length || paths.some((p) => path === p || path.startsWith(p + '/'))) &&
    /^[\w./@ -]+$/.test(path) &&
    !excluded.test(path) &&
    source.test(path) &&
    redact(path) === path
  )
}

function inspect(
  repository: string,
  policy: Repositories[string],
  binding: RepositoryBinding,
  scope: string,
  gaps: RepositoryGap[],
  target?: RepositoryContext['revision'],
  historyTicket?: number,
  signal?: AbortSignal,
  deadline = Infinity,
) {
  const gap = (reason: RepositoryGap['reason']) => gaps.push({ repository, reason })
  if (!isAbsolute(binding.path)) throw new Error()
  const root = realpathSync(binding.path)
  const gitDir = workspacePath(root, '.git')
  const objects = workspacePath(root, '.git/objects')
  if (existsSync(workspacePath(root, '.git/objects/info/alternates'))) throw new Error()
  const dir = mkdtempSync(join(tmpdir(), 'tickettest-git-'))
  try {
    // Keep checkout config, hooks, filters and inherited Git overrides out of object and worktree reads.
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_NO_LAZY_FETCH: '1',
      GIT_LITERAL_PATHSPECS: '1',
    }
    function git(args: string[], input?: string) {
      signal?.throwIfAborted()
      const timeout = Math.min(5000, deadline - Date.now())
      if (timeout <= 0) throw new Error('Repository deadline reached')
      const result = spawnSync('git', args, { env, cwd: dir, input, timeout, maxBuffer: 4_000_000 })
      if ((result.error as NodeJS.ErrnoException)?.code === 'ENOBUFS') gap('truncated')
      if (result.status !== 0) throw new Error('Git unavailable')
      return result.stdout
    }
    const checkout = git(['--git-dir=' + gitDir, 'rev-parse', '--verify', 'HEAD'])
      .toString()
      .trim()
    if (!sha.test(checkout)) throw new Error()
    git(['init', '--bare', '--template=', '--object-format=sha1', '.'])
    writeFileSync(join(dir, 'HEAD'), checkout + '\n')
    env.GIT_OBJECT_DIRECTORY = objects
    env.GIT_WORK_TREE = root
    env.GIT_INDEX_FILE = workspacePath(root, '.git/index')
    const paths = policy.paths ?? []
    const dirty = !!git([
      '--no-optional-locks',
      'status',
      '--porcelain',
      '--ignore-submodules=all',
      '--',
      ...paths,
    ]).length
    if (dirty) gap('dirty')
    const revision: Revision = { repository, checkout, selected: null, dirty, changed: [] }
    for (const kind of ['base', 'head', 'deployed'] as const) {
      const ref = binding[kind]
      if (!ref) continue
      try {
        if (git(['cat-file', '-t', ref]).toString().trim() !== 'commit') throw new Error()
        revision[kind] = ref
      } catch {
        gap(`missing-${kind}`)
      }
    }
    const requested = target && binding[target] ? target : 'head'
    if (binding[requested] && !revision[requested]) {
      cache.delete(scope)
      return { revision, files: [], reused: false }
    }
    const selected = (revision.selected = revision[requested] ?? checkout)
    if (revision.base) {
      revision.changed = git([
        'diff-tree',
        '-r',
        '--no-renames',
        '--name-only',
        '-z',
        revision.base,
        selected,
        '--',
        ...paths,
      ])
        .toString()
        .split('\0')
        .filter((p) => safe(p, paths))
    }
    if (historyTicket && Number.isSafeInteger(historyTicket)) {
      try {
        // Ticket mentions are leads only. Keep commit messages out of stored evidence.
        const recent = git(['log', '-50', '--format=%H%x00%s', selected, '--', ...paths]).toString()
        const mention = new RegExp('(?:#|AB#|[A-Z]+-)' + historyTicket + '\\b', 'i')
        revision.candidates = recent
          .split('\n')
          .filter((line) => sha.test(line.slice(0, 40)) && mention.test(line.slice(41)))
          .map((line) => line.slice(0, 40))
      } catch {
        gap('history-unavailable')
      }
    }
    const tree = git(['ls-tree', '-rlz', selected, '--', ...paths])
    const changed = new Set(revision.changed)
    const key = digest(
      JSON.stringify([policy, root, binding.path, selected, revision.base, binding.share, digest(tree)]),
    )
    const hit = cache.get(scope)
    const reused = hit?.key === key
    let inventory = reused ? hit.inventory : undefined
    if (!inventory) {
      inventory = { files: [], truncated: false, unsafe: false }
      const recent = new Set(
        git(['log', '-5', '--format=', '--name-only', '-z', '--no-renames', selected, '--', ...paths])
          .toString()
          .split('\0')
          .map((s) => s.trim()),
      )
      const blobs: { path: string; oid: string; size: number }[] = []
      let bytes = 0
      const entries = tree.toString().split('\0')
      const priority = (entry: string) => Number(changed.has(entry.split('\t')[1]!))
      if (changed.size) entries.sort((a, b) => priority(b) - priority(a))
      for (const entry of entries) {
        if (!entry) continue
        const [meta, path] = entry.split('\t')
        const [mode, , oid, length] = meta!.split(/ +/)
        if (!path || !oid || !sha.test(oid) || !/^100(644|755)$/.test(mode!)) {
          inventory.unsafe = true
          continue
        }
        if (!safe(path, paths)) continue
        const size = Number(length)
        if (!Number.isSafeInteger(size) || size < 0) throw new Error()
        if (size > 128000 || bytes + size > 2_000_000 || blobs.length >= 500) {
          inventory.truncated = true
          continue
        }
        bytes += size
        blobs.push({ path, oid, size })
      }
      const data = git(['cat-file', '--batch'], blobs.map((b) => b.oid + '\n').join(''))
      let offset = 0
      for (const { path, oid, size } of blobs) {
        const header = data.indexOf(10, offset)
        if (data.toString('ascii', offset, header) !== oid + ' blob ' + size) throw new Error()
        const body = data.subarray(header + 1, header + 1 + size)
        offset = header + size + 2
        if (body.includes(0)) continue
        const raw = body.toString()
        if (
          raw.includes('\ufffd') ||
          /-----BEGIN .*PRIVATE KEY|@generated|automatically generated/i.test(raw)
        )
          continue
        const rows = raw.split(/\r?\n/)
        if (rows.length > 10000 || rows.some((line) => line.length > 8000)) inventory.truncated = true
        const lines = rows
          .slice(0, 10000)
          .map((line) =>
            line.length > 8000 ||
            line.includes(root) ||
            line.includes(binding.path) ||
            /(?:password|secret|token|api[_-]?key|authorization|cookie|AKIA[A-Z0-9]{16})/i.test(line) ||
            redact(line) !== line
              ? ''
              : line,
          )
        inventory.files.push({ path, lines, recent: recent.has(path) })
      }
      if (cache.size >= 32) cache.delete(cache.keys().next().value!)
      cache.set(scope, { key, inventory })
    }
    const included = new Set(inventory.files.map((f) => f.path))
    revision.changed = revision.changed.filter((path) => included.has(path))
    if (inventory.truncated) gap('truncated')
    if (inventory.unsafe) gap('unsafe')
    return { revision, files: inventory.files, reused, key }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// A resolver pass can search one pinned inventory repeatedly. Dispatch always captures a fresh one.
const captured = Symbol('inventory')
export function captureInventory(context: RepositoryContext) {
  const current = readInventory(context)
  const key = digest(
    JSON.stringify([
      context.repositories,
      context.hints,
      current.gaps,
      current.results.map((r) => [r.revision, r.key, r.share]),
    ]),
  )
  return { current, key, pinned: { ...context, [captured]: current } }
}

export function inventory(context: RepositoryContext & { [captured]?: ReturnType<typeof readInventory> }) {
  const current = context[captured]
  return current ? { results: current.results, gaps: [...current.gaps] } : readInventory(context)
}

function readInventory(context: RepositoryContext) {
  const repositories = Repositories.parse(context.repositories)
  const gaps: RepositoryGap[] = []
  const results = []
  if (!Object.keys(repositories).length) return { results: [], gaps }
  const file = workspacePath(context.root, 'testing/repositories.local.json')
  const bindings = existsSync(file)
    ? RepositoryBindings.parse(JSON.parse(readFileSync(file, 'utf8'))).repositories
    : {}
  for (const [repository, policy] of Object.entries(repositories)) {
    context.signal?.throwIfAborted()
    if (context.deadline !== undefined && Date.now() >= context.deadline) break
    const scope = JSON.stringify([
      WorkspaceId.parse(context.team),
      WorkspaceId.parse(context.profile.app),
      realpathSync(context.root),
      repository,
      context.revision,
    ])
    try {
      if (!Object.hasOwn(bindings, repository)) throw new Error()
      const binding = bindings[repository]!
      if (context.deployment) {
        const { target, build } = context.deployment
        const matches = binding.deployments?.filter((d) => d.target === target && d.build === build) ?? []
        // A legacy pin has no environment or build identity.
        binding.deployed = matches.length === 1 ? matches[0]!.commit : undefined
        if (!binding.deployed && context.revision === 'deployed')
          gaps.push({
            repository,
            reason: !build ? 'unknown-build' : matches.length ? 'ambiguous-build' : 'unmapped-build',
          })
      }
      const result = inspect(
        repository,
        policy,
        binding,
        scope,
        gaps,
        context.revision,
        context.historyTicket,
        context.signal,
        context.deadline,
      )
      results.push({ ...result, share: binding.share, role: policy.role })
    } catch {
      context.signal?.throwIfAborted()
      if (context.deadline !== undefined && Date.now() >= context.deadline) break
      cache.delete(scope)
      gaps.push({ repository, reason: 'denied' })
    }
  }
  return { results, gaps }
}
