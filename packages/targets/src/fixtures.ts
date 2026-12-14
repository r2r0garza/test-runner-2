import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { TargetLease, type BuildAndPolicy, type CleanupReceipt, type DataPlan, type FixtureHandles,
  type Identity, type Target, type TargetConfig, type TargetProfile } from '@tickettest/contracts'
import { hash, Ledger } from './ledger.js'
import { identityFor, loadProfile, match, moduleURL, validateProfile, verifyBuild } from './profile.js'

type Binding = { url: string, tenant: string, role: string, identity: Identity, allowedOrigins: string[] }
export type Operation = { lease: string, id: string }
export interface DataAdapter {
  // Create only if absent. Both lookup and conditional deletion must check the ownership tag.
  create(op: Operation, kind: string): Promise<void>
  lookup(op: Operation): Promise<'owned' | 'absent' | 'foreign' | 'unknown'>
  deleteOwned(op: Operation): Promise<void>
}
export interface AppFixture {
  login(): Promise<unknown>
  identify(state: unknown): Promise<{ account: string, tenant: string, role: string, expires: number }>
  data?: DataAdapter
}
export type FixtureFactory = (binding: Binding) => AppFixture | Promise<AppFixture>

type Active = {
  lease: TargetLease
  data?: DataAdapter
  session?: { state: unknown, expires: number, verify(state: unknown): Promise<number> }
  busy: boolean
  reserved: boolean
  handles: FixtureHandles
}

export interface TeamTarget {
  workspace: string
  team: string
  profile: TargetProfile
}

export class ApplicationTarget implements Target {
  readonly #profile: TargetProfile
  readonly #config: TargetConfig
  readonly #ledger: Ledger
  readonly #issued = new Map<string, string>()
  readonly #released = new Set<string>()
  readonly #active = new Map<string, Active>()
  #verified?: BuildAndPolicy

