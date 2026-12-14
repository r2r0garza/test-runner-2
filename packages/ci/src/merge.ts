import { readFileSync } from 'node:fs'
import { RunReport, type Inventory } from '@tickettest/contracts'
import { Artifacts } from '@tickettest/core'
import { workspacePath } from '@tickettest/platform'
import { qualified } from '@tickettest/runner'
import { byId, hash, verify, type Manifest } from './manifest.js'
import type { Receipt } from './queue.js'

function inventory(tests: Inventory[]) {
  return hash([...tests].sort(byId).map(({ id, project, path, browser }) => [id, project, path, browser]))
}

export function merge(root: string, m: Manifest, input: Receipt[]) {
  verify(m)
  const reports = [...input].sort((a, b) => a.index - b.index)
  if (reports.length !== m.shards.length ||
      readFileSync(workspacePath(root, m.id + '.accepted'), 'utf8') !== hash(reports))
    throw new Error('Missing, altered or unaccepted reports')
  const store = new Artifacts(root)
  const p = m.plan
  const attempts = reports.flatMap(({ evidence, attempts, verdict, ...lease }, index) => {
    const shard = m.shards[index]!
    const raw = JSON.parse(store.read(evidence).toString())
    const r = RunReport.parse(raw.report)
    const expected = inventory(shard.expected)
    const failed = r.attempts.some(t => t.status === 'failed')
    if (lease.index !== index || lease.team !== p.team || lease.app !== p.app ||
        lease.manifest !== m.id || hash(lease) !== hash(raw.lease) ||
        r.digest !== p.suite || r.target.build !== p.build ||
        hash(r.matrix.projects) !== hash(shard.project ? [shard.project] : []) ||
        hash([...r.matrix.paths].sort()) !== hash([...new Set(shard.expected.map(t => t.path))].sort()) ||
        inventory(r.expected) !== expected || inventory(r.attempts) !== expected ||
        r.errors.length || r.attempts.some(t => !qualified(t)) ||
        verdict !== r.verdict || verdict !== (failed ? 'failed' : 'passed'))
      throw new Error('Incomplete or conflicting shard ' + index)
    return attempts
  }).sort(byId)
  const defects = new Set(p.known)
  const impacted = new Set(m.impacted)
  const known = attempts.filter(t => defects.has(t.id))
  const failures = attempts.filter(t => !defects.has(t.id) && t.status === 'failed')
  const misses = failures.filter(t => !impacted.has(t.id)).map(t => t.id)
  return { verdict: failures.length ? 'failed' : 'passed', attempts, known, misses,
    expanded: [...new Set([...m.impacted, ...misses])].sort() }
}
