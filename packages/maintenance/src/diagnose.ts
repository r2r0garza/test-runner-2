import { isDeepStrictEqual as equal } from 'node:util'
import { EvidencePacket, FailureGroup, MaintenanceAttempt, type ArtifactRef } from '@tickettest/contracts'
import { Artifacts } from '@tickettest/core'
import { redact } from '@tickettest/platform'
import type { Broker } from '@tickettest/sessions'

const experiments = {
  data: 'Rebuild the fixture and verify its preconditions before replay.',
  environment: 'Probe the deployment, role and flags before replay.',
  prerequisite: 'Run the failed prerequisite alone before exercising dependent checks.',
  locator: 'Check unique element identity and replay all callers with the original assertions.',
  assertion: 'Compare the unchanged assertion on the last good and current builds with controls.',
  timeout: 'Repeat on fresh data and compare checkpoint timing.',
  unknown: 'Collect the first failed checkpoint with controls on a fresh run.',
}

// Only the frozen anchor can establish a product mismatch. Unreached checks stay inconclusive.
export function anchorAttempts(store: Artifacts, evidence: ArtifactRef, changes: string[]) {
  const { plan, runs, ticket, bundle } = EvidencePacket.parse(JSON.parse(store.read(evidence).toString()))
  const binding = plan.anchor
  const check = plan.checks.find(({ ac, source, expected, channel, prerequisites, ...b }) =>
    equal(b, binding),
  )
  if (!check) throw new Error('Missing anchor')
  return runs
    .filter((r) => !r.contrast)
    .map((r) => {
      const attempt = r.report?.attempts.find(
        (a) =>
          a.retry === 0 && a.path === binding.path && a.title === binding.title && a.project === r.project,
      )
      const observation = r.observations.find(
        (o) => o.id === attempt?.id && !o.retry && o.assertion === binding.assertion,
      )
      let failure: MaintenanceAttempt['failure'] = null
      if (!r.control) failure = { category: 'prerequisite', checkpoint: plan.control }
      else if (
        !r.cleanup ||
        r.gaps.length ||
        !attempt ||
        !observation ||
        observation.coverage !== 'complete' ||
        observation.status !== attempt.status
      )
        failure = { category: 'unknown', checkpoint: attempt?.assertion ?? 'Incomplete execution' }
      else if (attempt.status === 'failed')
        failure = { category: 'assertion', checkpoint: attempt.assertion ?? binding.assertion }
      return MaintenanceAttempt.parse({
        ticket,
        binding,
        project: r.project,
        deployment: r.deployment,
        bundle,
        run: r.run,
        seed: r.data,
        evidence,
        expected: check.expected,
        observed: observation?.actual ?? 'Unreached',
        failure,
        changes,
      })
    })
}

function comparable(a: MaintenanceAttempt, b: MaintenanceAttempt) {
  const scope = ({ build, services, url, ...rest }: MaintenanceAttempt['deployment']) => rest
  return (
    a.ticket === b.ticket &&
    a.project === b.project &&
    equal(a.binding, b.binding) &&
    a.expected === b.expected &&
    equal(scope(a.deployment), scope(b.deployment))
  )
}

function summary(input: MaintenanceAttempt, store: Artifacts) {
  const attempt = MaintenanceAttempt.parse(input)
  if (!store.read(attempt.evidence).length) throw new Error('Empty evidence')
  return MaintenanceAttempt.parse(
    JSON.parse(JSON.stringify(attempt, (_, value) => (typeof value === 'string' ? redact(value) : value))),
  )
}

// History precedes this batch. A later success must never become its own baseline.
export function diagnose(
  store: Artifacts,
  attempts: MaintenanceAttempt[],
  history: MaintenanceAttempt[] = [],
) {
  const batch = attempts.map((a) => summary(a, store))
  const prior = history.map((a) => summary(a, store))
  const groups = new Map<string, FailureGroup>()
  const seen = new Set<MaintenanceAttempt>()
  for (const first of batch) {
    if (!first.failure || seen.has(first)) continue
    const { ticket, project, binding, deployment, failure } = first
    const { category, checkpoint } = failure
    const signature = { ...failure, claim: binding.claim, project }
    const same = batch.filter(
      (a) => comparable(a, first) && a.bundle === first.bundle && equal(a.deployment, deployment),
    )
    for (const a of same) seen.add(a)
    const unstable = same.some((a) => !equal(a.failure, failure) || a.observed !== first.observed)
    const lastGood = prior.findLast((a) => !a.failure && comparable(a, first))
    const replay = binding.path.startsWith('tests/temporary/')
      ? null
      : ['tickettest', 'replay', '.', '--trusted-local', '--project=' + project, binding.path]
    const key = JSON.stringify([
      deployment,
      project,
      checkpoint,
      category,
      ['data', 'environment', 'prerequisite'].includes(category) ? null : [ticket, binding, first.bundle],
    ])
    let group = groups.get(key)
    if (!group) {
      group = { cause: category, experiment: experiments[category], incidents: [] }
      groups.set(key, group)
    }
    if (unstable) group.experiment = 'Repeat with isolated data and compare order, timing and controls.'
    let assessment: FailureGroup['incidents'][number]['assessment']
    if (unstable) assessment = 'unstable'
    else if (category === 'locator') assessment = 'test-drift'
    else if (category === 'assertion') assessment = lastGood ? 'possible-regression' : 'possible-defect'
    else assessment = category
    group.incidents.push({
      ticket,
      signature,
      first,
      lastGood,
      assessment,
      unstable,
      replay,
      reruns: same.filter((a) => a !== first),
    })
  }
  return Array.from(groups.values(), (value) => {
    const group = FailureGroup.parse(value)
    return { group, ref: store.put(Buffer.from(JSON.stringify(group))) }
  })
}

export async function hypotheses(broker: Broker, input: FailureGroup) {
  const { cause, incidents } = FailureGroup.parse(input)
  const sources = new Map([
    [
      'instructions',
      'Rank possible causes and suggest one discriminating experiment. Do not change the test or decide the verdict.',
    ],
    [
      'failure',
      JSON.stringify({
        cause,
        incidents: incidents.map(({ first, unstable, lastGood }) => ({
          expected: redact(first.expected),
          observed: redact(first.observed),
          changes: first.changes.map(redact),
          previous: lastGood && redact(lastGood.observed),
          unstable,
        })),
      }),
    ],
  ])
  const result = await broker.propose({
    ticket: incidents[0]!.ticket,
    role: 'diagnostician',
    sources,
    allowedInputs: [...sources.keys()],
    repair: false,
  })
  return result.findings
}

export function staleTest(
  store: Artifacts,
  input: MaintenanceAttempt,
  change?: {
    claim: string
    appliesTo: MaintenanceAttempt['deployment']
    evidence: ArtifactRef
    action: 'replace' | 'retire'
  },
) {
  const first = summary(input, store)
  if (first.failure?.category !== 'assertion') throw new Error('Investigate prerequisites first')
  const applicable =
    change &&
    ['replace', 'retire'].includes(change.action) &&
    change.evidence.digest !== first.evidence.digest &&
    change.claim === first.binding.claim &&
    equal(change.appliesTo, first.deployment) &&
    store.read(change.evidence).length > 0
  return {
    assertion: first.binding.assertion,
    current: first.observed,
    original: first.evidence,
    requirement: applicable ? change.evidence : undefined,
    action: applicable ? change.action : 'investigate',
    route: '006',
    reviewRequired: true,
  }
}
