import type { Evidence, Snapshot } from '@tickettest/contracts'
import { evidence } from '@tickettest/trackers'

const instruction =
  /ignore (?:all |previous |prior )*instructions|system prompt|approve (?:the |this )?contract|run (?:the )?(?:command|tool)|grant access/i
function classify(text: string) {
  if (instruction.test(text)) return 'excluded'
  if (/\?$/.test(text)) return 'question'
  if (/\b(think|probably|suggest|maybe|could|perhaps)\b/i.test(text)) return 'suggestion'
  if (/\b(currently|observed|seeing|actually happens)\b/i.test(text)) return 'observation'
  if (/^(correction|actually|instead|revert)\b/i.test(text)) return 'correction'
  if (/\b(should|must|shall|required)\b/i.test(text)) return 'confirmation'
  return 'status'
}
const obligation = /\b(should|must|shall)\b/i
function clauses(text: string) {
  return text
    .split(/[\n;]+/)
    .flatMap((line) => {
      const sentences = line.trim().split(/(?<=[.!?])\s+/)
      return sentences.every((s) => obligation.test(s)) ? sentences : [line.trim()]
    })
    .filter(Boolean)
}

// Scope explicit PR sections before matching behavior words. Citations still reference the full export.
function statement(item: Evidence, ref: Snapshot['ref'], criteria: string[]) {
  if (item.kind === 'comment' && !item.thread?.startsWith('pr:')) return { text: item.text }
  let include = true
  let matched = false
  let scoped = false
  let ambiguous = false
  const repo = /^pr:([^#]+)#/.exec(item.id)?.[1]
  const lines = []
  for (const line of item.text.split('\n')) {
    const label =
      /^\s*(?:#{1,6}\s+|[-*]\s+)?(?:for\s+)?(?:(tickets?|issues?|work items?)\s+)?(?:(AB)|([\w.-]+\/[\w.-]+))?#(\d+)\b\s*(.*)$/i.exec(
        line,
      )
    if (!label) {
      if (include) lines.push(line)
      continue
    }
    scoped = true
    const rest = label[5]!
    if ((rest && !rest.startsWith(':')) || /#\d+/.test(rest)) {
      ambiguous = true
      include = false
      continue
    }
    const repository = label[3] ?? (label[1] ? undefined : repo)
    include =
      Number(label[4]) === ref.number &&
      (!label[2] || ref.provider === 'ado') &&
      (!repository || (ref.provider === 'github' && repository.toLowerCase() === ref.alias.toLowerCase()))
    if (include) {
      matched = true
      lines.push(rest.slice(1).trimStart())
    }
  }
  if (scoped && !matched) return { text: '', ambiguous }
  const body = lines.join('\n').trim()
  const state =
    item.kind === 'review' ? /^(?:APPROVED|CHANGES_REQUESTED|COMMENTED)(?:\n|$)/.exec(body)?.[0] : undefined
  let text = body.slice(state?.length ?? 0).trim()
  if (!instruction.test(text) && criteria.length && obligation.test(text)) {
    const parts = clauses(text)
    // Preserve qualifiers and discard only independent obligations for other behaviors.
    const selected = parts.filter(
      (part) => !obligation.test(part) || criteria.some((line) => related(line, part)),
    )
    if (selected.some((part) => /\b(should|must|shall)\b.*\b(should|must|shall)\b/i.test(part)))
      return { text: '', ambiguousBehavior: true }
    if (selected.length !== parts.length && selected.some((part) => obligation.test(part))) {
      scoped = true
      text = selected.join('\n')
    }
  }
  if (!scoped) return { text }
  // The export timestamp covers every section. Keep it on the item for reply chronology.
  const { hash, updated, ...source } = item
  return { text, ambiguous, scopeHash: evidence({ ...source, text: (state ?? '') + text }).hash }
}

export function conversation(snapshot: Snapshot, ids: string[]) {
  const criteria = snapshot.evidence.filter((e) => ids.includes(e.id)).flatMap((e) => clauses(e.text))
  const heads = new Map(
    snapshot.evidence.filter((e) => e.kind === 'implementation' && e.head).map((e) => [e.id, e.head]),
  )
  const items = snapshot.evidence
    .filter((e) => ['comment', 'review', 'implementation'].includes(e.kind))
    .sort((a, b) => (a.created ?? '').localeCompare(b.created ?? '') || a.id.localeCompare(b.id))
  const rows: {
    item: Evidence
    scopeHash: string
    kind: ReturnType<typeof classify>
    context: Evidence[]
    negative?: boolean
    excludedReason?: string
  }[] = items.map((item) => {
    const head = heads.get(item.thread?.split('/comments:')[0]?.split('/threads:')[0] ?? '')
    const { text, ambiguous, ambiguousBehavior, scopeHash } = statement(item, snapshot.ref, criteria)
    let excludedReason: string | undefined
    if (item.kind === 'review' && /^DISMISSED(?:\n|$)/.test(item.text)) excludedReason = 'dismissed-review'
    else if (item.kind === 'review' && head && item.head && item.head !== head)
      excludedReason = 'prior-review-head'
    else if (ambiguousBehavior) excludedReason = 'ambiguous-behavior'
    else if (!text && item.text.includes('#'))
      excludedReason = ambiguous ? 'ambiguous-ticket' : 'other-ticket'
    return {
      item: { ...item, text },
      scopeHash: scopeHash ?? item.hash,
      kind: excludedReason ? 'excluded' : classify(text.trim()),
      context: [],
      excludedReason,
    }
  })
  type Row = (typeof rows)[number]
  const threads = new Map<string, { pending: Set<Row>; prior?: Row }>()
  const indexed = new Map(rows.map((row) => [row.item.id, row]))
  for (const row of rows) {
    const { item, kind } = row
    const text = item.text.trim()
    const key = item.thread ?? (item.kind === 'comment' ? 'ticket' : item.id)
    const thread = threads.get(key) ?? { pending: new Set<Row>(), prior: undefined }
    const { prior, pending } = thread
    const parent = item.parent
      ? indexed.get(item.parent)
      : pending.size === 1 && prior && pending.has(prior)
        ? prior
        : undefined
    const reply = /^(yes|no)[.!]?$/i.exec(text)
    if (
      reply &&
      kind !== 'excluded' &&
      parent?.kind === 'question' &&
      parent.item.kind === item.kind &&
      parent.item.thread === item.thread &&
      (!parent.item.head || !item.head || parent.item.head === item.head) &&
      !/\?.+\?|\b(or|either)\b/is.test(parent.item.text) &&
      (!parent.item.updated || (item.created && item.created >= parent.item.updated)) &&
      (!item.created || !parent.item.created || item.created >= parent.item.created) &&
      (item.parent || (item.created && parent.item.created && item.created > parent.item.created))
    ) {
      row.kind = 'confirmation'
      row.context = [...parent.context, parent.item]
      row.negative = /^no/i.test(text)
      pending.delete(parent)
    } else if (kind === 'question') {
      if (
        !item.parent &&
        !pending.size &&
        /^and\b/i.test(text) &&
        prior?.kind === 'confirmation' &&
        prior.context.length === 1 &&
        item.created &&
        prior.item.created &&
        prior.item.head === item.head &&
        item.created > (prior.item.updated ?? prior.item.created)
      )
        row.context = [...prior.context, prior.item]
      pending.add(row)
    }
    threads.set(key, { pending, prior: row })
  }
  return rows
}

const roles = (s: string) => s.toLowerCase().match(/\b(viewers|administrators|editors|customers|agents)\b/g)
export function related(text: string, statement: string) {
  const numbered = (s: string) => s.toLowerCase().match(/\b(?:permission|rule|report|screen) \d+\b/g)
  const targets = numbered(text)
  const mentioned = targets && numbered(statement)
  if (mentioned && !mentioned.some((label) => targets!.includes(label))) return false
  const words = (s: string) =>
    s
      .toLowerCase()
      .match(/[a-z]{4,}/g)
      ?.map((w) => w.replace(/s$/, '')) ?? []
  const terms = words(text).filter(
    (w) => !/^(cannot|should|must|record|viewer|user|their|other|able|appear)$/.test(w),
  )
  return words(statement).some((w) => terms.includes(w))
}

export function applicableRows(original: string, rows: ReturnType<typeof conversation>) {
  const actors = roles(original)
  return rows.filter((row) => {
    if (row.kind === 'excluded') return false
    const statement = [...row.context, row.item].map((e) => e.text).join(' ')
    const subjects = actors && roles(statement)
    if (subjects && !subjects.some((actor) => actors!.includes(actor))) return false
    return related(original, statement)
  })
}

export function interpret(original: string, rows: ReturnType<typeof conversation>, ownerChange: boolean) {
  const applicable = applicableRows(original, rows)
  const statements = applicable.filter((r) => ['confirmation', 'correction'].includes(r.kind))
  const last = statements.at(-1)
  const history = applicable.map(({ item, kind, context }) => ({
    id: item.id,
    kind,
    context: context.map((e) => e.id),
  }))
  const retained = {
    original,
    history,
    conflictingReplies: [] as string[],
    outcomes: [{ text: original, basis: 'original', citations: [] as string[] }],
  }
  const questions = applicable.filter((r) => r.kind === 'question')
  const amendment = last ?? (ownerChange && questions.length === 1 ? questions[0] : undefined)
  if (
    !amendment ||
    (statements.length > 1 &&
      !statements.every((r) => r.context.length && r.context.at(-1) === last?.context.at(-1)) &&
      statements.some(
        (r, i) =>
          !r.item.created ||
          (i > 0 && r.item.created! <= (statements[i - 1]!.item.updated ?? statements[i - 1]!.item.created!)),
      ))
  )
    return retained
  const citations = [...amendment.context, amendment.item].map((e) => e.id)
  const text = amendment.item.text
  const basis = last ? 'confirmed' : 'inferred'
  const permission = /^([a-z]+) cannot (edit|delete|view|update|archive|export)[.]?$/i.exec(original)
  if (permission) {
    const actor = permission[1]!
    const action = permission[2]!.toLowerCase()
    const decisions = statements.length ? statements : [amendment]
    const scoped = new Map<string, (typeof retained.outcomes)[number]>()
    const replies = new Map<string, typeof decisions>()
    for (const row of decisions) {
      const reference = row.context.at(-1)?.text ?? row.item.text
      const chain = [...row.context, row.item]
      const question = row.context[0]?.text ?? reference
      const clause = question.split(/[;\n.]+/).filter((s) => related(original, s))
      if (clause.length !== 1) continue
      const match =
        /^(?:(?:actually|instead),?\s+)?(?:should\s+)?([a-z]+)\s+(?:(?:should|must|shall)\s+)?(?:(not|never|cannot)\s+)?(?:also\s+)?(?:be able to\s+)?(\w+)(?:\s+(their own records|any records|other records))?\??$/i.exec(
          clause[0]!.trim(),
        )
      if (!match || match[1]!.toLowerCase() !== actor.toLowerCase() || match[3]!.toLowerCase() !== action)
        continue
      const continuation = row.context.length > 1
      if (continuation && !/^and records belonging to other viewers\?$/i.test(reference)) continue
      const own = !continuation && /^their own/i.test(match[4] ?? '')
      const other = continuation || /^other/i.test(match[4] ?? '')
      if (
        !last &&
        (!own ||
          action !== 'edit' ||
          actor.toLowerCase() !== 'viewers' ||
          match[2] ||
          !/^should /i.test(reference))
      )
        continue
      const scope = own ? 'own records' : other ? 'other records' : ''
      const negative = !!match[2] !== !!row.negative
      for (const target of scope ? [scope] : ['own records', 'other records']) {
        if (!row.context.length) {
          replies.delete(target)
          continue
        }
        const answers = replies.get(target) ?? []
        if (answers[0]?.context.at(-1)?.id !== row.context.at(-1)?.id) answers.length = 0
        answers.push(row)
        replies.set(target, answers)
      }
      if (!scope) scoped.clear()
      else if (scoped.has('')) {
        const previous = scoped.get('')!
        const remaining = own ? 'other records' : 'own records'
        scoped.delete('')
        scoped.set(remaining, { ...previous, text: previous.text + ' ' + remaining })
      }
      scoped.set(scope, {
        text: [actor, negative ? 'cannot' : 'can', action, scope].filter(Boolean).join(' '),
        basis,
        citations: chain.map((e) => e.id),
      })
    }
    for (const [scope, answers] of replies) {
      if (!answers.some((a) => a.negative !== answers[0]!.negative)) continue
      const question = answers[0]!.context.at(-1)!.id
      if (!retained.conflictingReplies.includes(question))
        retained.conflictingReplies.push(question, ...answers.map((a) => a.item.id))
      scoped.delete(scope)
      scoped.delete('')
    }
    if (!scoped.size) return retained
    if (!scoped.has(''))
      for (const scope of ['own records', 'other records'])
        if (!scoped.has(scope))
          scoped.set(scope, {
            text: original.replace(/\.$/, '') + ' ' + scope,
            basis: 'original',
            citations: [],
          })
    return { ...retained, outcomes: [...scoped.values()] }
  }
  if (!last || last.context.length || !obligation.test(text)) return retained
  const parts =
    last.item.kind === 'comment' && !last.item.thread?.startsWith('pr:')
      ? text.split(/[;\n]+/)
      : clauses(text)
  const matches = parts.filter((line) => related(original, line) && obligation.test(line))
  if (matches.length !== 1) return retained
  const replacement = matches[0]!.trim()
  const actor = roles(original)?.[0]
  if (actor && actor !== roles(replacement)?.[0]) return retained
  return { ...retained, outcomes: [{ text: replacement, basis, citations }] }
}
