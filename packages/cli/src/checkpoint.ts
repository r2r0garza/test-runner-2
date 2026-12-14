import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  ArtifactRef,
  CandidateBundle,
  EvidencePacket,
  Investigation,
  type Snapshot,
} from '@tickettest/contracts'
import { digest, type Journal } from '@tickettest/core'
import { verifyContract, type resolveEvidence } from '@tickettest/intelligence'
import { workspacePath, atomicWrite } from '@tickettest/platform'
import { latest } from '@tickettest/trackers'
import { Stop, type Status } from './output.js'
import type { AppContext } from './workspace.js'

export const hash = (value: unknown) => digest(JSON.stringify(value))
export function read(file: string) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
}
export function save(file: string, data: string) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  atomicWrite(file, data)
}

export function ticket(journal: Journal, id: string) {
  const row = journal.db.prepare('SELECT canonical FROM tickets WHERE id=? OR canonical=?').get(id, id)
  if (!row) throw new Stop('blocked', 'Import this ticket in the selected app first')
  const { snapshot } = latest(journal, String(row.canonical))
  if (!snapshot) throw new Stop('blocked', 'Refresh the unreadable ticket before continuing')
  return snapshot
}

type Resolution = Awaited<ReturnType<typeof resolveEvidence>>
export type Checkpoint = Pick<
  Resolution,
  'analysis' | 'contract' | 'investigations' | 'elapsedMs' | 'summary' | 'policy'
> & {
  app: string
  config: string
  role?: string
  files?: { path: string; before: string | null; after: string }[]
  target?: string
  hints: string[]
  refresh: string[]
  base?: string
  candidate?: CandidateBundle
  ref?: ArtifactRef
  host?: string
}

export function checkpoint(context: AppContext, snapshot: Snapshot) {
  const { root, profile } = context
  const key = digest(snapshot.ref.canonical)
  const file = workspacePath(root, '.tickettest/reviews/' + key + '/state.json')
  const approved = read(workspacePath(root, 'testing/contracts/' + key + '.json'))
  const previous = approved === undefined ? undefined : verifyContract(approved)
  const data = read(file)
  const state: Checkpoint | undefined =
    data?.contract?.revision === snapshot.revision &&
    data.app === profile.app &&
    data.contract.ticket === snapshot.ref.canonical
      ? data
      : undefined
  if (state) {
    state.contract = verifyContract(state.contract)
    state.investigations = Investigation.array().parse(state.investigations)
    if (state.candidate) state.candidate = CandidateBundle.parse(state.candidate)
    if (state.ref) state.ref = ArtifactRef.parse(state.ref)
  }
  return { file, previous, state, key }
}

export function packetFor(state: Checkpoint, store: import('@tickettest/core').Artifacts) {
  if (!state.ref) return
  const packet = EvidencePacket.parse(JSON.parse(store.read(state.ref).toString()))
  if (
    packet.ticket !== state.contract.ticket ||
    packet.plan.source !== state.contract.revision ||
    packet.plan.candidate !== state.candidate?.digest ||
    state.candidate.contract !== state.contract.digest ||
    packet.plan.deployment.app !== state.app ||
    packet.plan.deployment.environment !== state.target
  )
    throw new Stop('blocked', 'Stale evidence. Request fresh verification')
  return packet
}

export function verdict(packet: EvidencePacket): Status {
  if (packet.runs.some((r) => !r.control || !r.cleanup || !r.report || r.report.errors.length))
    return 'infrastructure'
  if (packet.blocked.length) return 'blocked'
  if (packet.comparison === 'unstable') return 'unstable'
  if (packet.incomplete) return 'blocked'
  return packet.verdict === 'passed' ? 'success' : 'failed'
}
