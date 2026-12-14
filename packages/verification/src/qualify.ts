import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual as equal } from 'node:util'
import { verifyCandidate } from '@tickettest/authoring'
import {
  EvidencePacket,
  Finding,
  ObservationProof,
  ProofPlan,
  RunReport,
  type CandidateBundle,
  type Deployment,
  type Matrix,
  type ProofRun,
  type Recording,
} from '@tickettest/contracts'
import { Artifacts } from '@tickettest/core'
import { redact, workspacePath } from '@tickettest/platform'
import { compare } from './compare.js'
import { playback } from './video.js'

export interface Trial {
  run: string
  data: string
  deployment: Deployment
  matrix: Matrix
  fault?: string
}
export interface ProofHost {
  permit(trial: Trial): Promise<boolean>
  probe(trial: Trial, control: string): Promise<{ deployment: Deployment; passed: boolean }>
  execute(
    trial: Trial,
    candidate: CandidateBundle,
  ): Promise<{
    report: RunReport
    observations: ObservationProof[]
    cleanup: string | null
    data: string
  }>
}

function position(source: string, line: number, column: number) {
  const lines = source.split('\n')
  if (line < 1 || line > lines.length || column < 1 || column > lines[line - 1]!.length) return -1
  return lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, column - 1)
}

