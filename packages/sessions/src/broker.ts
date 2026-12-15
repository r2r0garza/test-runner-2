import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import {
  Capabilities,
  RedactedJob,
  type Session,
  type SessionRole,
  type Proposal,
} from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'
import { digest } from '@tickettest/core'
import { check, decode, sanitize, SessionError, sessionTimeoutMs, validate } from './protocol.js'

export interface Request {
  ticket: string
  role: SessionRole
  allowedInputs: string[]
  sources: ReadonlyMap<string, string>
  allowedWrites?: string[]
  requiredClaims?: string[]
  bytesOut?: number
  timeoutMs?: number
  maxUSD?: number
  repair?: boolean
  beforeDispatch?: () => void | Promise<void>
}

export function project(root: string, request: Request): RedactedJob {
  const { ticket, role, sources, allowedInputs, timeoutMs = sessionTimeoutMs } = request
  const allowedWrites = [...(request.allowedWrites ?? [])].sort()
  const requiredClaims = [...(request.requiredClaims ?? [])].sort()
  if (
    !ticket.trim() ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    (allowedWrites.length && role !== 'author' && role !== 'helper-author') ||
    new Set(allowedWrites.map((p) => p.normalize().toLowerCase())).size !== allowedWrites.length ||
    new Set(allowedInputs).size !== allowedInputs.length
  )
    throw new SessionError('invalid_job')
  for (const path of allowedWrites) {
    try {
      workspacePath(root, path)
    } catch {
      throw new SessionError('invalid_job')
    }
  }
  const inputs = [...allowedInputs].sort().map((id) => {
    const raw = sources.get(id)
    if (typeof raw !== 'string') throw new SessionError('invalid_job')
    return { id, text: sanitize(raw) }
  })
  const body = {
    protocol: 1,
    role,
    schema: 'Proposal/v1',
    inputs,
    allowedWrites,
    requiredClaims,
    bytesOut: request.bytesOut ?? 64000,
  }
  const data = JSON.stringify([ticket, body])
  if (Buffer.byteLength(data) > 2_000_000) throw new SessionError('invalid_job')
  const result = RedactedJob.safeParse({
    ...body,
    inputDigest: digest(data),
    deadline: Date.now() + Math.min(timeoutMs, sessionTimeoutMs),
    maxUSD: request.maxUSD,
    correction: false,
  })
  if (!result.success) throw new SessionError('invalid_job')
  return result.data
}

export class Broker {
  constructor(
    private root: string,
    private routes: Partial<Record<SessionRole, Session>>,
  ) {}
  private database<T>(work: (db: DatabaseSync) => T) {
    mkdirSync(workspacePath(this.root, '.tickettest'), { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(workspacePath(this.root, '.tickettest/sessions.sqlite'))
    try {
      db.exec(`PRAGMA busy_timeout=5000;
        CREATE TABLE IF NOT EXISTS budgets(ticket TEXT PRIMARY KEY, calls INTEGER DEFAULT 0,
          ms INTEGER DEFAULT 0, repairs INTEGER DEFAULT 0, corrections INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS drafts(input TEXT, hash TEXT, data TEXT, approved INTEGER DEFAULT 0,
          PRIMARY KEY(input,hash));`)
      return work(db)
    } finally {
      db.close()
    }
  }

  approve(request: Request, reviewed: Proposal) {
    const job = project(this.root, request)
    const hash = digest(JSON.stringify(validate(job, reviewed)))
    this.database((db) => {
      db.exec('BEGIN IMMEDIATE')
      const result = db
        .prepare('UPDATE drafts SET approved=(hash=?) WHERE input=? RETURNING approved')
        .all(hash, job.inputDigest)
      if (!result.some((row) => row.approved === 1)) throw new SessionError('invalid_proposal')
      db.exec('COMMIT')
    })
  }

  // Charge the full reservation after a crash. A completed attempt returns unused time.
  private reserve(ticket: string, job: RedactedJob, repair: boolean) {
    const start = Date.now()
    const ms = this.database((db) => {
      db.exec('BEGIN IMMEDIATE')
      db.prepare('INSERT OR IGNORE INTO budgets(ticket) VALUES (?)').run(ticket)
      const row = db.prepare('SELECT ms FROM budgets WHERE ticket=?').get(ticket)!
      const ms = Math.min(job.deadline - start, sessionTimeoutMs - Number(row.ms))
      const result = db
        .prepare(
          `UPDATE budgets SET calls=calls+1, ms=ms+?, repairs=repairs+?, corrections=corrections+?
        WHERE ticket=? AND calls<4 AND repairs+?<=1 AND corrections+?<=1`,
        )
        .run(ms, +repair, +job.correction, ticket, +repair, +job.correction)
      if (ms <= 0 || !result.changes) throw new SessionError('budget_exhausted')
      db.exec('COMMIT')
      return ms
    })
    return {
      deadline: start + ms,
      finish: () =>
        this.database((db) =>
          db
            .prepare('UPDATE budgets SET ms=ms-? WHERE ticket=?')
            .run(Math.min(ms, Math.max(0, start + ms - Date.now())), ticket),
        ),
    }
  }

  async propose(request: Request, signal = new AbortController().signal): Promise<Proposal> {
    const job = project(this.root, request)
    const ticket = digest(request.ticket)
    const repair = !!request.repair
    check(signal, job.deadline)
    const saved = this.database((db) =>
      db.prepare('SELECT * FROM drafts WHERE input=? AND approved=1').get(job.inputDigest),
    )
    if (saved) {
      if (request.beforeDispatch) await request.beforeDispatch()
      check(signal, job.deadline)
      if (digest(String(saved.data)) !== saved.hash) throw new SessionError('invalid_proposal')
      return decode(job, String(saved.data))
    }
    const session = this.routes[job.role]
    if (!session) throw new SessionError('missing_provider')
    const bounded = AbortSignal.any([signal, AbortSignal.timeout(Math.max(0, job.deadline - Date.now()))])
    let probe
    try {
      probe = Capabilities.safeParse(await session.probe(bounded))
    } catch (error) {
      if (!signal.aborted && error instanceof SessionError && error.code === 'timeout') throw error
      check(signal, job.deadline)
      throw error
    }
    check(signal, job.deadline)
    if (!probe.success || !probe.data.roles.includes(job.role) || (job.maxUSD && !probe.data.budgetUSD))
      throw new SessionError('unsupported_capability')
    const offline = ['manual', 'fake'].includes(probe.data.provider)
    for (;;) {
      check(signal, job.deadline)
      if (request.beforeDispatch) await request.beforeDispatch()
      check(signal, job.deadline)
      const reservation = offline ? undefined : this.reserve(ticket, job, repair && !job.correction)
      const deadline = reservation?.deadline ?? job.deadline
      try {
        check(signal, deadline)
        const attempt = AbortSignal.any([bounded, AbortSignal.timeout(Math.max(0, deadline - Date.now()))])
        const raw = await session.propose(structuredClone({ ...job, deadline }), attempt)
        check(signal, deadline)
        const proposal = validate(job, raw)
        const data = JSON.stringify(proposal)
        this.database((db) =>
          db
            .prepare('INSERT OR IGNORE INTO drafts(input,hash,data) VALUES(?,?,?)')
            .run(job.inputDigest, digest(data), data),
        )
        return proposal
      } catch (error) {
        check(signal, deadline)
        if (
          offline ||
          job.correction ||
          !(error instanceof SessionError) ||
          error.code !== 'malformed_output'
        )
          throw error
        job.correction = true
      } finally {
        reservation?.finish()
      }
    }
  }
}
