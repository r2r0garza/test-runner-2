import { Coordinator, Journal, digest, type Handler } from '@tickettest/core'
import { Profile, Snapshot, SourceRef, type Tracker } from '@tickettest/contracts'
import { github } from './github.js'
import { ado } from './ado.js'
import { diff, exportFile } from './file.js'
import { IntakeError, ReadError, type Request } from './identity.js'
export * from './file.js'
export * from './identity.js'

export function tracker(input: unknown, fixture?: Request): Tracker {
  const p = Profile.parse(input)
  return p.provider === 'github' ? github(p, fixture) : ado(p, fixture)
}

export function latest(j: Journal, canonical: string) {
  const row = j.db
    .prepare(
      `SELECT sequence, snapshot, ticket, failure FROM captures JOIN tickets ON ticket=id
    WHERE canonical=? ORDER BY sequence DESC LIMIT 1`,
    )
    .get(canonical)
  return {
    sequence: row?.sequence,
    failure: row?.failure,
    id: row?.ticket as string | undefined,
    snapshot: row?.snapshot ? Snapshot.parse(JSON.parse(String(row.snapshot))) : undefined,
  }
}

const empty = digest('unconfigured')
const defaults = { contract: empty, helper: empty, config: empty, target: empty, claims: {} }

export async function intake(j: Journal, provider: Tracker, input: string, refresh = false) {
  await provider.probe()
  const refs = await provider.resolve(input, (scope, url) => {
    // A hidden issue cannot supply its node ID. Reuse only a prior resolution in this verified repository.
    const row = j.db
      .prepare('SELECT ref FROM captures WHERE scope=? AND url=? ORDER BY sequence DESC LIMIT 1')
      .get(scope, url)
    return row ? SourceRef.parse(JSON.parse(String(row.ref))) : undefined
  })
  if (!refs.length) throw new IntakeError('No tickets resolved')
  const members = JSON.stringify(refs.map((r) => r.canonical))
  const batch = digest(members)
  const pending = refs.map((ref) => ({ ref, prior: latest(j, ref.canonical) }))
  if (refresh && pending.some((p) => !p.prior.id))
    throw new IntakeError('Refresh requires an existing import')
  const captured = new Map<string, Snapshot>()
  const failures = new Map<string, string>()
  for (const { ref, prior } of pending) {
    try {
      const snapshot = await provider.capture(ref, prior.snapshot)
      if (snapshot.ref.canonical !== ref.canonical) throw new IntakeError('Snapshot mismatch')
      if (prior.snapshot) snapshot.aliases = [...new Set([...prior.snapshot.aliases, ...snapshot.aliases])]
      exportFile([snapshot])
      captured.set(ref.canonical, snapshot)
    } catch (error) {
      if (!(error instanceof ReadError)) throw error
      failures.set(ref.canonical, error.message)
    }
  }
  const engine = new Coordinator(j, {})
  const results = j.transaction(() => {
    j.db.prepare('INSERT OR IGNORE INTO intake_batches VALUES(?,?)').run(batch, members)
    return pending.map(({ ref, prior }) => {
      const key = ref.canonical
      if (latest(j, key).sequence !== prior.sequence) throw new IntakeError('Concurrent refresh, retry')
      const snapshot = captured.get(key)
      const failure = failures.get(key)
      const inputs = prior.id ? j.job(prior.id).inputs : defaults
      const source = snapshot?.revision ?? digest([key, failure].join('/'))
      const path = 'tests/tickets/' + ref.provider + '/' + digest(key) + '.spec.ts'
      const id = engine.registerInTransaction({ version: 1, canonical: key }, path, 'local', {
        ...inputs,
        source,
      })
      j.db
        .prepare('INSERT INTO captures(batch,ticket,scope,url,ref,snapshot,failure) VALUES(?,?,?,?,?,?,?)')
        .run(
          batch,
          id,
          ref.scope,
          ref.url,
          JSON.stringify(ref),
          snapshot ? JSON.stringify(snapshot) : null,
          failure ?? null,
        )
      return {
        id,
        key,
        path,
        revision: source,
        failure,
        gaps: snapshot?.gaps,
        changes: snapshot ? diff(prior.snapshot, snapshot) : undefined,
      }
    })
  })
  return { batch, results, snapshots: [...captured.values()] }
}

// Keep failed refreshes from feeding a previously readable snapshot to authoring.
export function captureHandler(j: Journal): Handler {
  return ({ canonical, inputs }) => {
    const { snapshot, failure } = latest(j, canonical)
    if (!snapshot)
      return {
        version: 1,
        kind: 'stop',
        reason: /denied|hidden/.test(String(failure)) ? 'needs_access' : 'incomplete',
      }
    if (snapshot.revision !== inputs.source) return { version: 1, kind: 'stop', reason: 'stale' }
    exportFile([snapshot])
    return { version: 1, kind: 'checkpoint', data: { canonical, revision: snapshot.revision } }
  }
}
