import { redact } from '@tickettest/platform'
import type { CleanupReceipt, TargetLease } from '@tickettest/contracts'
import type { Binding, inventory } from '@tickettest/discovery'
import type { ApplicationTarget } from '@tickettest/targets'

type Inventory = ReturnType<typeof inventory>
type Seed = Inventory['seeds'][number]
type Access = Pick<Seed, 'state' | 'view' | 'edit' | 'locks' | 'cleanup'>
export interface Scenario extends Binding {
  // Allowed starting states in workflow order, earliest first.
  states: string[]
  view: string[]
  edit: string[]
  project: string
  run: string
}
type RecordHandle = { lease: TargetLease; id: string }
interface Setup {
  target: ApplicationTarget
  hints: Pick<Inventory, 'binding' | 'seeds'>
  fallback?: (Omit<Seed, 'file'> & { via: 'ui' | 'api' })[]
  inspect: (record: RecordHandle) => Promise<Access>
}

function missing(plan: Scenario, actual: Access) {
  if (!actual.cleanup.trim()) return 'owned cleanup'
  for (const screen of plan.edit)
    if (!actual.edit.includes(screen) || actual.locks.includes(screen)) return 'edit ' + screen
  for (const screen of plan.view) if (!actual.view.includes(screen)) return 'view ' + screen
}

// One invocation owns one journey, including every step depending on an earlier edit.
export async function withSeed<T>(
  plan: Scenario,
  setup: Setup,
  execute: (record: RecordHandle) => Promise<T>,
) {
  const { target, hints, inspect } = setup
  const { app, role, suite } = hints.binding
  if (target.app !== app || plan.app !== app || plan.role !== role || plan.suite !== suite)
    throw new Error('Seed scope mismatch')
  const receipts: CleanupReceipt[] = []
  const gaps: string[] = []
  const rank = (seed: Access) => plan.states.indexOf(seed.state)
  const latest = (a: Access, b: Access) => rank(b) - rank(a)
  const seeds = [...hints.seeds].sort(latest)
  let attempt = 0
  for (const seed of [...seeds, ...[...(setup.fallback ?? [])].sort(latest)]) {
    if (rank(seed) < 0) continue
    const reason = missing(plan, seed)
    if (reason) {
      gaps.push(seed.state + ' requires ' + reason)
      continue
    }
    let step = 'target verification'
    function diagnostic(error: unknown) {
      const detail =
        error instanceof Error
          ? redact(error.message)
              .split(/[\r\n]/)[0]
              ?.slice(0, 240)
          : undefined
      return [seed.helper, seed.state, step, 'failed', detail].filter(Boolean).join(' ')
    }
    const data = { role, projects: [plan.project], capabilities: [seed.helper], records: [seed.helper] }
    try {
      await target.verify(data)
    } catch (e) {
      gaps.push(diagnostic(e))
      continue
    }
    const lease = target.lease(plan.run, 0, ++attempt, role)
    try {
      let record: RecordHandle
      try {
        step = 'provisioning'
        const handles = await target.provision(data, lease)
        const id = handles.records[0]
        if (!id) throw new Error('Missing owned record')
        record = { lease, id }
        step = 'permission and state inspection'
        const actual = await inspect(record)
        step = 'session verification'
        await target.verifySession(lease, target.activeSession(lease).state)
        step = 'access validation'
        const gap =
          actual.state !== seed.state
            ? 'state ' + seed.state
            : actual.cleanup !== seed.cleanup
              ? 'cleanup ' + seed.cleanup
              : missing(plan, actual)
        if (gap) {
          gaps.push(seed.helper + ' requires ' + gap)
          continue
        }
      } catch (error) {
        gaps.push(diagnostic(error))
        continue
      }
      // Never retry a failed scenario as a setup fallback.
      try {
        return { value: await execute(record), receipts, gaps }
      } catch (error) {
        throw Object.assign(new Error('Scenario failed', { cause: error }), { receipts })
      }
    } finally {
      const receipt = await target.release(lease)
      receipts.push(receipt)
      if (!receipt.clean) throw new Error('Cleanup incomplete for ' + lease.id, { cause: receipts })
    }
  }
  if (!gaps.length) gaps.push('No approved seed for ' + plan.states.join(', ') + ' with role ' + role)
  return { receipts, gaps }
}
