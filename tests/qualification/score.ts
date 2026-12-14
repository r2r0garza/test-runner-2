import type { Attempt, RunReport } from '@tickettest/contracts'
import { qualified } from '@tickettest/runner'

// Scoring key stays outside the consumer checkout and any ticket projection.
export const paths = ['tests/gh-library-17.spec.ts', 'tests/ado-books-42.spec.ts', 'tests/temporary.spec.ts']
const checks = [
  { id: 'GH-17', path: paths[0]!, lines: [7, 8, 10, 13] },
  { id: 'ADO-42', path: paths[1]!, lines: [7, 9, 11, 12] },
  { id: 'GH-81', path: paths[2]!, lines: [5, 8, 10, 11, 13, 14, 16] },
  { id: 'ADO-82', path: paths[2]!, lines: [21, 22, 24, 26, 28] },
  { id: 'GH-83', path: paths[2]!, lines: [33] },
]
const faults = {
  encoding: ['GH-17', 7, 'BUG1 literal title survives submit'],
  bookmark: ['GH-17', 13, 'BUG1 bookmark restores exact result'],
  clear: ['ADO-42', 9, 'AC1 clear restores catalog'],
} as const
export const jobs = ['fixed', 'repeat', 'encoding', 'bookmark', 'clear', 'temporary'] as const
export type Job = (typeof jobs)[number]
export type Sample = { report: RunReport; start: number; end: number; digest: string }
const ratio = (numerator: number, denominator: number) => ({ numerator, denominator })

function matches(a: Attempt, check: (typeof checks)[number], fault?: (typeof faults)[keyof typeof faults]) {
  const failed = fault?.[0] === check.id
  const lines = failed ? check.lines.slice(0, check.lines.indexOf(fault[1]) + 1) : check.lines
  return (
    qualified(a) &&
    a.status === (failed ? 'failed' : 'passed') &&
    (!failed ||
      (a.assertion === fault[2] &&
        a.location?.line === fault[1] &&
        a.location.file === check.path &&
        a.errors.length === 1)) &&
    a.steps?.length === lines.length &&
    a.steps.every(
      (s, i) =>
        s.location.file === check.path &&
        s.location.line === lines[i] &&
        s.failed === (failed && i === lines.length - 1),
    )
  )
}

export function inspect(job: Job, sample: Sample, browser: string) {
  const { report, start, end, digest } = sample
  const required = checks.filter((c) => (c.path === paths[2]) === (job === 'temporary'))
  const fault = Object.hasOwn(faults, job) ? faults[job as keyof typeof faults] : undefined
  if (
    report.matrix.projects.length !== 1 ||
    report.matrix.projects[0] !== browser ||
    report.matrix.paths.length !== new Set(required.map((c) => c.path)).size ||
    required.some((c) => !report.matrix.paths.includes(c.path)) ||
    new Set(report.attempts.map((a) => a.id)).size !== required.length ||
    report.errors.length ||
    report.digest !== digest ||
    report.target.build !== (job === 'repeat' ? 'fixed' : job) ||
    report.verdict !== (fault ? 'failed' : 'passed') ||
    report.expected.length !== required.length ||
    report.attempts.length !== required.length ||
    new Set(report.expected.map((a) => a.id)).size !== required.length
  )
    return false
  return required.every((c) => {
    const a = report.attempts.find((x) => x.title?.startsWith(c.id + ' ') && x.path === c.path)
    return (
      a &&
      (job !== 'temporary' ||
        a.attachments.filter((f) => f.contentType === 'video/webm' && f.bytes > 0).length === 1) &&
      a.browser === browser &&
      a.project === browser &&
      report.expected.some(
        (e) => e.id === a.id && e.path === a.path && e.browser === browser && e.project === browser,
      ) &&
      Date.parse(a.started) >= start &&
      Date.parse(a.started) <= end &&
      // Playwright measures elapsed time separately from the worker's wall clock.
      a.durationMs <= end - start &&
      matches(a, c, fault)
    )
  })
}

export function score(
  samples: Partial<Record<Job, Sample>>,
  browser: string,
  playable: Set<string>,
  blockedSince: number,
  now: number,
  selected: string[],
  reviews: { minutes: number; usd: number; elapsedMs: number }[] = [],
) {
  const passed = jobs.filter(
    (j) =>
      samples[j] &&
      inspect(j, samples[j], browser) &&
      (j === 'temporary' || samples[j].digest === samples.fixed?.digest) &&
      (j !== 'repeat' || (samples.fixed && samples[j].start >= samples.fixed.end)),
  )
  const fixed = samples.fixed?.report
  const repeat = samples.repeat?.report
  const repeated =
    fixed?.digest === repeat?.digest
      ? (fixed?.attempts ?? []).filter(
          (a) => qualified(a) && repeat?.attempts.some((b) => b.id === a.id && qualified(b)),
        )
      : []
  const mixed = repeated.filter((a) => repeat?.attempts.some((b) => b.id === a.id && b.status !== a.status))
  const unresolved = checks.filter((c) =>
    c.path === paths[2]
      ? !passed.includes('temporary') || !playable.has(c.id)
      : !passed.includes('fixed') || !passed.includes('repeat') || fixed?.digest !== repeat?.digest,
  )
  const completed = checks.length - unresolved.length
  const detections = passed
    .filter((j) => Object.hasOwn(faults, j))
    .map((j) => samples[j]!.report.attempts.find((a) => a.status === 'failed')!)
  const misses = detections.filter((a) => !selected.includes(a.path))
  const alarms = jobs
    .flatMap((j) => (samples[j]?.report.verdict === 'failed' ? samples[j].report.attempts : []))
    .filter((a) => qualified(a) && a.status === 'failed' && !detections.includes(a))
  const required = checks.flatMap((c) => c.lines.map((line) => c.id + '@' + line))
  const gaps = unresolved.flatMap((c) => c.lines.map((line) => c.id + '@' + line))
  const runtimes = jobs
    .flatMap((j) => (samples[j] ? [samples[j].end - samples[j].start] : []))
    .sort((a, b) => a - b)
  const elapsed = reviews.map((r) => r.elapsedMs).sort((a, b) => a - b)
  const percentile = (values: number[], n: number) => values[Math.ceil(values.length * n) - 1] ?? null
  return {
    passed,
    ok: passed.length === jobs.length && !unresolved.length && !misses.length,
    completeness: ratio(completed, checks.length),
    completion: ratio(completed, checks.length + 1),
    coverage: ratio(required.length - gaps.length, required.length + 1),
    unresolved: [...gaps, 'GH-84'],
    blocked: [{ id: 'GH-84', ageMs: now - blockedSince }],
    rejected: [{ id: 'ADO-85', duplicateOf: 'ADO-42' }],
    sensitivity: ratio(detections.length, Object.keys(faults).length),
    falseAlarms: ratio(alarms.length, detections.length + alarms.length),
    inconclusive: jobs.filter((j) => !samples[j] || samples[j].report.verdict === 'incomplete'),
    instability: ratio(mixed.length, repeated.length),
    selectionMisses: ratio(misses.length, detections.length),
    replay: { jobs: runtimes.length, p50Ms: percentile(runtimes, 0.5), p95Ms: percentile(runtimes, 0.95) },
    reviewed: reviews.length,
    reviewerMinutes: reviews.length ? reviews.reduce((s, r) => s + r.minutes, 0) : null,
    authoringUSD: reviews.length ? reviews.reduce((s, r) => s + r.usd, 0) : null,
    p50Ms: percentile(elapsed, 0.5),
    p95Ms: percentile(elapsed, 0.95),
  }
}
