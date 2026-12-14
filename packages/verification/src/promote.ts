import { randomUUID } from 'node:crypto'
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual as equal } from 'node:util'
import { context, verifyCandidate, type Job } from '@tickettest/authoring'
import {
  EvidencePacket,
  ReviewDecision,
  RunReport,
  SpecPath,
  HelperProposal,
  Digest,
  type ArtifactRef,
  type CandidateBundle,
  type Deployment,
  type ImmutableBundle,
  type Matrix,
} from '@tickettest/contracts'
import { Artifacts, digest } from '@tickettest/core'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import { pinLocal } from '@tickettest/runner'

export interface PromotionHost {
  current(): Promise<{ source: string; deployment: Deployment; permitted: boolean }>
  replay(
    bundle: ImmutableBundle,
    matrix: Matrix,
    target: Deployment,
  ): Promise<{
    report: RunReport
    cleanup: string
    control: boolean
  }>
}

interface Entry {
  path: string
  before: string | null
  after: string
}
const hash = (file: string) => (existsSync(file) ? digest(readFileSync(file)) : null)

// Serialize the whole suite, including overlapping helper callers. A crash releases the SQLite lock.
async function locked<T>(root: string, action: (dir: string) => Promise<T>) {
  const dir = workspacePath(root, '.tickettest/promotion')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(workspacePath(dir, 'lock.sqlite'))
  try {
    db.exec('BEGIN IMMEDIATE')
    return await action(dir)
  } finally {
    db.close()
  }
}

function reconcile(root: string, dir: string) {
  const pending = workspacePath(dir, 'pending')
  const journal = workspacePath(dir, 'pending/journal.json')
  const conflicts: string[] = []
  if (existsSync(journal)) {
    const { entries, ticket, id }: { entries: Entry[]; ticket: string; id: string } = JSON.parse(
      readFileSync(journal, 'utf8'),
    )
    for (const entry of entries) {
      SpecPath.or(HelperProposal.shape.path).parse(entry.path)
      Digest.nullable().parse(entry.before)
      Digest.parse(entry.after)
    }
    const index = workspacePath(dir, digest(ticket) + '.json')
    if (!existsSync(index) || JSON.parse(readFileSync(index, 'utf8')).id !== id) {
      for (const [i, entry] of entries.entries()) {
        const file = workspacePath(root, entry.path)
        const backup = workspacePath(pending, i + '.old')
        const staged = workspacePath(pending, i + '.new')
        const current = hash(file)
        if (current === entry.before && !existsSync(backup)) continue
        if (
          current === entry.after &&
          existsSync(staged) &&
          statSync(file, { bigint: true }).ino === statSync(staged, { bigint: true }).ino
        ) {
          const removed = workspacePath(pending, i + '.removed')
          renameSync(file, removed)
          if (hash(removed) !== entry.after) linkSync(removed, file)
        }
        if (!existsSync(file) && existsSync(backup)) linkSync(backup, file)
        if (hash(file) !== entry.before) conflicts.push(entry.path)
      }
    }
  }
  if (!existsSync(pending)) return conflicts
  if (!existsSync(journal) || conflicts.length) renameSync(pending, join(dir, 'conflict-' + randomUUID()))
  else rmSync(pending, { recursive: true, force: true })
  return conflicts
}

export function recover(root: string) {
  return locked(root, async (dir) => reconcile(root, dir))
}

function validateReplay(
  result: Awaited<ReturnType<PromotionHost['replay']>>,
  bundle: ImmutableBundle,
  candidate: CandidateBundle,
  packet: EvidencePacket,
  matrix: Matrix,
) {
  const report = RunReport.parse(result.report)
  const { build, url } = packet.plan.deployment
  const expected = candidate.expected.filter((t) => matrix.paths.includes(t.path))
  if (
    report.expected.length !== expected.length ||
    !expected.every((t) =>
      report.expected.some(
        (a) => a.id === t.id && a.path === t.path && a.project === t.project && a.browser === t.browser,
      ),
    ) ||
    !result.control ||
    !result.cleanup?.trim() ||
    report.errors.length ||
    report.digest !== bundle.digest ||
    pinLocal(bundle.root).digest !== bundle.digest ||
    report.target.build !== build ||
    report.target.url !== url ||
    !equal(report.matrix, matrix) ||
    report.verdict !== packet.verdict ||
    report.attempts.length !== expected.length ||
    expected.some((t) => {
      const a = report.attempts.find((a) => a.id === t.id)
      const prior = packet.runs
        .filter((r) => !r.contrast)
        .flatMap((r) => r.report!.attempts)
        .find((a) => a.id === t.id)
      return (
        !a ||
        !prior ||
        a.path !== t.path ||
        a.project !== t.project ||
        a.browser !== t.browser ||
        a.title !== t.title ||
        a.errors.length !== prior.errors.length ||
        !equal(
          a.steps?.map((s) => [s.location, s.failed]),
          prior.steps?.map((s) => [s.location, s.failed]),
        ) ||
        a.retry ||
        a.expectedStatus !== 'passed' ||
        a.status !== prior.status ||
        a.assertion !== prior.assertion
      )
    })
  )
    throw new Error('Clean replay disagrees with review')
}

