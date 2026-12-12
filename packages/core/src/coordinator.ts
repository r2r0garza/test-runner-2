import { randomUUID } from 'node:crypto'
import {
  Checkpoint,
  Inputs,
  Result,
  Stage,
  TicketRef,
  type Lease,
  type Status,
  type Stop,
} from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'
import { digest, Incomplete } from './artifacts.js'
import { Journal, Stale, type Job } from './journal.js'

const stages = Stage.options
const initial: Status = { authoring: 'pending', verdict: 'unverified', publication: 'unpublished' }
const stop = (reason: Stop['reason']): Stop => ({ version: 1, kind: 'stop', reason })
const json = JSON.stringify
type Operation = { id: string; name: string; job: string; stage: Stage; input: string }
type Context = {
  lease: Lease
  signal: AbortSignal
  inputs: Inputs
  decisions: Record<string, string>
  canonical: string
  path: string
  owner: string
  previous: Partial<Record<Stage, Checkpoint>>
  once: (name: string, perform: (id: string) => Promise<string>) => Promise<string>
}
export type Handler = (context: Context) => Result | Promise<Result>
export type Options = {
  ttl?: number
  reconcile?: (operation: Operation) => Promise<string | undefined>
}

function dependencies(
  inputs: Inputs,
  decisions: Record<string, string>,
): Partial<Record<Stage, unknown>> {
  return {
    capture: inputs.source,
    interpret: [inputs.contract, Object.entries(inputs.claims).sort(), Object.entries(decisions).sort()],
    author: inputs.helper,
    check: inputs.config,
    prove: inputs.target,
  }
}

class Uncertain extends Error {}

function storageFailure(error: unknown) {
  const e = error as NodeJS.ErrnoException & { errcode?: number }
  // SQLite extended result codes retain the primary code in the low byte.
  return (
    error instanceof Incomplete ||
    ['ENOSPC', 'EDQUOT', 'EIO'].includes(e?.code ?? '') ||
    (e?.code === 'ERR_SQLITE_ERROR' && [10, 13].includes((e.errcode ?? 0) & 255))
  )
}

export class Coordinator {
  private running = new Map<string, AbortController>()
  constructor(
    readonly journal: Journal,
    readonly handlers: Partial<Record<Stage, Handler>>,
    readonly options: Options = {},
  ) {}
  private get db() {
    return this.journal.db
  }

  register(ticket: TicketRef, path: string, owner: string, inputs: Inputs) {
    return this.journal.transaction(() => this.registerInTransaction(ticket, path, owner, inputs))
  }

  registerInTransaction(ticket: TicketRef, path: string, owner: string, inputs: Inputs) {
    if (!this.db.isTransaction) throw new Error('Registration requires a journal transaction')
    const { canonical } = TicketRef.parse(ticket)
    inputs = Inputs.parse(inputs)
    path = path.normalize()
    workspacePath(this.journal.root, path)
    if (!owner.trim()) throw new Error('Missing obligation owner')
    const found = this.db
      .prepare('SELECT * FROM tickets JOIN obligations ON id=ticket WHERE canonical=?')
      .get(canonical)
    if (found) {
      if (found.path !== path || found.owner !== owner) throw new Error('Conflicting obligation')
      this.update(String(found.id), inputs)
      return String(found.id)
    }
    const id = randomUUID()
    const input = digest(json([1, canonical, path, owner]))
    this.db.prepare('INSERT INTO tickets VALUES(?,?)').run(id, canonical)
    this.db.prepare('INSERT INTO obligations VALUES(?,?,?,?)').run(id, path, owner, path.toLowerCase())
    this.db
      .prepare("INSERT INTO jobs(id,stage,input,inputs,status) VALUES(?,'register',?,?,?)")
      .run(id, input, json(inputs), json(initial))
    this.journal.event(this.journal.job(id), owner, 'registered')
    return id
  }

  private decisions(id: string) {
    const rows = this.db.prepare('SELECT claim,decision FROM decisions WHERE job=?').all(id)
    return Object.fromEntries(rows.map((r) => [String(r.claim), String(r.decision)]))
  }

  decide(id: string, claim: string, decision: string, actor: string) {
    this.journal.transaction(() => {
      const job = this.journal.job(id)
      const hash = job.inputs.claims[claim]
      if (!Object.hasOwn(job.inputs.claims, claim) || !hash || !decision.trim())
        throw new Error('Invalid decision')
      if (this.decisions(id)[claim] === decision) return
      this.db.prepare('INSERT OR REPLACE INTO decisions VALUES(?,?,?,?)').run(id, claim, hash, decision)
      this.journal.event(job, actor, 'decision', claim, digest(decision))
      this.invalidate(job, 'interpret')
    })
  }

