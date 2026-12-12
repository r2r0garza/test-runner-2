import { digest } from '@tickettest/core'
import { Snapshot, type Evidence, type SourceRef, type Tracker } from '@tickettest/contracts'

export function clean(value: string) {
  return value
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/<(script|style|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(?:td|th)>/gi, ' | ')
    .replace(/<\/?(?:p|div|br|tr|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<\/?[a-z!][^>]*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, '[redacted]')
    .replace(/\b(?:gh[pousr]_|github_pat_)[\w-]+|\b[\w-]{75}AZDO[\w-]+|\beyJ[\w.-]+\.[\w.-]+/gi, '[redacted]')
    .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1[redacted]@')
    .replace(/\b(bearer|basic)\s+[\w.\-+/=]{8,}/gi, '$1=[redacted]')
    .replace(
      /\b(password|secret|(?:access[_-]?)?token|api[_-]?key|sig|pat)\b["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s&"']+)/gi,
      '$1=[redacted]',
    )
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function hash(value: unknown): string {
  return digest(
    JSON.stringify(value, (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]]),
          )
        : v,
    ),
  )
}

export function source(data: Omit<SourceRef, 'version' | 'canonical' | 'url'>): SourceRef {
  const { provider, host, scope, sourceId, alias, number } = data
  const path = provider === 'github' ? 'issues' : '_workitems/edit'
  return {
    ...data,
    version: 1,
    canonical: [provider, host, scope, sourceId].join('/'),
    url:
      'https://' +
      host +
      '/' +
      alias.split('/').map(encodeURIComponent).join('/') +
      '/' +
      path +
      '/' +
      number,
  }
}

export function evidence(item: Omit<Evidence, 'hash'>): Evidence {
  const { url, ...content } = item
  return JSON.parse(JSON.stringify({ ...item, hash: hash(content) }))
}

export function seal(data: Omit<Snapshot, 'revision'>): Snapshot {
  const { ref, title, kind, fields, evidence, gaps } = data
  // ADO emits a new revision and updates ChangedBy even for scheduling-only changes.
  const meaningful = evidence
    .filter((e) => e.kind !== 'revision' || e.text)
    .map((e) => (e.kind === 'field' ? [e.id, e.text] : e.hash))
  return Snapshot.parse({ ...data, revision: hash([ref.canonical, title, kind, fields, meaningful, gaps]) })
}

function validate(value: unknown) {
  const s = Snapshot.parse(value)
  const { ref } = s
  const expected = source(ref)
  const size = s.evidence.reduce(
    (sum, e) =>
      sum + Buffer.byteLength(e.text) + (e.paths ?? []).reduce((n, path) => n + Buffer.byteLength(path), 0),
    Buffer.byteLength(s.title),
  )
  if (size > 2_000_000) throw new Error('Oversized export')
  const validAlias = ref.provider === 'github' ? /^[\w-]+\/[\w.-]+$/ : /^[\w-]+\/[\w-][\w .-]*$/
  if (
    expected.canonical !== ref.canonical ||
    expected.url !== ref.url ||
    !s.aliases.includes(ref.alias) ||
    s.aliases.some((a) => !validAlias.test(a) || /\/\.{1,2}$/.test(a)) ||
    (ref.provider === 'ado' && (ref.host !== 'dev.azure.com' || ref.sourceId !== String(ref.number))) ||
    new Set(s.evidence.map((e) => e.id)).size !== s.evidence.length ||
    s.evidence.some(
      ({ hash, ...e }) =>
        !e.url.startsWith('https://' + ref.host + '/') || new URL(e.url).search || evidence(e).hash !== hash,
    ) ||
    seal(s).revision !== s.revision
  )
    throw new Error('Invalid snapshot source or digest')
  JSON.stringify(s, (key, v) => {
    if (clean(key) !== key || (typeof v === 'string' && clean(v) !== v)) throw new Error('Unsafe snapshot')
    return v
  })
  return s
}

export function exportFile(snapshots: Snapshot[]) {
  const items = snapshots.map(validate)
  return JSON.stringify({ version: 1, items, digest: hash([1, items]) }, null, 2)
}

export function fileTracker(raw: string): Tracker {
  const { version, items, digest } = JSON.parse(raw)
  if (version !== 1 || !Array.isArray(items) || !items.length || hash([1, items]) !== digest)
    throw new Error('Invalid export')
  const snapshots = items.map(validate)
  const refs = Object.freeze(snapshots.map((s) => Object.freeze(s.ref)))
  if (new Set(refs.map((r) => r.canonical)).size !== refs.length) throw new Error('Duplicate source')
  return {
    async probe() {},
    async resolve() {
      return refs
    },
    async capture(ref) {
      const s = snapshots.find((s) => s.ref.canonical === ref.canonical)
      if (!s) throw new Error('Unknown source')
      return structuredClone(s)
    },
  }
}

export function diff(before: Snapshot | undefined, after: Snapshot) {
  const old = new Map(before?.evidence.map((e) => [e.id, e]))
  const changes: Record<string, string> = {}
  for (const e of after.evidence) {
    const prior = old.get(e.id)
    old.delete(e.id)
    if (!prior) changes[e.id] = 'added'
    else if (prior.head !== e.head) changes[e.id] = 'head_changed'
    else if (prior.hash !== e.hash) changes[e.id] = 'edited'
  }
  for (const id of old.keys()) {
    const gaps = after.gaps.filter(
      ({ resource, reason }) =>
        reason !== 'missing' &&
        (resource === 'text' ||
          id === resource ||
          id.startsWith(resource + '/') ||
          id.startsWith(resource + ':') ||
          (resource === 'comments' && id.startsWith('comment:')) ||
          (resource === 'revisions' && id.startsWith('revision:')) ||
          (resource === 'timeline' && /^(event|pr):/.test(id)) ||
          (resource === 'closing' && id.startsWith('pr:')) ||
          (resource === 'pulls' && id.startsWith('pr:'))),
    )
    changes[id] = gaps.some((g) => ['hidden', 'denied'].includes(g.reason))
      ? 'access_lost'
      : gaps.length
        ? 'unconfirmed'
        : 'deleted'
  }
  return changes
}
