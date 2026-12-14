import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { Attempt, ImmutableBundle, Inventory, Matrix, RunReport, TargetRef, type Runner } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'
import { disposable, launch } from './isolation.js'
export { capabilities } from './isolation.js'

const ignored = new Set(['.git', 'node_modules', '.tickettest', 'test-results', 'playwright-report'])
export function pinLocal(root: string): ImmutableBundle {
  root = realpathSync(root)
  const hash = createHash('sha256')
  function visit(dir: string) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory() && ignored.has(entry.name)) continue
      const path = dir + entry.name
      if (entry.isDirectory()) visit(path + '/')
      else if (entry.isFile()) {
        const digest = createHash('sha256').update(readFileSync(join(root, path))).digest('hex')
        hash.update(JSON.stringify([path, digest]))
      } else throw new Error('Unsupported bundle entry')
    }
  }
  visit('')
  return { root, digest: hash.digest('hex'), trust: 'trusted-local' }
}

const Event = z.union([
  z.strictObject({ begin: z.array(Inventory) }),
  z.strictObject({ attempt: Attempt, videos: z.array(z.strictObject({ path: z.string(), digest: z.string() })) }),
  z.strictObject({ error: z.string().min(1) }),
  z.strictObject({ end: z.enum(['passed', 'failed', 'timedout', 'interrupted']) }),
])

export interface Capture {
  authorizedSynthetic: true
  retain(video: Buffer): void
}

// Consume completed records even when a worker never wrote its final event.
function collect(file: string, report: RunReport, listing: boolean, capture?: Capture) {
  let inventory: Inventory[] | undefined
  let end: string | undefined
  try {
    const lines = readFileSync(file, 'utf8').split('\n')
    const tail = lines.pop()
    for (const line of lines) {
      const event = Event.parse(JSON.parse(line))
      if (end) throw new Error()
      if ('error' in event) report.errors.push(event.error)
      else if ('begin' in event && !inventory) inventory = event.begin
      else if ('attempt' in event && inventory && !listing) {
        report.attempts.push(event.attempt)
        if (capture?.authorizedSynthetic === true) {
          if (!event.videos.length) report.errors.push('Missing video')
          for (const video of event.videos) {
            try {
              const path = workspacePath(dirname(file), video.path)
              const stat = statSync(path)
              if (!stat.isFile() || !stat.size || stat.nlink !== 1) throw new Error()
              const bytes = readFileSync(path)
              if (createHash('sha256').update(bytes).digest('hex') !== video.digest) throw new Error()
              capture.retain(bytes)
            } catch { report.errors.push('Video retention failed') }
          }
        }
      }
      else if ('end' in event) end = event.end
      else throw new Error()
    }
    if (tail || !inventory || !end) throw new Error()
  } catch {
    report.errors.push('Missing or malformed Playwright report')
  }
  return { inventory: inventory ?? [], end }
}

function keys(items: Inventory[]) {
  return items.map(({ path, project, id, browser }) => JSON.stringify([path, project, id, browser])).sort()
}

export function qualified(attempt: Attempt) {
  const { status, assertion, errors, retry, expectedStatus } = attempt
  return retry === 0 && expectedStatus === 'passed' &&
    ((status === 'passed' && !errors.length) || (status === 'failed' && !!assertion && errors.length > 0))
}

function reconcile(report: RunReport, inventory: Inventory[], end: string | undefined, code: number | null | string) {
  const expected = keys(report.expected)
  if (!isDeepStrictEqual(keys(inventory), expected))
    report.errors.push('Execution inventory differs from listing')
  if (!isDeepStrictEqual(keys(report.attempts), expected))
    report.errors.push('Missing, duplicate or unexpected attempts')
  let failed = false
  for (const attempt of report.attempts) {
    const { status } = attempt
    if (!qualified(attempt))
      report.errors.push(`Unqualified result for ${attempt.project}/${attempt.id} (${status})`)
    if (status === 'failed') failed = true
  }
  if (end !== (failed ? 'failed' : 'passed') || code !== (failed ? 1 : 0))
    report.errors.push('Playwright completion disagrees with attempts')
  if (!report.errors.length) report.verdict = failed ? 'failed' : 'passed'
}