  private update(id: string, inputs: Inputs) {
    const job = this.journal.job(id)
    const decisions = this.decisions(id)
    const old = dependencies(job.inputs, decisions)
    const next = dependencies(inputs, decisions)
    const changed = stages.find((s) => json(old[s]) !== json(next[s]))
    if (!changed) return
    for (const claim of Object.keys(decisions)) {
      if (inputs.claims[claim] !== job.inputs.claims[claim])
        this.db.prepare('DELETE FROM decisions WHERE job=? AND claim=?').run(id, claim)
    }
    this.db.prepare('UPDATE jobs SET inputs=? WHERE id=?').run(json(inputs), id)
    this.invalidate({ ...job, inputs }, changed)
  }

  private stageInput(job: Job, stage: Stage, input: string, output: string) {
    const dependency = dependencies(job.inputs, this.decisions(job.id))[stage]
    return digest(json([1, stage, input, output, dependency]))
  }

  private invalidate(job: Job, stage: Stage) {
    const index = stages.indexOf(stage)
    if (index > stages.indexOf(job.stage)) {
      this.journal.event(job, 'coordinator', 'invalidated', stage)
      return
    }
    const prior = this.db
      .prepare('SELECT * FROM checkpoints WHERE job=? AND stage=? AND active=1')
      .get(job.id, stages[index - 1]!)!
    const input = this.stageInput(job, stage, String(prior.input), String(prior.output))
    const status = { ...initial }
    for (const s of stages.slice(0, index))
      Object.assign(status, this.lookup(job.id, s)?.checkpoint.status)
    for (const s of stages.slice(index))
      this.db.prepare('UPDATE checkpoints SET active=0 WHERE job=? AND stage=?').run(job.id, s)
    this.journal.release(job.id)
    const state = job.state === 'cancelled' ? 'cancelled' : 'ready'
    this.db
      .prepare('UPDATE jobs SET stage=?,input=?,status=?,state=?,reason=NULL WHERE id=?')
      .run(stage, input, json(status), state, job.id)
    this.journal.event(this.journal.job(job.id), 'coordinator', 'invalidated', job.input)
  }

  private lookup(id: string, stage: Stage, input?: string) {
    const query =
      'SELECT output,bytes FROM checkpoints JOIN artifacts ON output=digest WHERE job=? AND stage=? AND '
    const row = input
      ? this.db.prepare(query + 'input=?').get(id, stage, input)
      : this.db.prepare(query + 'active=1').get(id, stage)
    if (!row) return
    const output = String(row.output)
    const data = this.journal.artifacts.read({ version: 1, digest: output, bytes: Number(row.bytes) })
    return { output, checkpoint: Checkpoint.parse(JSON.parse(data.toString())) }
  }

  evidence(id: string) {
    const previous: Context['previous'] = {}
    for (const stage of stages) {
      const result = this.lookup(id, stage)
      if (result) previous[stage] = result.checkpoint
    }
    return previous
  }

  cancel(id: string, actor: string) {
    this.journal.transaction(() => {
      const job = this.journal.job(id)
      if (job.state === 'complete' || job.state === 'cancelled') return
      this.journal.release(id)
      this.db.prepare("UPDATE jobs SET state='cancelled',reason='cancelled' WHERE id=?").run(id)
      this.journal.event(job, actor, 'cancelled')
    })
    this.running.get(id)?.abort()
  }

  resume(id: string, actor: string) {
    this.journal.transaction(() => {
      const job = this.journal.job(id)
      if (job.state !== 'stopped' && job.state !== 'cancelled') return
      this.db.prepare("UPDATE jobs SET state='ready',reason=NULL WHERE id=?").run(id)
      this.journal.event(job, actor, 'resumed')
    })
  }

  private resolve(lease: Lease, id: string, receipt: string) {
    if (typeof receipt !== 'string' || !receipt) throw new Uncertain()
    this.journal.transaction(() => {
      const job = this.journal.guard(lease)
      this.db
        .prepare('UPDATE operations SET receipt=? WHERE id=? AND job=? AND receipt IS NULL')
        .run(receipt, id, job.id)
      this.journal.event(job, lease.actor, 'operation_resolved', id)
    })
    return receipt
  }

  private pending(id: string) {
    return this.db
      .prepare('SELECT id,name,job,stage,input FROM operations WHERE job=? AND receipt IS NULL')
      .all(id) as Operation[]
  }

  private async once(lease: Lease, name: string, perform: (id: string) => Promise<string>) {
    const operation = this.journal.transaction(() => {
      const job = this.journal.guard(lease)
      const row = this.db
        .prepare('SELECT receipt FROM operations WHERE job=? AND stage=? AND input=? AND name=?')
        .get(job.id, job.stage, job.input, name)
      if (row) {
        if (!row.receipt) throw new Uncertain()
        return { receipt: String(row.receipt) }
      }
      const id = randomUUID()
      this.db
        .prepare('INSERT INTO operations VALUES(?,?,?,?,?,NULL)')
        .run(id, job.id, job.stage, job.input, name)
      this.journal.event(job, lease.actor, 'operation_started', id)
      return { id }
    })
    if (operation.id === undefined) return operation.receipt
    const receipt = await perform(operation.id)
    return this.resolve(lease, operation.id, receipt)
  }

