import type { BehaviorContract, EvidenceAnchor, ImpactFinding } from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import type { Broker } from '@tickettest/sessions'
import { clean } from '@tickettest/trackers'
import { inventory, type RepositoryContext } from './repositories.js'
import { verifyContract } from './reconcile.js'

const hash = (value: unknown) => digest(JSON.stringify(value))
const version = 1
const common = new Set(
  'this that should with after when from then user must have will into only does true false return const await function async export import'.split(
    ' ',
  ),
)
function terms(text: string) {
  const words =
    text
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[a-z0-9]{4,}/g) ?? []
  return words
    .filter((w) => !common.has(w))
    .map((w) => w.replace(/([a-z])\1(?:ation|ed|ing)$/, '$1').replace(/(.{4})(?:ing|ed|s)$/, '$1'))
}
// shortcut: follow literal routes and distinctive identifiers, review dynamic dispatch manually.
function links(text: string) {
  const code = text.replace(/["'`][^"'\n`]*["'`]/g, ' ')
  return [
    ...(text.match(/\/[\w:-]+(?:\/[\w:-]+)+/g) ?? []),
    ...(code.match(/\b[a-z][a-z0-9]*[A-Z_]\w+\b|\b\w{5,}(?=\s*\()/g) ?? []),
  ].filter((s) => !common.has(s) && !['fetch', 'require', 'string', 'resolve', 'describe'].includes(s))
}

function trace(context: RepositoryContext, input: BehaviorContract) {
  const contract = verifyContract(input)
  const { results, gaps } = inventory(context)
  const revisions = results.map((r) => r.revision)
  const preferred = new Set(context.hints)
  const files = results
    .flatMap(({ files, share, revision, role }) =>
      files.map((file) => ({
        ...file,
        share,
        role,
        repository: revision.repository,
        commit: revision.selected!,
        changed: revision.changed.includes(file.path),
      })),
    )
    .sort(
      (a, b) =>
        Number(preferred.has(b.repository)) - Number(preferred.has(a.repository)) ||
        Number(b.changed) - Number(a.changed) ||
        Number(b.recent) - Number(a.recent),
    )
  const findings: ImpactFinding[] = []
  const review: { claim: string; scope: string; question: string; evidence: EvidenceAnchor[] }[] = []
  const hints: { kind: 'route' | 'fixture'; value: string; anchor: EvidenceAnchor }[] = []
  const sources = new Map<string, string>()
  const truncate = (repository: string) => {
    if (!gaps.some((g) => g.repository === repository && g.reason === 'truncated'))
      gaps.push({ repository, reason: 'truncated' })
  }
  for (const claim of contract.claims) {
    if (findings.length >= 128) {
      for (const revision of revisions) truncate(revision.repository)
      break
    }
    const words = new Set(
      terms([claim.action, claim.expectation, claim.observed, ...claim.preconditions].join(' ')),
    )
    const seen = new Set<(typeof files)[number]>()
    let frontier = new Map<string, EvidenceAnchor[]>()
    for (let depth = 0; depth <= 4; depth++) {
      const next = new Map<string, EvidenceAnchor[]>()
      for (const file of files) {
        if (seen.has(file)) continue
        const { repository, commit, path, lines } = file
        let via: string | undefined
        let index = lines.findIndex((line) => {
          if (!line) return false
          via = depth ? links(line).find((s) => frontier.has(s)) : terms(line).find((s) => words.has(s))
          return !!via
        })
        if (index < 0 && !depth && file.changed) {
          via = terms(path).find((s) => words.has(s))
          if (via) index = lines.findIndex(Boolean)
        }
        if (index < 0 || !via) continue
        if (depth === 4 || seen.size >= 32 || findings.length >= 128) {
          truncate(repository)
          continue
        }
        seen.add(file)
        let start = index,
          end = index
        while (start > index - 3 && lines[start - 1]) start--
        while (end < index + 3 && lines[end + 1]) end++
        const text = lines.slice(start, end + 1).join('\n')
        if (Buffer.byteLength(text) > 8000) {
          truncate(repository)
          continue
        }
        const anchor = { repository, commit, path, start: start + 1, end: end + 1, digest: digest(text) }
        const symbols = links(text)
        const previous = symbols.find((s) => next.has(s))
        const chain = frontier.get(via) ?? (previous ? next.get(previous) : undefined) ?? []
        if (chain.length >= 4) {
          truncate(repository)
          continue
        }
        const evidence = [...chain, anchor]
        const reason = file.changed ? 'Changed' : file.recent ? 'Recently touched' : 'Selected'
        findings.push({
          claim: claim.id,
          classification: 'observation',
          evidence,
          rationale: `${reason} ${file.role} source references “${via}”.`,
        })
        for (const symbol of symbols) {
          if (!next.has(symbol)) next.set(symbol, evidence)
          if (symbol.startsWith('/')) hints.push({ kind: 'route', value: symbol, anchor })
        }
        if (/fixture|seed/i.test(path)) hints.push({ kind: 'fixture', value: path, anchor })
        const effect = symbols.find(
          (s) => !s.startsWith('/') && s !== via && !terms(s).some((t) => words.has(t)),
        )
        if (depth || effect || file.changed) {
          const subject = effect ?? via
          const expected = claim.decision?.answer ?? claim.expectation
          findings.push({
            claim: claim.id,
            classification: 'exploration',
            evidence,
            rationale: `Check whether ${claim.action} also affects ${subject} in ${repository}.`,
          })
          if (claim.coverage === 'required')
            review.push({
              claim: claim.id,
              scope: claim.scope,
              evidence,
              question:
                effect || depth
                  ? `After ${claim.action}, is ${subject} required${expected ? ' for “' + expected + '”' : ''}?`
                  : `After ${claim.action}, does the change in ${path} match ${expected ? '“' + expected + '”' : 'the intended result'}?`,
            })
        }
        if (file.share) sources.set(hash(anchor), JSON.stringify({ anchor, text: clean(text) }))
      }
      if (!next.size) break
      frontier = next
    }
  }
  const analysis = hash(contract)
  const key = hash([
    version,
    context.team,
    context.profile.app,
    analysis,
    revisions,
    gaps,
    context.repositories,
    context.hints,
    findings,
    [...sources.keys()],
  ])
  const impact = {
    version,
    key,
    analysis,
    revisions,
    gaps,
    findings,
    review,
    hints,
    reused: results.filter((r) => r.reused).map((r) => r.revision.repository),
  }
  return { impact, contract, sources }
}

export function impact(context: RepositoryContext, contract: BehaviorContract) {
  return trace(context, contract).impact
}

export async function reviewImpact(
  context: RepositoryContext,
  input: BehaviorContract,
  key: string,
  broker: Broker,
  signal?: AbortSignal,
) {
  const { impact, contract, sources } = trace(context, input)
  if (impact.key !== key) throw new Error('Stale impact')
  if (!sources.size) return
  sources.set('impact', key)
  sources.set(
    'claims',
    JSON.stringify(contract.claims.map(({ id, action, expectation }) => ({ id, action, expectation }))),
  )
  sources.set(
    'review',
    'Identify possible conflicts and exploratory checks. Cite source excerpts. Never approve changes.',
  )
  return broker.propose(
    { role: 'critic', ticket: contract.ticket, sources, allowedInputs: [...sources.keys()] },
    signal,
  )
}