  constructor(private root: string, private name: string, private factory?: FixtureFactory, private team?: TeamTarget) {
    this.#profile = team ? validateProfile(root, team.profile) : loadProfile(root)
    if (!Object.hasOwn(this.#profile.targets, name)) throw new Error('Unknown target')
    this.#config = this.#profile.targets[name]!
    this.#ledger = new Ledger(team?.workspace ?? root)
  }

  get app() { return this.#profile.app }

  async verify(plan?: DataPlan) {
    this.#verified = undefined
    const projects = plan ? match(this.#profile, this.#config, plan).projects : this.#profile.projects
    const policy = { ...await verifyBuild(this.#config), projects }
    this.#verified = structuredClone(policy)
    return policy
  }

  lease(run: string, worker: number, attempt: number, role?: string, ttlMs = 300000): TargetLease {
    const lease = TargetLease.parse({ version: 1, id: randomUUID(), verification: this.#verified?.verification,
      target: this.name, tenant: this.#config.tenant ?? null, role: role ?? null, run, worker, attempt,
      expires: Date.now() + Math.min(ttlMs, 900000) })
    this.#issued.set(lease.id, hash(lease))
    return lease
  }

  #binding(role: string) {
    const policy = this.#verified!
    const identity = identityFor(this.root, this.name, role)
    const tenant = this.#config.tenant!
    const account = hash(this.team ? [identity.account] : [new URL(policy.url).origin, tenant, identity.account])
    const scope = hash([policy.url, this.name, tenant, role, account, ...(this.team ? [this.team.team, this.#profile.app] : [])])
    return { account, scope, binding: { url: policy.url, allowedOrigins: [...policy.allowedOrigins], tenant, role, identity } }
  }

  async #login(binding: Binding, writes: boolean) {
    const factory: FixtureFactory = this.factory ?? (await import(moduleURL(this.root, this.#config.fixtureModule!))).default
    const app = await factory(structuredClone(binding))
    const data = app.data
    if (writes && (!data || ![data.create, data.lookup, data.deleteOwned].every(f => typeof f === 'function')))
      throw new Error('Verified deletion required')
    const state = await app.login()
    async function verify(state: unknown) {
      const actual = await app.identify(state)
      if (actual.account !== binding.identity.account || actual.tenant !== binding.tenant || actual.role !== binding.role)
        throw new Error('Wrong account, tenant or role')
      if (!Number.isSafeInteger(actual.expires) || actual.expires <= Date.now()) throw new Error('Reauthenticate')
      return actual.expires
    }
    return { state, expires: await verify(state), verify, data }
  }

  async provision(plan: DataPlan, input: TargetLease, signal?: AbortSignal): Promise<FixtureHandles> {
    const lease = TargetLease.parse(input)
    const config = this.#config
    const policy = this.#verified
    const request = match(this.#profile, config, plan)
    if (!policy || this.#issued.get(lease.id) !== hash(lease) || lease.verification !== policy.verification || lease.target !== this.name ||
        lease.tenant !== (config.tenant ?? null) || lease.role !== (request.role ?? null) ||
        request.projects.some(p => !policy.projects.includes(p)) || this.#active.has(lease.id) ||
        this.#active.size >= config.maxWorkers || lease.expires > Date.now() + 900000)
      throw new Error('Invalid or busy target lease')
    const entry: Active = { lease, busy: true, reserved: false, handles: { lease: lease.id, records: [] } }
    const check = () => {
      signal?.throwIfAborted()
      if (this.#verified !== policy || Date.now() >= (entry.session?.expires ?? lease.expires))
        throw new Error('Session expired — reauthenticate')
    }
    check()
    this.#issued.delete(lease.id)
    this.#active.set(lease.id, entry)
    try {
      if (request.role) {
        const { account, scope, binding } = this.#binding(request.role)
        this.#ledger.reserve(lease, account, scope)
        entry.reserved = true
        const { state, expires, verify, data } = await this.#login(binding, request.records.length > 0)
        entry.session = { state, verify, expires: Math.min(lease.expires, expires) }
        entry.data = data
        check()
        for (const kind of request.records) {
          check()
          const op = Object.freeze({ lease: lease.id, id: randomUUID() })
          this.#ledger.record(op)
          try { await data!.create(op, kind) }
          catch { /* The response may have been lost. Never repeat a create. */ }
          if (await data!.lookup(op) !== 'owned') throw new Error('Unconfirmed create')
          entry.handles.records.push(op.id)
          check()
        }
      }
      return structuredClone(entry.handles)
    } catch {
      entry.busy = false
      const receipt = await this.release(lease)
      if (!receipt.clean) throw new Error('Cleanup incomplete for ' + lease.id)
      if (signal?.aborted) throw new Error('Provisioning cancelled')
      throw new Error('Fixture unavailable — verify identity, account availability and reauthenticate')
    } finally { entry.busy = false }
  }

  #activeLease(lease: TargetLease) {
    const entry = this.#active.get(lease.id)
    if (!entry || entry.busy || hash(entry.lease) !== hash(TargetLease.parse(lease)) ||
        lease.verification !== this.#verified?.verification ||
        (entry.session?.expires ?? lease.expires) <= Date.now()) throw new Error('Reauthenticate')
    return entry
  }

  activeSession(lease: TargetLease) {
    const entry = this.#activeLease(lease)
    return structuredClone({ config: this.#config, state: entry.session?.state,
      ...entry.handles })
  }

  async verifySession(lease: TargetLease, state: unknown) {
    const session = this.#activeLease(lease).session
    if (session) session.expires = Math.min(lease.expires, await session.verify(state))
    this.#activeLease(lease)
  }

  writeSession(lease: TargetLease, path: string) {
    const entry = this.#activeLease(lease)
    if (!entry.session) throw new Error('Reauthenticate')
    writeFileSync(path, JSON.stringify({ state: entry.session.state, expires: entry.session.expires, role: lease.role, tenant: lease.tenant,
      ...entry.handles }), { mode: 0o600, flag: 'wx' })
    return entry.session.expires
  }

  async release(input: TargetLease): Promise<CleanupReceipt> {
    const lease = TargetLease.parse(input)
    const entry = this.#active.get(lease.id)
    if (!entry) {
      if (!this.#released.has(hash(lease)) && !this.#ledger.completed(lease))
        throw new Error('Cleanup requires the active target or recovery')
      return { version: 1, lease: lease.id, clean: true, pending: [] }
    }
    if (entry.busy || hash(entry.lease) !== hash(lease)) throw new Error('Invalid or busy lease')
    entry.busy = true
    entry.session = undefined
    try {
      const receipt: CleanupReceipt = entry.reserved ? await this.#cleanup(lease.id, entry.data)
        : { version: 1, lease: lease.id, clean: true, pending: [] }
      if (receipt.clean) {
        if (!entry.reserved) this.#released.add(hash(lease))
        this.#active.delete(lease.id)
      }
      return receipt
    } finally { entry.busy = false }
  }

  // Run only after the original worker has stopped. Never repeat a create.
  async recover(role: string) {
    await this.verify({ role })
    const { account, scope, binding } = this.#binding(role)
    const lease = this.#ledger.recover(account, scope)
    const writes = this.#ledger.pending(lease).length > 0
    if (writes && this.#config.mode !== 'isolated-writes') throw new Error('Disposable target required')
    const { data } = await this.#login(binding, writes).catch(() => { throw new Error('Reauthenticate') })
    return this.#cleanup(lease, data)
  }

  async #cleanup(lease: string, data?: DataAdapter): Promise<CleanupReceipt> {
    const pending: string[] = []
    for (const id of this.#ledger.pending(lease)) {
      const op = Object.freeze({ lease, id })
      try {
        if (!data) throw new Error()
        const ownership = await data.lookup(op)
        if (ownership === 'owned') {
          try { await data.deleteOwned(op) }
          catch { /* Confirm absence independently of the delete response. */ }
          if (await data.lookup(op) !== 'absent') throw new Error()
        } else if (ownership !== 'absent' && ownership !== 'foreign') throw new Error()
        this.#ledger.confirm(op)
      } catch { pending.push(id) }
    }
    this.#ledger.finish(lease, !pending.length)
    return { version: 1, lease, clean: !pending.length, pending }
  }
}
