import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { Decision, type BehaviorContract } from '@tickettest/contracts'
import { Journal } from '@tickettest/core'
import { reconcile, saveContract, semanticDiff } from '@tickettest/intelligence'
import { anchorAttempts, diagnose, loadKnown, triage } from '@tickettest/maintenance'
import { workspacePath } from '@tickettest/platform'
import { diagnostics, html, outcomes } from '@tickettest/report'
import { recordingIndex, review } from '@tickettest/verification'
import { checkpoint, hash, packetFor, read, save, ticket, verdict } from './checkpoint.js'
import { Stop, type Result } from './output.js'
import { accept, storeFor } from './verification.js'
import { verifiedOwners } from './work.js'
import type { AppContext } from './workspace.js'

function diff(before: BehaviorContract | undefined, after: BehaviorContract) {
  return before
    ? semanticDiff(before, after)
    : { added: after.claims.map((c) => c.id), changed: [], removed: [] }
}

export async function inspect(
  command: string,
  app: AppContext,
  args: string[],
  dry: boolean,
): Promise<Result> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ticket: { type: 'string' },
      digest: { type: 'string' },
      decisions: { type: 'string' },
      reviewer: { type: 'string' },
      'trusted-local': { type: 'boolean' },
      against: { type: 'string' },
      workplace: { type: 'boolean' },
      timing: { type: 'boolean' },
      out: { type: 'string' },
    },
  })
  const id = values.ticket ?? positionals[0]
  if (
    !id ||
    positionals.length !== (values.ticket ? 0 : 1) ||
    (values.decisions && command !== 'review') ||
    (command === 'accept' &&
      (!values.digest || !values.reviewer || !values['trusted-local'] || !values.against))
  )
    throw new Error()
  const { root, profile } = app
  const changes =
    command === 'accept'
      ? ['reviewed specs and helpers', '.tickettest/promotion']
      : command === 'diagnose'
        ? ['restricted failure packets']
        : command === 'export'
          ? [values.out ?? 'sanitized report']
          : ['private review report', ...(values.decisions ? ['testing/contracts', 'testing/decisions'] : [])]
  if (dry) return { status: 'success', changes, reads: ['ticket, contract and evidence'], model: null }
  const j = new Journal(root)
  try {
    const snapshot = ticket(j, id)
    const { state, file, previous, key } = checkpoint(app, snapshot)
    const selection = ['--app', profile.app, '--ticket', id]
    const resume = ['tickettest', 'work', ...selection]
    if (!state) return { status: 'blocked', retry: 'Run work on this revision first', resume }
    const expected = hash(state)
    if (
      state.config !== hash(profile) ||
      hash(state.policy.verifiedOwners) !== hash(verifiedOwners(root)) ||
      (values.digest && values.digest !== expected) ||
      state.base !== (previous && hash(previous)) ||
      (values.against && values.against !== state.target)
    )
      throw new Stop('blocked', 'Stale review. Run work and review again')
    if (state.target) resume.push('--against', state.target)
    if (state.role) resume.push('--role', state.role)
    const { contract, candidate, investigations, ref } = state
    if (values.decisions) {
      if (!values.digest) throw new Stop('invalid_config', 'Supply --digest from review')
      const decisions = Decision.array().min(1).parse(read(values.decisions))
      const policy = { ...state.policy, verifiedOwners: verifiedOwners(root), projects: profile.projects }
      const updated = reconcile(snapshot, state.analysis, policy, contract, decisions)
      j.transaction(() => {
        const live = checkpoint(app, ticket(j, id))
        if (
          !live.state ||
          hash(live.state) !== expected ||
          live.state.base !== (live.previous && hash(live.previous))
        )
          throw new Stop('blocked', 'Stale decisions')
        saveContract(root, updated)
        save(
          file,
          JSON.stringify({
            ...state,
            contract: updated,
            base: hash(updated),
            policy,
            candidate: undefined,
            files: undefined,
            ref: undefined,
            host: undefined,
            investigations: [],
            summary: [],
          }),
        )
      })
      return { status: 'blocked', diff: diff(contract, updated), contract: updated, resume, next: 'work' }
    }
    const store = storeFor(root)
    const packet = packetFor(state, store)
    const incomplete = state.summary.some((c) => c.effect !== 'approved')
    const status =
      packet && (!incomplete || verdict(packet) === 'infrastructure') ? verdict(packet) : 'blocked'
    if (command === 'accept') {
      if (status !== 'success')
        return { status, resume, retry: 'Only complete passing evidence can be accepted' }
      try {
        const index = await accept(app, j, snapshot, state, values.reviewer!, expected)
        return { status: 'success', paths: index.paths, lane: index.lane, digest: expected }
      } catch (error) {
        if (error instanceof Stop) throw error
        throw new Stop('blocked', 'Promotion refused. Check freshness, intervening edits and clean replay')
      }
    }
    const attempts = ref && packet ? anchorAttempts(store, ref, []) : []
    const known = existsSync(workspacePath(root, 'testing/known-defects.json')) ? loadKnown(root) : []
    const defects = attempts.map((a) => ({ project: a.project, status: triage(a, known) }))
    const replay = [
      'tickettest',
      'replay',
      '--app',
      profile.app,
      '--trusted-local',
      '--against',
      state.target,
      ...(state.role ? ['--role', state.role] : []),
    ]
    if (command === 'diagnose') {
      if (!packet) return { status, resume, retry: 'No verification evidence' }
      const groups = diagnose(store, attempts).map(({ group, ref }) => ({
        ref,
        cause: group.cause,
        experiment: group.experiment,
        incidents: group.incidents.map((i) => ({
          assessment: i.assessment,
          signature: i.signature,
          replay: i.replay ? [...replay, '--project=' + i.first.project, i.first.binding.path] : null,
        })),
      }))
      return { status, groups, defects }
    }
    if (command === 'export') {
      const { report, aliases } = diagnostics(
        snapshot,
        contract,
        investigations,
        packet,
        values.timing ? state.elapsedMs : undefined,
      )
      const name = randomUUID()
      const workplace = values.workplace
      const out = values.out ?? 'tickettest-exports'
      const path = join(out, name + (workplace ? '.json' : '.html'))
      const omitted = [
        'restricted evidence',
        'ticket text',
        'source code',
        'identities',
        'paths',
        'recordings',
        'traces',
      ]
      const body = workplace
        ? JSON.stringify(report, null, 2)
        : html('Verification summary', {
            Verdict: status,
            Outcomes: report.behaviors.map((b) => [b.alias, b.status, b.reason].join(' · ')).join('\n'),
            Workload: report.workload,
            Behaviors: report.behaviors,
            Controls: packet?.runs.map((r) => ({ passed: r.control, cleanup: !!r.cleanup })),
            'Known defects': defects.map((d) => d.status),
            Omitted: omitted.join(', '),
          })
      mkdirSync(out, { recursive: true })
      save(workspacePath(root, '.tickettest/aliases/' + name + '.json'), JSON.stringify({ key, aliases }))
      writeFileSync(path, body, { flag: 'wx', mode: 0o600 })
      return {
        status: 'success',
        verdict: status,
        file: path,
        omitted,
        preview: workplace ? report : undefined,
      }
    }
    const directory = dirname(file)
    const recording = packet?.runs.some((r) =>
      r.observations.some((o) => o.video !== 'inapplicable' && o.video.length),
    )
    if (recording && packet) save(workspacePath(directory, 'recording.html'), recordingIndex(packet, store))
    const criteria = contract.claims.map((c) => {
      const results = outcomes(packet, c.id)
      return {
        ...c,
        results,
        bindings: candidate?.proposal.bindings.filter((b) => b.claim === c.id),
        notTested: results.length
          ? undefined
          : c.status !== 'approved'
            ? 'Needs decision'
            : 'Needs verification',
      }
    })
    const automation = candidate?.proposal.selections.map((s) => ({
      ...s,
      command: s.mode === 'temporary' ? [...resume, '--trusted-local', '--fresh'] : [...replay, s.path],
    }))
    const rows = criteria.flatMap((c) => {
      const expected = c.decision?.answer ?? c.expectation ?? c.action
      if (!c.results.length) return [[c.key, expected, '—', 'Not tested', c.notTested!]]
      return c.results.map((r) => {
        const ranges =
          r.video === 'inapplicable' ? [] : (r.video?.map((v) => v.startMs + '–' + v.endMs + ' ms') ?? [])
        const untested = ['unreached', 'setup', 'untested'].includes(r.status)
        return [
          c.key,
          expected,
          [r.path, r.assertion].join('\n'),
          r.project + ' · ' + r.status,
          [r.strength, r.gap, r.actual, ...(untested ? r.prerequisites : []), ...ranges]
            .filter(Boolean)
            .join('\n'),
        ]
      })
    })
    const files = state.files
    const sections = {
      Digest: expected,
      Verdict: status,
      'Criteria and assertions': criteria,
      Automation: automation,
      'Contract changes': diff(previous, contract),
      Investigations: investigations,
      'Known defects': defects,
      'Proof and controls': packet && review(packet),
      Refresh: state.refresh,
      Resume: resume,
    }
    save(workspacePath(directory, 'review.html'), html(snapshot.title, sections, recording, rows, files))
    return {
      status,
      digest: expected,
      criteria,
      automation,
      files,
      diff: diff(previous, contract),
      defects,
      refresh: state.refresh,
      resume,
      report: '.tickettest/reviews/' + key + '/review.html',
      recording: recording ? '.tickettest/reviews/' + key + '/recording.html' : undefined,
    }
  } finally {
    j.close()
  }
}
