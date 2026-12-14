import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { pinLocal, PlaywrightRunner } from '@tickettest/runner'
import { workspacePath } from '@tickettest/platform'
import { globSync, statSync, readFileSync } from 'node:fs'
import { digest } from '@tickettest/core'
import { SpecPath } from '@tickettest/contracts'
import { impact } from '@tickettest/maintenance'
import { read } from './checkpoint.js'
import { Stop, type Result } from './output.js'
import { ApplicationTarget, loadProfile, match, type TeamTarget } from '@tickettest/targets'

export async function replay(
  root: string,
  args: string[],
  dry: boolean,
  context?: TeamTarget,
): Promise<Result> {
  const { values, positionals: paths } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      project: { type: 'string', multiple: true },
      against: { type: 'string' },
      role: { type: 'string' },
      record: { type: 'string', multiple: true },
      ticket: { type: 'string' },
      tag: { type: 'string' },
      impacted: { type: 'string', multiple: true },
    },
  })
  if (
    (context && !values.against) ||
    [paths.length, values.ticket, values.tag, values.impacted].filter(Boolean).length > 1
  )
    throw new Error()
  const gaps: string[] = []
  if (values.ticket) {
    const index = read(workspacePath(root, '.tickettest/promotion/' + digest(values.ticket) + '.json'))
    if (!index?.paths?.length || index.ticket !== values.ticket)
      throw new Stop('blocked', 'No retained test. Request fresh verification')
    paths.push(...SpecPath.array().parse(index.paths))
  } else if (values.tag) {
    const tags = read(workspacePath(root, 'testing/tags.json'))
    if (!tags || !Object.hasOwn(tags, values.tag)) throw new Error()
    paths.push(...SpecPath.array().parse(tags[values.tag]))
  } else if (!paths.length) {
    const specs = globSync('tests/**/*.spec.{ts,js,mts,mjs,cts,cjs}', { cwd: root }).map((p) =>
      p.replaceAll('\\', '/'),
    )
    if (values.impacted) {
      const files = new Map(
        globSync('{tests,support}/**/*.{ts,js,mts,mjs,cts,cjs}', { cwd: root })
          .map((p) => p.replaceAll('\\', '/'))
          .map((p) => [p, readFileSync(workspacePath(root, p), 'utf8')]),
      )
      const selection = impact({ files, specs }, [], { files: values.impacted, claims: [] })
      paths.push(...selection.tests.map((t) => t.path))
      gaps.push(...selection.gaps)
    } else paths.push(...specs)
  }
  if (!paths.length) throw new Stop('blocked', 'Empty test selection')
  if (paths.some((p) => !statSync(workspacePath(root, p)).isFile())) throw new Error()
  if (values.against !== undefined) {
    const profile = context?.profile ?? loadProfile(root)
    if (!Object.hasOwn(profile.targets, values.against)) throw new Error()
    match(profile, profile.targets[values.against]!, {
      projects: values.project,
      role: values.role,
      records: values.record,
    })
  } else if (values.role || values.record) throw new Error()
  if (dry)
    return { status: 'success', paths, target: values.against, records: values.record, model: null, gaps }
  const report = await execute(root, paths, values, context)
  const { verdict, digest: bundleDigest, playwright, attempts, errors } = report
  return {
    status:
      verdict === 'incomplete'
        ? 'infrastructure'
        : gaps.length
          ? 'blocked'
          : verdict === 'failed'
            ? 'failed'
            : 'success',
    verdict,
    digest: bundleDigest,
    playwright,
    build: report.target.build,
    errors: errors.length,
    gaps,
    attempts: attempts.map(({ path, project, id, status }) => ({ path, project, id, status })),
  }
}

async function execute(
  root: string,
  paths: string[],
  values: { project?: string[]; against?: string; role?: string; record?: string[] },
  context?: TeamTarget,
) {
  const bundle = pinLocal(root)
  const matrix = { paths, projects: values.project ?? [], timeoutMs: 60000 }
  if (values.against === undefined) {
    if (values.role || values.record) throw new Error()
    return new PlaywrightRunner().run(bundle, { build: null }, matrix)
  }
  const target = new ApplicationTarget(root, values.against, undefined, context)
  const plan = { projects: matrix.projects, role: values.role, records: values.record }
  const { url, build, projects } = await target.verify(plan).catch(() => {
    throw new Stop('infrastructure', 'Check deployment and target controls')
  })
  const lease = target.lease(randomUUID(), 0, 1, plan.role)
  const controller = new AbortController()
  const cancel = () => controller.abort()
  let provisioned = false
  const runner = new PlaywrightRunner(
    plan.role
      ? async (path) => {
          try {
            await target.provision(plan, lease, controller.signal)
            provisioned = true
            return target.writeSession(lease, path)
          } catch (error) {
            console.error(
              error instanceof Error && error.message.startsWith('Cleanup incomplete for ')
                ? 'Cleanup incomplete for ' + lease.id
                : 'Check account availability and reauthenticate',
            )
            throw error
          }
        }
      : undefined,
    controller.signal,
  )
  process.on('SIGINT', cancel)
  process.on('SIGTERM', cancel)
  let report
  try {
    report = await runner.run(bundle, { url, build }, { ...matrix, projects })
  } finally {
    try {
      if (provisioned) {
        const receipt = await target.release(lease).catch(() => undefined)
        if (!receipt?.clean) {
          console.error('Cleanup incomplete for ' + lease.id)
          if (report) {
            report.verdict = 'incomplete'
            report.errors.push('Cleanup incomplete')
          }
        }
      }
    } finally {
      process.off('SIGINT', cancel)
      process.off('SIGTERM', cancel)
    }
  }
  return report
}
