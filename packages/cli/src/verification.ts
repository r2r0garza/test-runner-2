import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { author, context, stage, verifyCandidate, type Host, type Job } from '@tickettest/authoring'
import { type CandidateBundle, type ProofPlan, type Snapshot, type SpecProposal } from '@tickettest/contracts'
import { Artifacts, digest, type Journal } from '@tickettest/core'
import { workspacePath } from '@tickettest/platform'
import { Broker, ManualSession, claude, codex, copilot } from '@tickettest/sessions'
import { moduleURL, resolveURL } from '@tickettest/targets'
import { promote, qualify, recover, type ProofHost, type PromotionHost } from '@tickettest/verification'
import { checkpoint, hash, save, ticket, verdict, type Checkpoint } from './checkpoint.js'
import { Stop, type Result } from './output.js'
import type { AppContext } from './workspace.js'

export function session(root: string, route: string): import('@tickettest/contracts').Session {
  switch (route) {
    case 'manual':
      return new ManualSession(root)
    case 'codex':
      return codex()
    case 'claude':
      return claude()
    case 'copilot':
      return copilot()
    default:
      throw new Stop('invalid_config', 'Unknown provider')
  }
}

// Only a trusted suite can supply isolation, semantic review and real deployment controls.
export interface SuiteHost extends Host, ProofHost, PromotionHost {
  inputs: Omit<Job, 'root' | 'ref' | 'contract' | 'target'>
  propose(input: ReturnType<typeof context>): Promise<SpecProposal>
  plan(candidate: CandidateBundle): Promise<ProofPlan>
}
const adapter = 'testing/verification.mjs'
export function storeFor(root: string) {
  const dir = workspacePath(root, '.tickettest/verification')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return new Artifacts(dir)
}

async function openHost(app: AppContext, snapshot: Snapshot, state: Checkpoint) {
  const { root, profile } = app
  const target = state.target
  if (!target || !Object.hasOwn(profile.targets, target) || !existsSync(workspacePath(root, adapter)))
    throw new Stop('blocked', 'Select --against and configure testing/verification.mjs')
  const hostDigest = digest(readFileSync(workspacePath(root, adapter)))
  const store = storeFor(root)
  const module = await import(moduleURL(root, adapter))
  const host: SuiteHost = await module.default({
    root,
    profile,
    target,
    role: state.role,
    snapshot,
    contract: state.contract,
    store,
  })
  const { deployment, permitted, source } = await host.current()
  if (
    !permitted ||
    source !== snapshot.revision ||
    deployment.app !== profile.app ||
    (state.role && deployment.role !== state.role) ||
    deployment.environment !== target ||
    deployment.url !== resolveURL(profile.targets[target]!).url
  )
    throw new Stop('blocked', 'Verify target permission, source and deployment')
  const job: Job = {
    ...host.inputs,
    root,
    ref: snapshot.ref,
    contract: state.contract,
    target: { url: deployment.url, build: deployment.build },
  }
  return { host, hostDigest, store, job, deployment }
}

export async function verify(
  app: AppContext,
  snapshot: Snapshot,
  state: Checkpoint,
  file: string,
  fresh: boolean,
  route?: string,
): Promise<Result> {
  const { host, store, job, hostDigest, deployment } = await openHost(app, snapshot, state)
  const input = context(job)
  let candidate = state.candidate
  if (fresh && candidate && !existsSync(candidate.bundle.root)) candidate = undefined
  if (!candidate || candidate.proposal.input !== input.input || state.host !== hostDigest) {
    console.error(
      JSON.stringify({ changes: input.allowedWrites, visibility: route ? [...input.sources.keys()] : [] }),
    )
    // Never keep a prior packet current after the authoring inputs change.
    Object.assign(state, { candidate: undefined, files: undefined, ref: undefined, host: undefined })
    save(file, JSON.stringify(state))
    const proposal = route
      ? await author(job, new Broker(job.root, { author: session(job.root, route) }))
      : { kind: 'proposal' as const, proposal: await host.propose(input) }
    if (proposal.kind !== 'proposal') return { status: 'blocked', next: proposal.kind }
    candidate = await stage(job, proposal.proposal, host)
    const paths = [
      ...candidate.proposal.changes.map((c) => c.path),
      ...candidate.helpers.filter((h) => h.decision === 'staged').map((h) => h.descriptor.path),
    ]
    state.files = paths.map((path) => ({
      path,
      before: job.files.get(path) ?? null,
      after: readFileSync(workspacePath(candidate!.bundle.root, path), 'utf8'),
    }))
    Object.assign(state, { candidate, host: hostDigest, ref: undefined })
    save(file, JSON.stringify(state))
  }
  if (!state.ref || fresh) {
    if (state.ref) {
      state.ref = undefined
      save(file, JSON.stringify(state))
    }
    const plan = await host.plan(verifyCandidate(candidate))
    if (hash(plan.deployment) !== hash(deployment)) throw new Stop('blocked', 'Deployment changed')
    const { packet, ref } = await qualify(candidate, plan, host, store)
    state.ref = ref
    save(file, JSON.stringify(state))
    return { status: verdict(packet), verdict: packet.verdict, comparison: packet.comparison }
  }
  return { status: 'blocked', next: 'review' }
}

export async function accept(
  app: AppContext,
  journal: Journal,
  snapshot: Snapshot,
  state: Checkpoint,
  reviewer: string,
  expected: string,
): Promise<{ paths: string[]; lane: string }> {
  const { candidate, ref } = state
  if (!candidate || !ref) throw new Stop('blocked', 'Run verification before accepting')
  const { host, store, job, hostDigest } = await openHost(app, snapshot, state)
  if (state.host !== hostDigest) throw new Stop('blocked', 'Verification host changed')
  if ((await recover(app.root)).length) throw new Stop('blocked', 'Resolve interrupted promotion conflicts')
  return promote(
    job,
    candidate,
    store,
    ref,
    {
      candidate: candidate.digest,
      source: snapshot.revision,
      packet: ref.digest,
      decision: 'accept',
      reviewer,
    },
    {
      replay: (...args) => host.replay(...args),
      async current() {
        const current = await host.current()
        const live = checkpoint(app, ticket(journal, snapshot.ref.canonical))
        if (
          !live.state ||
          hash(live.state) !== expected ||
          hash(live.previous) !== hash(state.contract) ||
          digest(readFileSync(workspacePath(app.root, adapter))) !== hostDigest
        )
          throw new Stop('blocked', 'Stale approval. Review the current digest')
        return current
      },
    },
  )
}
