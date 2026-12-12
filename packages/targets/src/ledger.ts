import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { TargetLease } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'
import type { Operation } from './fixtures.js'

export const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Only opaque handles and digests survive a crash. A pending row fences the account
// until every operation has been reconciled, including an interrupted create.
export class Ledger {
  constructor(private root: string) {}
  private query(sql: string, ...args: (string | number)[]) {
    mkdirSync(workspacePath(this.root, '.tickettest'), { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(workspacePath(this.root, '.tickettest/targets.sqlite'))
    try {
      db.exec(`PRAGMA busy_timeout=5000;
        CREATE TABLE IF NOT EXISTS leases(id TEXT PRIMARY KEY, account TEXT UNIQUE, binding TEXT, scope TEXT, expires INTEGER);
        CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY, lease TEXT);`)
      return db.prepare(sql).all(...args)
    } finally { db.close() }
  }
  reserve(lease: TargetLease, account: string, scope: string) {
    if (!this.query('INSERT OR IGNORE INTO leases VALUES (?,?,?,?,?) RETURNING id',
      lease.id, account, hash(lease), scope, lease.expires).length)
      throw new Error('Account busy or contaminated')
  }
  record(op: Operation) {
    this.query('INSERT INTO operations VALUES (?,?)', op.id, op.lease)
  }
  recover(account: string, scope: string) {
    const row = this.query('SELECT id FROM leases WHERE account=? AND scope=? AND expires<=?', account, scope, Date.now())[0]
    if (!row) throw new Error('No matching failed or expired lease')
    return String(row.id)
  }
  completed(lease: TargetLease) {
    const row = this.query('SELECT binding,account FROM leases WHERE id=?', lease.id)[0]
    if (row?.binding !== hash(lease)) throw new Error('Unknown lease')
    return row.account === null
  }
  pending(lease: string) {
    return this.query('SELECT id FROM operations WHERE lease=? ORDER BY rowid DESC', lease).map(r => String(r.id))
  }
  confirm(op: Operation) {
    this.query('DELETE FROM operations WHERE id=? AND lease=?', op.id, op.lease)
  }
  finish(lease: string, clean: boolean) {
    if (clean) this.query('UPDATE leases SET account=NULL WHERE id=?', lease)
    else this.query('UPDATE leases SET expires=0 WHERE id=?', lease)
  }
}
