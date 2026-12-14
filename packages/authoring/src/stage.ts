import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  CandidateBundle,
  HelperProposal,
  Matrix,
  SpecProposal,
  type CollectedTest,
  type ImmutableBundle,
} from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { checkBindings } from '@tickettest/helpers'
import { atomicWrite, redact, workspacePath } from '@tickettest/platform'
import { pinLocal } from '@tickettest/runner'
import { context, type Job } from './author.js'
import { inventory, typecheck, validate } from './validate.js'

export interface Host {
  // Review actor, seed, transitions, negative cases, impact paths and assertion semantics.
  review(proposal: SpecProposal, files: ReadonlyMap<string, string>): Promise<string>
  // Only list in verified isolation. Reject skipped or expected-failure tests.
  collect(bundle: ImmutableBundle, matrix: Matrix): Promise<CollectedTest[]>
}

function freshness(job: Job, files: Map<string, string>) {
  for (const path of files.keys()) {
    const file = workspacePath(job.root, path)
    const base = job.files.get(path)
    if (base === undefined ? existsSync(file) : !readFileSync(file).equals(Buffer.from(base)))
      throw new Error('Stale source ' + path)
  }
}

function seal({ digest: _, bundle: { root, ...bundle }, ...data }: CandidateBundle) {
  return digest(JSON.stringify({ ...data, bundle }))
}

export function verifyCandidate(value: unknown) {
  const candidate = CandidateBundle.parse(value)
  if (
    seal(candidate) !== candidate.digest ||
    pinLocal(candidate.bundle.root).digest !== candidate.bundle.digest
  )
    throw new Error('Changed candidate')
  return candidate
}

export async function stage(job: Job, input: SpecProposal, host: Host, timeoutMs = 90000) {
  const ctx = context(job)
  const proposal = SpecProposal.parse(input)
  const metadata = JSON.stringify([proposal, ctx.target, ctx.regressions, ctx.helpers])
  if (redact(metadata) !== metadata) throw new Error('Unsafe candidate metadata')
  const files = new Map(job.files)
  const { sites, ...selection } = validate(job, ctx, proposal, files)
  const matrix = Matrix.parse({ ...selection, timeoutMs })
  for (const [i, helper] of ctx.helpers.entries()) {
    const { descriptor, callers, base, decision } = helper
    const { path } = descriptor
    const patch = job.helpers[i]!.patch
    const prior = job.files.get(path)
    if (base !== (prior === undefined ? null : digest(prior)) || (!patch && decision !== 'reuse'))
      throw new Error('Stale helper base')
    if (patch) {
      const checked = HelperProposal.parse(patch)
      if (checked.path !== path) throw new Error('Wrong helper path')
      files.set(path, checked.contents)
    }
    if (
      descriptor.build !== ctx.target.build ||
      digest(files.get(path) ?? '') !== descriptor.digest ||
      !callers.length ||
      callers.some((p) => !matrix.paths.includes(p))
    )
      throw new Error('Stale helper binding')
    checkBindings(files, callers, descriptor)
  }
  freshness(job, files)
  const dir = mkdtempSync(join(tmpdir(), 'tickettest-candidate-'))
  try {
    const tree = join(dir, 'suite')
    mkdirSync(tree, { mode: 0o700 })
    for (const [path, source] of files) {
      if (
        !/^(?:package(?:-lock)?\.json|(?:playwright\.config|tsconfig)\.(?:ts|json)|(?:support|tests)\/[\w./-]+\.(?:ts|mjs|js))$/.test(
          path,
        ) ||
        /(^|\/)(?:\.|node_modules\/|test-results\/|playwright-report\/)/.test(path) ||
        redact(source) !== source
      )
        throw new Error('Unsafe consumer source ' + path)
      const file = workspacePath(tree, path)
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      writeFileSync(file, source, { flag: 'wx', mode: 0o600 })
    }
    typecheck(tree, matrix.paths)
    const bundle = { ...pinLocal(tree), trust: 'generated' as const }
    const review = await host.review(structuredClone(proposal), new Map(files))
    if (!review?.trim() || redact(review) !== review) throw new Error('Semantic review required')
    const collected = await host.collect({ ...bundle }, structuredClone(matrix))
    const expected = inventory(matrix, proposal, collected)
    freshness(job, files)
    if (ctx.input !== context(job).input) throw new Error('Changed inputs')
    const { ticket, contract, blocked, regressions, helpers, target } = ctx
    const candidate = CandidateBundle.parse({
      schema: 1,
      ticket,
      contract,
      blocked,
      regressions,
      helpers,
      proposal,
      target,
      matrix,
      expected,
      sites,
      source: job.contract.revision,
      review,
      bundle,
      observations: ctx.observations.map((o) => digest(JSON.stringify(o))),
      digest: digest(''),
    })
    candidate.digest = seal(candidate)
    verifyCandidate(candidate)
    atomicWrite(join(dir, 'manifest.json'), JSON.stringify(candidate))
    return candidate
  } catch (error) {
    rmSync(dir, { recursive: true, force: true })
    throw error
  }
}
