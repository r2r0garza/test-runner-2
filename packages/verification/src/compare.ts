import { type Comparison, type EvidencePacket, type ProofRun } from '@tickettest/contracts'

export function compare(runs: ProofRun[], kind?: 'historical' | 'simulation'): Comparison {
  if (
    !runs.length ||
    runs.some(
      (r) => !r.control || !r.cleanup || r.gaps.length || !r.report || r.report.verdict === 'incomplete',
    )
  )
    return 'inconclusive'
  const baseline = runs.find((r) => r.contrast)
  const current = runs.filter((r) => !r.contrast)
  if (
    new Set(runs.map((r) => r.report?.playwright)).size !== 1 ||
    new Set(runs.map((r) => r.report?.digest)).size !== 1 ||
    new Set(runs.map((r) => r.data)).size !== runs.length ||
    !current.length ||
    !!baseline !== !!kind
  )
    return 'inconclusive'
  for (const group of Map.groupBy(current, (r) => r.project).values()) {
    if (new Set(group.map((r) => r.report!.verdict)).size > 1) return 'unstable'
  }
  if (current.some((r) => r.report!.verdict === 'failed'))
    return baseline?.report?.verdict === 'passed' ? 'regression' : 'triage'
  if (!baseline) return 'unproven'
  if (baseline.report!.verdict === 'passed') return 'both-green'
  return kind === 'historical' ? 'verified' : 'simulated'
}

export function review(packet: EvidencePacket) {
  const { plan, runs, findings, blocked, comparison, verdict, incomplete } = packet
  const current = runs.filter((r) => !r.contrast)
  const checks = plan.checks.map((check) => {
    const results = current.flatMap((r) =>
      r.observations.filter(
        (o) =>
          o.assertion === check.assertion &&
          r.report?.attempts.some((a) => a.id === o.id && a.path === check.path && a.title === check.title),
      ),
    )
    return {
      ...check,
      results,
      passed:
        results.length === current.length &&
        current.length >= 3 &&
        current.every((r) => r.control && r.cleanup && !r.gaps.length) &&
        results.every((o) => o.status === 'passed' && o.coverage === 'complete' && !o.gap),
    }
  })
  const required = checks.filter((c) => !c.impact)
  return {
    verdict,
    incomplete,
    comparison,
    blocked,
    deployment: plan.deployment,
    criteria: Array.from(
      Map.groupBy(required, (c) => c.ac),
      ([ac, behaviors]) => ({ ac, behaviors, passed: behaviors.every((b) => b.passed) }),
    ),
    regressions: checks.filter((c) => c.impact),
    firstFailure: current.flatMap((r) => r.report?.attempts ?? []).find((a) => a.status === 'failed'),
    evidence: runs,
    findings: findings.map((f) => ({
      ...f,
      recommendation: f.result === 'failed' && f.evidence ? 'separate bug' : 'observation',
    })),
  }
}
