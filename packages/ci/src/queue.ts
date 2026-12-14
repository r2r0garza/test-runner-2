import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { Digest, RunReport, WorkspaceId } from '@tickettest/contracts'
import { Artifacts } from '@tickettest/core'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import { hash, verify, type Manifest, type Shard } from './manifest.js'

const Ownership = z.strictObject({
  team: WorkspaceId, app: WorkspaceId, manifest: Digest, index: z.int().nonnegative(),
  role: WorkspaceId, slot: WorkspaceId, namespace: z.uuid(),
})
export type Ownership = z.infer<typeof Ownership>
export interface Host {
  run(shard: Shard, lease: Ownership, signal: AbortSignal): Promise<{ lease: Ownership; report: RunReport }>
  // Confirm the old worker has stopped and all owned records are gone.
  reconcile(lease: Ownership): Promise<boolean>
}

export async function dispatch(root: string, m: Manifest, host: Host, signal: AbortSignal) {
  verify(m)
  const db = new DatabaseSync(workspacePath(root, 'lock.sqlite'))
  try {
    db.exec('BEGIN IMMEDIATE')
    const accepted = workspacePath(root, m.id + '.accepted')
    atomicWrite(accepted, 'pending')
    const reports = await schedule(root, structuredClone(m), host, signal)
    signal.throwIfAborted()
    verify(m)
    atomicWrite(accepted, hash(reports))
    return reports
  } finally {
    db.close()
  }
}

async function schedule(root: string, m: Manifest, host: Host, signal: AbortSignal) {
  const { team, app, role, slots } = m.plan
  const store = new Artifacts(root)
  const stop = new AbortController()
  const cancel = AbortSignal.any([signal, stop.signal])
  let next = 0
  const reports: ReturnType<typeof receipt>[] = []
  function receipt(lease: Ownership, report: RunReport) {
    const evidence = store.put(Buffer.from(JSON.stringify({ lease, report })))
    return { ...lease, evidence, verdict: report.verdict,
      attempts: report.attempts.map(({ id, status, durationMs }) => ({ id, status, durationMs })) }
  }
  async function release(file: string, lease: Ownership) {
    if (lease.team !== team || lease.app !== app || file !== workspacePath(root, 'lease-' + hash(lease.slot)) ||
        !await host.reconcile(lease) || readFileSync(file, 'utf8') !== JSON.stringify(lease))
      throw new Error('Unresolved fixture lease')
    unlinkSync(file)
  }
  for (const name of readdirSync(root).filter(name => name.startsWith('lease-'))) {
    const file = workspacePath(root, name)
    await release(file, Ownership.parse(JSON.parse(readFileSync(file, 'utf8'))))
  }
  async function worker(slot: string) {
    const file = workspacePath(root, 'lease-' + hash(slot))
    while (next < m.shards.length) {
      cancel.throwIfAborted()
      const shard = m.shards[next++]!
      const lease = Object.freeze({ team, app, manifest: m.id, index: shard.index, role, slot, namespace: randomUUID() })
      writeFileSync(file, JSON.stringify(lease), { flag: 'wx', mode: 0o600, flush: true })
      try {
        const result = await host.run(structuredClone(shard), lease, cancel)
        cancel.throwIfAborted()
        if (hash(Ownership.parse(result.lease)) !== hash(lease)) throw new Error('Stale worker')
        reports.push(receipt(lease, RunReport.parse(result.report)))
      } finally {
        await release(file, lease)
      }
    }
  }
  const results = await Promise.allSettled(slots.slice(0, m.limit).map(slot =>
    worker(slot).catch(error => { stop.abort(error); throw error })))
  const failure = results.find(r => r.status === 'rejected')
  if (failure) throw failure.reason
  reports.sort((a, b) => a.index - b.index)
  return reports
}
export type Receipt = Awaited<ReturnType<typeof dispatch>>[number]