export async function promote(
  job: Job,
  input: CandidateBundle,
  store: Artifacts,
  ref: ArtifactRef,
  approval: ReviewDecision,
  host: PromotionHost,
) {
  const candidate = verifyCandidate(input)
  const { proposal, ticket, bundle } = candidate
  const decision = ReviewDecision.parse(approval)
  const packet = EvidencePacket.parse(JSON.parse(store.read(ref).toString()))
  const known = decision.decision === 'known-defect'
  const red = packet.runs
    .filter((r) => !r.contrast)
    .map((r) => r.report?.attempts.find((a) => a.status === 'failed'))
  if (
    decision.packet !== ref.digest ||
    decision.candidate !== candidate.digest ||
    packet.plan.candidate !== candidate.digest ||
    decision.source !== packet.plan.source ||
    packet.bundle !== bundle.digest ||
    packet.ticket !== ticket ||
    packet.incomplete ||
    candidate.blocked.length ||
    !red.length ||
    decision.decision === 'reject' ||
    (known
      ? packet.verdict !== 'failed' ||
        !decision.defect ||
        decision.defect.reviewBy < new Date().toISOString().slice(0, 10) ||
        red.some((a) => !a || a.assertion !== decision.defect!.signature)
      : packet.verdict !== 'passed')
  )
    throw new Error('Invalid or incomplete review')
  const { root } = job
  const temporary = new Set(proposal.selections.filter((s) => s.mode === 'temporary').map((s) => s.path))
  const paths = candidate.matrix.paths.filter((p) => !temporary.has(p))
  if (known && (!paths.length || temporary.has(packet.plan.anchor.path)))
    throw new Error('Known defect needs permanent replay')
  const edits = proposal.changes.filter((c) => !temporary.has(c.path)).map((c) => c.path)
  for (const h of candidate.helpers)
    if (h.decision === 'staged' && h.callers.some((p) => paths.includes(p))) edits.push(h.descriptor.path)
  const files = new Map(job.files)
  const entries: Entry[] = []
  for (const path of new Set(edits)) {
    const contents = readFileSync(workspacePath(bundle.root, path), 'utf8')
    entries.push({ path, before: files.has(path) ? digest(files.get(path)!) : null, after: digest(contents) })
    files.set(path, contents)
  }
  async function fresh(applied: boolean) {
    const current = await host.current()
    if (
      !current.permitted ||
      current.source !== decision.source ||
      !equal(current.deployment, packet.plan.deployment) ||
      context(job).input !== proposal.input ||
      verifyCandidate(candidate).digest !== decision.candidate
    )
      throw new Error('Stale approval')
    store.read(ref)
    for (const f of packet.findings) if (f.evidence) store.read(f.evidence)
    for (const run of packet.runs)
      for (const o of run.observations)
        if (o.video !== 'inapplicable') for (const clip of o.video) store.read(clip.video)
    for (const [path, contents] of files) {
      const expected = applied ? contents : job.files.get(path)
      if (hash(workspacePath(root, path)) !== (expected === undefined ? null : digest(expected)))
        throw new Error('Intervening edit ' + path)
    }
  }
  return locked(root, async (dir) => {
    const pending = workspacePath(dir, 'pending')
    if (existsSync(pending)) throw new Error('Recover interrupted promotion first')
    await fresh(false)
    const id = randomUUID()
    mkdirSync(pending, { mode: 0o700 })
    try {
      for (const [i, entry] of entries.entries())
        atomicWrite(join(pending, i + '.new'), files.get(entry.path)!)
      atomicWrite(join(pending, 'journal.json'), JSON.stringify({ id, ticket, entries }))
      for (const [i, entry] of entries.entries()) {
        const file = workspacePath(root, entry.path)
        mkdirSync(dirname(file), { recursive: true })
        if (entry.before !== null) {
          const backup = join(pending, i + '.old')
          renameSync(file, backup)
          if (hash(backup) !== entry.before) throw new Error('Changed base')
        }
        linkSync(join(pending, i + '.new'), file)
      }
      if (paths.length) {
        await fresh(true)
        const tree = mkdtempSync(join(tmpdir(), 'tickettest-replay-'))
        try {
          for (const [path, contents] of files) {
            const file = workspacePath(tree, path)
            mkdirSync(dirname(file), { recursive: true })
            writeFileSync(file, contents, { flag: 'wx', mode: 0o600 })
          }
          const clean: ImmutableBundle = { ...pinLocal(tree), trust: 'generated' }
          const matrix = { ...candidate.matrix, paths }
          const result = await host.replay(
            { ...clean },
            structuredClone(matrix),
            structuredClone(packet.plan.deployment),
          )
          validateReplay(result, clean, candidate, packet, matrix)
        } finally {
          rmSync(tree, { recursive: true, force: true })
        }
      }
      await fresh(true)
      for (const [i, entry] of entries.entries())
        if (hash(workspacePath(pending, i + '.old')) !== entry.before)
          throw new Error('Intervening edit to original ' + entry.path)
      const lane = known ? 'known-defect' : paths.length ? 'regular' : 'temporary'
      const index = { id, ticket, decision, ref, paths, entries, lane, verdict: packet.verdict }
      atomicWrite(workspacePath(dir, digest(ticket) + '.json'), JSON.stringify(index))
      return index
    } finally {
      reconcile(root, dir)
    }
  })
}