  private suspend(lease: Lease, result: Stop) {
    return this.journal.transaction(() => {
      const job = this.journal.guard(lease)
      if (this.pending(job.id).length) result = stop('needs_reconciliation')
      this.db.prepare("UPDATE jobs SET state='stopped',reason=? WHERE id=?").run(result.reason, job.id)
      this.journal.release(job.id)
      this.journal.event(job, lease.actor, 'stopped', result.reason)
      return result
    })
  }

  private commit(lease: Lease, result: Checkpoint, cached?: string) {
    return this.journal.transaction(() => {
      const job = this.journal.guard(lease)
      if (this.pending(job.id).length) throw new Uncertain()
      this.evidence(job.id)
      const bytes = Buffer.from(json(result))
      const persisted = Checkpoint.parse(JSON.parse(bytes.toString()))
      const ref = this.journal.artifacts.put(bytes)
      this.journal.artifacts.read(ref)
      if (cached && cached !== ref.digest) throw new Incomplete()
      this.journal.guard(lease)
      this.db.prepare('INSERT OR IGNORE INTO artifacts VALUES(?,?)').run(ref.digest, ref.bytes)
      this.db
        .prepare(
          `INSERT INTO checkpoints VALUES(?,?,?,?,?,1)
        ON CONFLICT(job,stage,input) DO UPDATE SET active=1`,
        )
        .run(job.id, job.stage, job.input, ref.digest, lease.attempt)
      const next = stages[stages.indexOf(job.stage) + 1]
      const input = next ? this.stageInput(job, next, job.input, ref.digest) : job.input
      this.db
        .prepare('UPDATE jobs SET stage=?,input=?,status=?,state=? WHERE id=?')
        .run(
          next ?? job.stage,
          input,
          json({ ...job.status, ...persisted.status }),
          next ? 'ready' : 'complete',
          job.id,
        )
      this.journal.release(job.id)
      this.journal.event(job, lease.actor, cached ? 'reused' : 'committed', null, ref.digest)
      return persisted
    })
  }

  async step(id: string, actor: string): Promise<Result> {
    try {
      return await this.dispatch(id, actor)
    } catch (error) {
      // A full journal can also prevent recording the stop. The lease will expire.
      if (storageFailure(error)) return stop('incomplete')
      throw error
    }
  }

  private async dispatch(id: string, actor: string): Promise<Result> {
    const lease = this.journal.acquire(id, actor, this.options.ttl ?? 60000)
    if (!lease) {
      const job = this.journal.job(id)
      if (job.state === 'complete') {
        try {
          return this.evidence(id).promote ?? stop('incomplete')
        } catch {
          return stop('incomplete')
        }
      }
      if (job.state === 'cancelled') return stop('cancelled')
      return stop((job.reason as Stop['reason']) ?? 'busy')
    }
    const controller = new AbortController()
    this.running.set(id, controller)
    try {
      try {
        for (const op of this.pending(id)) {
          const receipt = await this.options.reconcile?.(op)
          if (!receipt) throw new Uncertain()
          this.resolve(lease, op.id, receipt)
        }
        const job = this.journal.guard(lease)
        const previous = this.evidence(id)
        const cached = this.lookup(id, job.stage, job.input)
        if (cached) return this.commit(lease, cached.checkpoint, cached.output)
        const handler = this.handlers[job.stage]
        if (!handler) return this.suspend(lease, stop('unsupported_capability'))
        const ticket = this.db
          .prepare('SELECT canonical,path,owner FROM tickets JOIN obligations ON id=ticket WHERE id=?')
          .get(id) as Pick<Context, 'canonical' | 'path' | 'owner'>
        const result = Result.parse(
          await handler({
            ...ticket,
            lease,
            signal: controller.signal,
            previous,
            inputs: job.inputs,
            decisions: this.decisions(id),
            once: (name, perform) => this.once(lease, name, perform),
          }),
        )
        return result.kind === 'stop' ? this.suspend(lease, result) : this.commit(lease, result)
      } catch (error) {
        if (error instanceof Stale) throw error
        const storage = storageFailure(error)
        return this.suspend(lease, stop(storage ? 'incomplete' : 'failed'))
      }
    } catch (error) {
      if (error instanceof Stale) return stop(controller.signal.aborted ? 'cancelled' : 'stale')
      throw error
    } finally {
      if (this.running.get(id) === controller) this.running.delete(id)
    }
  }
}
