import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { pinLocal, PlaywrightRunner } from '@tickettest/runner'
import { workspacePath } from '@tickettest/platform'
import { globSync, statSync } from 'node:fs'
import { ApplicationTarget, type TeamTarget } from '@tickettest/targets'

export async function replay(root: string, args: string[], context?: TeamTarget) {
  const { values, positionals: paths } = parseArgs({ args, allowPositionals: true, options: {
    project: { type: 'string', multiple: true }, against: { type: 'string' },
    role: { type: 'string' }, record: { type: 'string', multiple: true },
  } })
  if (context && !paths.length && values.against) {
    paths.push(...globSync('tests/**/*.spec.{ts,js,mts,mjs,cts,cjs}', { cwd: root }).map(p => p.replaceAll('\\','/')))
  }
  if (context && (!values.against || !paths.length ||
      paths.some(p => !statSync(workspacePath(root, p)).isFile()))) throw new Error('Select target and specs')
  const bundle = pinLocal(root)
  const matrix = { paths, projects: values.project ?? [], timeoutMs: 60000 }
  if (values.against === undefined) {
    if (values.role || values.record) throw new Error()
    return new PlaywrightRunner().run(bundle, { build: null }, matrix)
  }
  const target = new ApplicationTarget(root, values.against, undefined, context)
  const plan = { projects: matrix.projects, role: values.role, records: values.record }
  const { url, build, projects } = await target.verify(plan)
  const lease = target.lease(randomUUID(), 0, 1, plan.role)
  const controller = new AbortController()
  const cancel = () => controller.abort()
  let provisioned = false
  const runner = new PlaywrightRunner(plan.role ? async path => {
    try {
      await target.provision(plan, lease, controller.signal)
      provisioned = true
      return target.writeSession(lease, path)
    } catch (error) {
      console.error(error instanceof Error && error.message.startsWith('Cleanup incomplete for ')
        ? 'Cleanup incomplete for ' + lease.id : 'Check account availability and reauthenticate')
      throw error
    }
  } : undefined, controller.signal)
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
