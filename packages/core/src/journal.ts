import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, existsSync, chmodSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { Event, Lease, Stage, Status, Inputs } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'
import { Artifacts } from './artifacts.js'

export class Stale extends Error {}
export type Job = {
  id: string
  stage: Stage
  input: string
  inputs: Inputs
  status: Status
  state: 'ready' | 'stopped' | 'cancelled' | 'complete'
  reason: string | null
  attempt: number
}

const migrations = ['001', '002']
function migrate(db: DatabaseSync, path: string, existing: boolean) {
  function version() {
    const n = Number(db.prepare('PRAGMA user_version').get()!.user_version)
    if (n > migrations.length) throw new Error('Newer journal schema. Upgrade tickettest.')
    return n
  }
  const initial = version()
  if (initial === migrations.length) return
  if (existing) db.prepare('VACUUM INTO ?').run(path + '.v' + initial + '.' + randomUUID() + '.bak')
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const name of migrations.slice(version())) {
      db.exec(readFileSync(new URL('./migrations/' + name + '.sql', import.meta.url), 'utf8'))
    }
    if (version() !== migrations.length) throw new Error('Invalid migration version')
    db.exec('COMMIT')
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export class Journal {
  readonly db: DatabaseSync
  readonly artifacts: Artifacts
  constructor(
    readonly root: string,
    readonly now: () => number = Date.now,
  ) {
    const dir = workspacePath(root, '.tickettest')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (process.platform !== 'win32') chmodSync(dir, 0o700)
    const path = workspacePath(dir, 'journal.sqlite')
    const existing = existsSync(path)
    this.db = new DatabaseSync(path)
    try {
      this.db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL')
      migrate(this.db, path, existing)
      this.artifacts = new Artifacts(dir)
    } catch (error) {
      this.close()
      throw error
    }
  }

  close() {
    this.db.close()
  }

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = work()
      if (value instanceof Promise) throw new Error('Transactions must be synchronous')
      this.db.exec('COMMIT')
      return value
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  job(id: string): Job {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id)
    if (!row) throw new Error('Unknown job')
    return {
      ...row,
      inputs: Inputs.parse(JSON.parse(String(row.inputs))),
      stage: Stage.parse(row.stage),
      status: Status.parse(JSON.parse(String(row.status))),
    } as Job
  }

  event(
    job: Job,
    actor: string,
    kind: Event['kind'],
    detail: string | null = null,
    output: string | null = null,
  ) {
    const { id, stage, input, attempt } = job
    const timestamp = this.now()
    Event.parse({ version: 1, job: id, actor, stage, input, attempt, timestamp, kind, detail, output })
    this.db
      .prepare(
        'INSERT INTO events(job,stage,input,actor,attempt,timestamp,kind,detail,output) VALUES(?,?,?,?,?,?,?,?,?)',
      )
      .run(id, stage, input, actor, attempt, timestamp, kind, detail, output)
  }

  history(id: string) {
    return this.db
      .prepare('SELECT * FROM events WHERE job=? ORDER BY seq')
      .all(id)
      .map(({ seq, ...row }) => Event.parse({ version: 1, ...row }))
  }

  private current(id: string) {
    const row = this.db
      .prepare('SELECT a.* FROM leases JOIN attempts a USING(job,attempt) WHERE job=?')
      .get(id)
    return row && Lease.parse({ version: 1, ...row })
  }

  acquire(id: string, actor: string, ttl: number) {
    if (!Number.isSafeInteger(ttl) || ttl <= 0) throw new Error('Invalid lease duration')
    return this.transaction(() => {
      const job = this.job(id)
      const old = this.current(id)
      const now = this.now()
      if (job.state !== 'ready' || (old && old.expires > now)) return
      if (old) this.event(job, old.actor, 'expired')
      const { stage, input } = job
      const attempt = ++job.attempt
      const expires = now + ttl
      const lease = Lease.parse({ version: 1, job: id, stage, input, actor, attempt, expires })
      this.db.prepare('UPDATE jobs SET attempt=? WHERE id=?').run(attempt, id)
      this.db
        .prepare('INSERT INTO attempts VALUES(?,?,?,?,?,?)')
        .run(id, stage, input, actor, attempt, expires)
      this.db.prepare('INSERT OR REPLACE INTO leases VALUES(?,?)').run(id, attempt)
      this.event(job, actor, 'acquired')
      return Object.freeze(lease)
    })
  }

  // Must be checked under the same write lock as the protected mutation.
  guard(lease: Lease) {
    const job = this.job(lease.job)
    const current = this.current(job.id)
    if (
      !current ||
      current.attempt !== lease.attempt ||
      current.actor !== lease.actor ||
      current.expires <= this.now() ||
      job.input !== lease.input ||
      job.stage !== lease.stage ||
      job.state !== 'ready'
    )
      throw new Stale()
    return job
  }

  release(id: string) {
    this.db.prepare('DELETE FROM leases WHERE job=?').run(id)
  }

  collect(retentionMs: number) {
    if (!Number.isSafeInteger(retentionMs) || retentionMs < 0) throw new Error('Invalid retention')
    return this.transaction(() => {
      const rows = this.db.prepare('SELECT digest FROM artifacts').all()
      return this.artifacts.collect(
        new Set(rows.map((row) => String(row.digest))),
        this.now() - retentionMs,
      )
    })
  }
}