function inspect(candidate: CandidateBundle, plan: ProofPlan, run: ProofRun, matrix: Matrix) {
  const { report, observations, gaps, project, deployment } = run
  const videos: Recording[] = []
  if (!report) return videos
  const { build, url } = deployment
  const expected = candidate.expected.filter((t) => t.project === project)
  const sameInventory = (items: RunReport['expected']) =>
    items.length === expected.length &&
    expected.every((t) =>
      items.some(
        (a) => t.id === a.id && t.browser === a.browser && t.path === a.path && t.project === a.project,
      ),
    )
  const failed = report.attempts.filter((a) => a.status === 'failed')
  if (
    report.digest !== candidate.bundle.digest ||
    report.target.build !== build ||
    report.target.url !== url ||
    !equal(matrix, report.matrix) ||
    !sameInventory(report.expected) ||
    !sameInventory(report.attempts) ||
    report.errors.length ||
    report.verdict !== (failed.length ? 'failed' : 'passed') ||
    report.attempts.some(
      (a) =>
        a.retry ||
        a.expectedStatus !== 'passed' ||
        (a.status === 'passed'
          ? a.errors.length
          : a.status !== 'failed' || !a.assertion || a.errors.length !== 1),
    )
  )
    gaps.push('Invalid execution, inventory or first attempt')
  const used = new Set<ObservationProof>()
  for (const [i, check] of plan.checks.entries()) {
    const test = expected.find((t) => t.path === check.path && t.title === check.title)!
    const attempt = report.attempts.find((a) => a.id === test.id && !a.retry)
    const source = readFileSync(workspacePath(candidate.bundle.root, check.path), 'utf8')
    const site = candidate.sites![i]!
    const step = attempt?.steps?.find((s) => {
      const offset = position(source, s.location.line, s.location.column)
      return s.location.file === check.path && offset >= site.start && offset < site.end
    })
    const observation = observations.find(
      (o) => o.id === test.id && !o.retry && o.assertion === check.assertion,
    )
    if (!observation || !step || attempt?.title !== test.title) {
      const failure = attempt?.steps?.find((s) => s.failed)?.location
      const unreached =
        failure?.file === check.path && position(source, failure.line, failure.column) < site.start
      const reason = step
        ? 'Missing assertion evidence'
        : unreached
          ? 'Unreached after ' + attempt?.assertion
          : 'Setup or assertion unavailable'
      // A baseline stops at the intended failure. Later checks still need a clean candidate run.
      if (!run.contrast || !unreached || step || observation?.status === 'passed')
        gaps.push([check.ac, reason, ...check.prerequisites].join(' / '))
      if (!observation)
        observations.push({
          id: test.id,
          retry: 0,
          assertion: check.assertion,
          actual: reason,
          status: step ? (step.failed ? 'failed' : 'passed') : unreached ? 'unreached' : 'setup',
          strength: 'indirect',
          coverage: 'unobservable',
          gap: reason,
          video: check.channel === 'api' ? 'inapplicable' : [],
        })
      continue
    }
    used.add(observation)
    if (
      observation.status !== (step.failed ? 'failed' : 'passed') ||
      observation.coverage !== 'complete' ||
      observation.gap
    )
      gaps.push(check.ac + ' ' + (observation.gap ?? 'Observation disagrees with execution'))
    if (
      step.failed &&
      (attempt.status !== 'failed' ||
        !equal(step.location, attempt.location) ||
        check.path !== plan.anchor.path ||
        check.title !== plan.anchor.title ||
        check.assertion !== plan.anchor.assertion)
    )
      gaps.push('Unexpected failure anchor')
    if (check.channel !== 'browser' && !observation.request) gaps.push('Missing request evidence')
    if (check.channel === 'api' && observation.request) {
      const { method, route, status } = observation.request
      const [, path, code] = check.assertion.match(/get\(['"]([^'"]+)['"]\).*toBe\((\d+)\)/) ?? []
      if (method !== 'GET' || path !== route || (Number(code) === status) === step.failed)
        gaps.push('Request does not match executed check')
    }
    const clips = observation.video
    if (check.channel === 'api') {
      if (clips !== 'inapplicable') gaps.push('Expected API-only evidence')
    } else if (
      check.channel === 'mixed' ||
      candidate.proposal.selections.some((s) => s.path === check.path && s.mode === 'temporary') ||
      (clips !== 'inapplicable' && clips.length)
    ) {
      const files = attempt.attachments.filter((a) => a.contentType === 'video/webm')
      const pages = attempt.pages ?? []
      if (
        clips === 'inapplicable' ||
        !clips.length ||
        !files.length ||
        files.some((f) => !f.bytes) ||
        pages.length !== files.length ||
        !pages.some((start, i) =>
          clips.some(
            (c) =>
              c.video.digest === files[i]!.digest &&
              c.startMs <= step.startMs - start &&
              c.endMs >= step.endMs - start,
          ),
        ) ||
        files.some((f) => !clips.some((c) => c.video.digest === f.digest)) ||
        clips.some((c) => !files.some((f) => c.video.digest === f.digest && c.video.bytes === f.bytes))
      )
        gaps.push('Missing or mismatched page recording')
      else videos.push(...clips)
    }
  }
  if (observations.some((o) => !used.has(o) && !['unreached', 'setup'].includes(o.status)))
    gaps.push('Unexpected observation')
  for (const a of failed)
    if (
      !observations.some(
        (o) => o.id === a.id && o.status === 'failed' && o.assertion === plan.anchor.assertion,
      )
    )
      gaps.push('Failure outside intended assertion')
  return videos
}