export type PrepareSession = (file: string) => Promise<number>

export class PlaywrightRunner implements Runner {
  constructor(private prepareSession?: PrepareSession, private signal?: AbortSignal, private capture?: Capture) {}

  async list(bundle: ImmutableBundle, target: TargetRef, matrix: Matrix) {
    const report = await this.execute(bundle, target, matrix, true)
    if (report.errors.length) throw new Error(report.errors.join('\n'))
    return report.expected
  }

  run(bundle: ImmutableBundle, target: TargetRef, matrix: Matrix) {
    return this.execute(bundle, target, matrix, false)
  }

  private async execute(bundle: ImmutableBundle, target: TargetRef, matrix: Matrix, listOnly: boolean): Promise<RunReport> {
    bundle = ImmutableBundle.parse(bundle)
    const report: RunReport = {
      version: 1, digest: bundle.digest, target: TargetRef.parse(target), matrix: Matrix.parse(matrix),
      expected: [], attempts: [], errors: [], verdict: 'incomplete',
    }
    const { root, trust, digest } = bundle
    const { paths, projects, timeoutMs } = report.matrix
    if (trust !== 'trusted-local') {
      report.errors.push('Verified isolation unavailable')
      return report
    }
    let stage = 'Resolving suite inputs and local @playwright/test'
    try {
      await disposable(trust, async dir => {
        const require = createRequire(join(realpathSync(root), 'package.json'))
        const cli = require.resolve('@playwright/test/cli')
        if (!cli.startsWith(join(realpathSync(root), 'node_modules') + sep)) throw new Error()
        report.playwright = require('@playwright/test/package.json').version
        const filters = paths.map(path => {
          const file = workspacePath(root, path)
          if (path.split('/').some(part => ignored.has(part)) || !statSync(file).isFile()) throw new Error()
          return '^' + file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'
        })
        const args = [cli, 'test', '--forbid-only', '--retries=0', '--output', join(dir, 'output'),
          '--reporter', fileURLToPath(new URL('./reporter.js', import.meta.url)),
          ...(this.prepareSession ? ['--workers=1'] : []),
          ...projects.map(p => '--project=' + p), ...filters]
        const deadline = Date.now() + timeoutMs
        for (const listing of [true, false]) {
          stage = listing ? 'Listing' : 'Execution'
          const file = join(dir, listing ? 'list.jsonl' : 'run.jsonl')
          if (pinLocal(root).digest !== digest) {
            report.errors.push('Bundle digest mismatch')
            return
          }
          this.signal?.throwIfAborted()
          let session: string | undefined
          let until = deadline
          if (!listing && this.prepareSession) {
            stage = 'Session provisioning'
            session = join(dir, 'session.json')
            until = Math.min(deadline, await this.prepareSession(session))
            if (until <= Date.now() || pinLocal(root).digest !== digest) throw new Error()
            stage = 'Execution'
          }
          const code = await launch(root, listing ? [...args, '--list'] : args, file,
            Math.max(1, until - Date.now()), report.target.url, session, this.signal)
          const { inventory, end } = collect(file, report, listing, this.capture)
          if (code === 'cancelled') report.errors.push(stage + ' cancelled')
          if (code === 'timeout') report.errors.push(stage + ' timed out')
          if (listing) {
            report.expected = inventory
            if (code !== 0 || end !== 'passed') report.errors.push('Listing failed')
            if (!inventory.length || new Set(keys(inventory)).size !== inventory.length ||
                paths.some(p => !inventory.some(i => i.path === p)) ||
                projects.some(p => !inventory.some(i => i.project === p)) ||
                inventory.some(i => !paths.includes(i.path) || (projects.length && !projects.includes(i.project))))
              report.errors.push('Empty, duplicate or unexpected selection')
            if (report.errors.length || listOnly) return
          } else {
            if (pinLocal(root).digest !== digest) report.errors.push('Bundle changed during execution')
            reconcile(report, inventory, end, code)
          }
        }
        stage = 'Cleanup'
      })
    } catch {
      report.errors.push(stage + ' failed')
      report.verdict = 'incomplete'
    }
    return RunReport.parse(report)
  }
}
