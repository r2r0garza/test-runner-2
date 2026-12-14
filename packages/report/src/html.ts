import { randomInt } from 'node:crypto'
import { z } from 'zod'
import type { BehaviorContract, EvidencePacket, Investigation, Snapshot } from '@tickettest/contracts'

function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function html(
  title: string,
  sections: Record<string, unknown>,
  recording = false,
  rows: string[][] = [],
  files: { path: string; before: string | null; after: string }[] = [],
) {
  const table = rows.length
    ? '<table><caption>Acceptance criteria</caption><thead><tr>' +
      ['Criterion', 'Expected behavior', 'Test and assertion', 'Outcome', 'Evidence or prerequisite']
        .map((column) => '<th scope="col">' + column + '</th>')
        .join('') +
      '</tr></thead><tbody>' +
      rows
        .map((row) => '<tr>' + row.map((cell) => '<td>' + escape(cell) + '</td>').join('') + '</tr>')
        .join('') +
      '</tbody></table>'
    : ''
  const changes = files
    .map(({ path, before, after }) => {
      const lines = before?.split('\n') ?? []
      let i = 0
      const content = after.split('\n').map((line) => {
        if (i < lines.length && lines[i] === line) {
          i++
          return '  ' + escape(line)
        }
        return '<ins>+ ' + escape(line) + '</ins>'
      })
      // Extensions preserve existing lines. Show both versions for replacements.
      return (
        '<h3>' +
        escape(path) +
        '</h3><pre>' +
        (i === lines.length
          ? content.join('\n')
          : '<del>' + escape(before ?? '') + '</del>\n<ins>' + escape(after) + '</ins>') +
        '</pre>'
      )
    })
    .join('')

  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title>
<style>body{max-width:70rem;margin:auto;padding:2rem;color:#172c36;font:16px/1.5 system-ui;overflow-wrap:anywhere}
details{border-top:1px solid #abc;margin-top:1rem}pre{background:#f1f5f7;padding:1rem;white-space:pre-wrap}
table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{border:1px solid #abc;vertical-align:top;text-align:left;padding:.65rem;white-space:pre-wrap}
caption,h2{font-weight:bold;text-align:left;color:#00665b}ins{background:#d2f5e2;text-decoration:none}del{background:#ffdedb}
summary{cursor:pointer;font-weight:600;padding:.65rem 0}a{color:#00558f}</style><main><h1>${escape(title)}</h1>
${recording ? '<a href="recording.html">Open private recording and assertion ranges</a>' : ''}
${table}${changes ? '<h2>File changes</h2>' + changes : ''}
${Object.entries(sections)
  .filter(([, v]) => v !== undefined)
  .map(
    ([label, value]) =>
      '<details' +
      (typeof value === 'string' ? ' open' : '') +
      '><summary>' +
      escape(label) +
      '</summary><pre>' +
      escape(typeof value === 'string' ? value : JSON.stringify(value, null, 2)) +
      '</pre></details>',
  )
  .join('\n')}</main></html>`
}

const count = z.int().nonnegative()
const outcome = z.enum(['passed', 'failed', 'setup', 'unreached', 'untested'])
const behavior = z.strictObject({
  alias: z.string().regex(/^B[1-9]\d*$/),
  stage: z.enum(['analysis', 'verification']),
  status: outcome,
  reason: z.enum([
    'missing_evidence',
    'incompatible_evidence',
    'budget_exhausted',
    'not_run',
    'incomplete',
    'assertion_failed',
    'none',
  ]),
  evidence: z.strictObject({
    description: count,
    comment: count,
    diff: count,
    repository: count,
    unavailable: count,
    denied: count,
    truncated: count,
    noMatch: z.boolean(),
  }),
})
export const Diagnostics = z.strictObject({
  version: z.literal(1),
  engine: z.literal('unknown'),
  workload: z.strictObject({
    criteria: count,
    behaviors: count,
    supported: count,
    unresolved: count,
    conflicting: count,
    untested: count,
  }),
  timing: z
    .strictObject({
      analysisSeconds: count.nullable(),
      overallSeconds: z.null(),
      retries: z.null(),
      reviewMinutes: z.null(),
      manualMinutes: z.null(),
    })
    .optional(),
  behaviors: behavior.array(),
})

export function outcomes(packet: EvidencePacket | undefined, claim: string) {
  return (
    packet?.plan.checks
      .filter((c) => c.claim === claim && !c.impact)
      .flatMap((c) =>
        packet.runs
          .filter((r) => !r.contrast)
          .map((r) => {
            const test = r.report?.attempts.find((a) => a.path === c.path && a.title === c.title && !a.retry)
            const result = r.observations.find(
              (o) => o.id === test?.id && !o.retry && o.assertion === c.assertion,
            )
            return {
              assertion: c.assertion,
              path: c.path,
              project: r.project,
              control: r.control,
              cleanup: !!r.cleanup,
              prerequisites: c.prerequisites,
              status: result?.status ?? ('untested' as const),
              strength: result?.strength,
              coverage: result?.coverage,
              gap: result?.gap ?? r.gaps.join(', '),
              actual: result?.actual,
              video: result?.video,
            }
          }),
      ) ?? []
  )
}

export function diagnostics(
  snapshot: Snapshot,
  contract: BehaviorContract,
  investigations: Investigation[],
  packet?: EvidencePacket,
  elapsedMs?: number,
) {
  const claims = contract.claims.filter((c) => c.coverage === 'required')
  for (let i = claims.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[claims[i], claims[j]] = [claims[j]!, claims[i]!]
  }
  const aliases: Record<string, string> = {}
  const behaviors = claims.map((claim, index) => {
    const alias = 'B' + (index + 1)
    aliases[alias] = claim.id
    const searches = investigations.filter((i) => i.claims.some((c) => c.scope === claim.scope))
    const anchors = searches.flatMap((i) => i.support)
    const kinds = snapshot.evidence
      .filter((e) => anchors.some((a) => 'id' in a && a.id === e.id))
      .map((e) => e.kind)
    const gaps = [...snapshot.gaps.map((g) => g.reason), ...searches.map((i) => i.stop)]
    const results = outcomes(packet, claim.id)
    const status =
      results.find((r) => r.status === 'failed')?.status ??
      results.find((r) => r.status !== 'passed')?.status ??
      results[0]?.status ??
      'untested'
    const reason = searches.some((i) => i.conflicts.length)
      ? 'incompatible_evidence'
      : gaps.includes('budget_exhausted')
        ? 'budget_exhausted'
        : claim.status !== 'approved'
          ? 'missing_evidence'
          : status === 'failed'
            ? 'assertion_failed'
            : status === 'untested'
              ? 'not_run'
              : results.some((r) => !r.control || !r.cleanup || r.gap || r.coverage !== 'complete')
                ? 'incomplete'
                : 'none'
    return {
      alias,
      status,
      stage: results.length ? 'verification' : 'analysis',
      reason,
      evidence: {
        description: kinds.filter((k) => k === 'report' || k === 'field').length,
        comment: kinds.filter((k) => k === 'comment').length,
        diff: kinds.filter((k) => k === 'implementation' || k === 'candidate').length,
        repository: anchors.filter((a) => 'repository' in a).length,
        unavailable: gaps.filter((k) => ['unavailable', 'missing', 'throttled'].includes(k)).length,
        denied: gaps.filter((k) => k === 'denied' || k === 'hidden').length,
        truncated: gaps.filter((k) => k === 'truncated').length,
        noMatch:
          !anchors.length && searches.some((i) => i.stop === 'no-new-anchors') && !snapshot.gaps.length,
      },
    }
  })
  const report = Diagnostics.parse({
    version: 1,
    engine: 'unknown',
    behaviors,
    workload: {
      criteria: snapshot.evidence
        .filter(
          (e) =>
            e.kind === 'report' ||
            (e.kind === 'field' && [snapshot.fields.acceptance, snapshot.fields.expected].includes(e.text)),
        )
        .reduce((n, e) => n + e.text.split(/[;\n]+/).filter((s) => s.trim()).length, 0),
      behaviors: claims.length,
      supported: claims.filter((c) => c.status === 'approved').length,
      unresolved: claims.filter((c) => c.status !== 'approved').length,
      conflicting: behaviors.filter((b) => b.reason === 'incompatible_evidence').length,
      untested: behaviors.filter((b) => !['passed', 'failed'].includes(b.status)).length,
    },
    timing:
      elapsedMs === undefined
        ? undefined
        : {
            analysisSeconds: Math.round(elapsedMs / 1000),
            overallSeconds: null,
            retries: null,
            reviewMinutes: null,
            manualMinutes: null,
          },
  })
  return { report, aliases }
}