export async function qualify(
  input: CandidateBundle,
  value: ProofPlan,
  host: ProofHost,
  store: Artifacts,
  extra: Finding[] = [],
) {
  const candidate = verifyCandidate(input)
  const plan = ProofPlan.parse(value)
  const { checks, anchor, deployment, contrast } = plan
  const { proposal, ticket, blocked, matrix } = candidate
  const findings = Finding.array().parse(extra)
  const metadata = JSON.stringify([plan, findings])
  if (redact(metadata) !== metadata) throw new Error('Unsafe proof metadata')
  if (
    candidate.digest !== plan.candidate ||
    candidate.source !== plan.source ||
    !matrix.projects.length ||
    candidate.sites?.some(
      (s, i) =>
        s.role !== deployment.role ||
        s.api !== (checks[i]?.channel === 'api') ||
        s.ac !== checks[i]?.ac ||
        s.expected !== checks[i]?.expected,
    ) ||
    !candidate.sites ||
    candidate.sites.length !== checks.length ||
    checks.length !== proposal.bindings.length ||
    checks.some(
      ({ ac, source, expected, channel, prerequisites, ...binding }, i) =>
        !equal(binding, proposal.bindings[i]),
    ) ||
    !proposal.bindings.some((b) => equal(b, anchor)) ||
    findings.some((f) => f.ticket !== ticket)
  )
    throw new Error('Invalid handoff or assertion plan')
  for (const f of findings)
    if (f.evidence && !store.read(f.evidence).length) throw new Error('Empty evidence')
  if (contrast) {
    const inputs = ({ build, services, url, environment, ...rest }: Deployment) => rest
    if (
      !equal(inputs(contrast.deployment), inputs(deployment)) ||
      (contrast.kind === 'historical' && contrast.deployment.build === deployment.build) ||
      (contrast.kind === 'simulation' &&
        (contrast.deployment.build !== deployment.build ||
          !equal(contrast.deployment.services, deployment.services)))
    )
      throw new Error('Incomparable contrast')
  }
  const runs: ProofRun[] = []
  const primary = matrix.projects[0]!
  const projects = [primary, primary, ...matrix.projects]
  if (contrast) projects.unshift(primary)
  for (const [index, project] of projects.entries()) {
    const against = index === 0 ? contrast : undefined
    const target = against?.deployment ?? deployment
    const selection = { ...matrix, projects: [project] }
    const run: ProofRun = {
      run: randomUUID(),
      data: randomUUID(),
      deployment: target,
      project,
      contrast: !!against,
      control: false,
      cleanup: null,
      observations: [],
      gaps: [],
    }
    runs.push(run)
    const trial: Trial = {
      run: run.run,
      data: run.data,
      deployment: target,
      matrix: selection,
      fault: against?.kind === 'simulation' ? against.fault : undefined,
    }
    try {
      if ((await host.permit(structuredClone(trial))) !== true) {
        run.gaps.push('Target permission missing')
        break
      }
      const probe = await host.probe(structuredClone(trial), plan.control)
      if (probe.passed !== true || !equal(probe.deployment, target)) {
        run.gaps.push('Control or deployment mismatch')
        break
      }
      run.control = true
      const result = await host.execute(structuredClone(trial), verifyCandidate(candidate))
      run.report = RunReport.parse(result.report)
      for (const a of run.report.attempts) a.errors = a.errors.map(() => 'Execution failure')
      run.report.errors = run.report.errors.map(() => 'Infrastructure failure')
      run.cleanup = result.cleanup?.trim() || null
      run.observations = ObservationProof.array().parse(result.observations)
      if (redact(JSON.stringify(run.observations)) !== JSON.stringify(run.observations)) {
        run.observations = []
        run.gaps.push('Unsafe observation withheld')
      }
      if (result.data !== run.data || !run.cleanup) {
        run.gaps.push('Unconfirmed data isolation or cleanup')
        break
      }
      verifyCandidate(candidate)
      const videos = inspect(candidate, plan, run, selection)
      if (videos.length) {
        try {
          await playback(store, videos)
        } catch {
          run.gaps.push('Unavailable or corrupt recording')
        }
      }
    } catch {
      run.gaps.push('Execution or evidence unavailable')
      break
    }
  }
  const comparison = compare(runs, contrast?.kind)
  const incomplete =
    !!blocked.length ||
    comparison === 'inconclusive' ||
    comparison === 'unstable' ||
    runs.length !== projects.length
  const failed = runs.some((r) => !r.contrast && r.report?.attempts.some((a) => a.status === 'failed'))
  const packet = EvidencePacket.parse({
    ticket,
    plan,
    bundle: candidate.bundle.digest,
    blocked,
    runs,
    findings,
    comparison,
    incomplete,
    verdict: failed ? 'failed' : incomplete ? 'incomplete' : 'passed',
  })
  const json = JSON.stringify(packet)
  if (redact(json) !== json) throw new Error('Unsafe evidence')
  const ref = store.put(Buffer.from(json))
  return { packet, ref }
}
