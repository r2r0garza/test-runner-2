import type { Evidence, Gap, Snapshot, SourceRef } from '@tickettest/contracts'
import { clean, evidence, seal } from './file.js'
import { reason, type Session, type Request } from './identity.js'

export const iso = (date?: string) => (date ? new Date(date).toISOString() : undefined)
export function freeze(refs: SourceRef[]) {
  return Object.freeze([...new Map(refs.map((r) => [r.canonical, Object.freeze(r)])).values()])
}

export class Capture {
  gaps: Gap[] = []
  items: Evidence[] = []
  fields: Record<string, string> = {}
  private remaining = 2_000_000
  private request: Request
  constructor(
    readonly ref: SourceRef,
    session: Session,
  ) {
    this.request = session.request
  }

  text(value: string | undefined, resource: string) {
    const text = clean(value ?? '')
    const bytes = Buffer.from(text)
    if (bytes.length <= this.remaining) {
      this.remaining -= bytes.length
      return text
    }
    const part = new TextDecoder().decode(bytes.subarray(0, this.remaining), { stream: true }).trim()
    this.remaining = 0
    if (!this.gaps.some((g) => g.resource === 'text'))
      this.gaps.push({ resource: 'text', reason: 'truncated', cursor: resource })
    return part
  }

  add(
    id: string,
    kind: Evidence['kind'],
    text: string,
    meta: Partial<
      Pick<
        Evidence,
        'url' | 'author' | 'created' | 'updated' | 'parent' | 'thread' | 'base' | 'head' | 'merge' | 'paths'
      >
    > = {},
  ) {
    const item = evidence({ id, kind, text: this.text(text, id), url: this.ref.url, anchor: id, ...meta })
    this.items.push(item)
    return item.text
  }

  async get(path: string, resource: string, cursor = '1', query?: string) {
    const page = await this.request(path, query)
    if (page.status === 200 && page.body != null) return page
    this.gaps.push({ resource, reason: reason(page.status), cursor })
  }

  async pages(
    resource: string,
    route: (n: number, token: string) => string,
    select: (body: any) => any[] = (b) => b,
    size?: number,
  ) {
    const items: any[] = []
    let token = ''
    for (let n = 1; ; n++) {
      const cursor = token || String(n)
      if (n > 100 || !this.remaining) {
        this.gaps.push({ resource, reason: 'truncated', cursor })
        break
      }
      const page = await this.get(route(n, encodeURIComponent(token)), resource, cursor)
      if (!page) break
      const rows = select(page.body)
      if (!Array.isArray(rows)) throw new Error('Invalid tracker response')
      items.push(...rows)
      token = page.body.continuationToken || page.next || ''
      if (!token && (!size || rows.length < size)) break
      if (token === 'next') token = ''
    }
    return items
  }

  finish(
    title: string,
    kind: string,
    state: string,
    tags: string[],
    extensions: Record<string, string>,
    previous?: Snapshot,
  ) {
    const ids = new Set(this.items.map((e) => e.id))
    for (const { parent } of this.items)
      if (parent && !ids.has(parent) && !this.gaps.some((g) => g.resource === parent))
        this.gaps.push({ resource: parent, reason: 'missing' })
    const aliases = [...new Set([...(previous?.aliases ?? []), this.ref.alias])]
    const normalized = this.text(title, 'title')
    return seal({
      schema: 1,
      ref: this.ref,
      aliases,
      captured: new Date().toISOString(),
      title: normalized,
      kind: clean(kind),
      state: clean(state),
      tags: tags.map(clean).filter(Boolean).sort(),
      fields: this.fields,
      extensions,
      evidence: this.items,
      gaps: this.gaps,
    })
  }
}
