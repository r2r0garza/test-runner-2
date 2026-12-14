import type { Profile, SourceRef, Tracker } from '@tickettest/contracts'
import { Capture, freeze, iso } from './common.js'
import { source } from './file.js'
import { connect, IntakeError, required, type Request, type Session } from './identity.js'

type GitHub = Extract<Profile, { provider: 'github' }>
function metadata(row: any) {
  const author = row.user?.id ?? row.actor?.id
  return {
    author: author ? String(author) : undefined,
    created: iso(row.created_at ?? row.submitted_at),
    updated: iso(row.updated_at),
  }
}

async function pull(c: Capture, repository: string, number: number) {
  const id = 'pr:' + repository + '#' + number
  const path = 'repos/' + repository + '/pulls/' + number
  const url = 'https://' + c.ref.host + '/' + repository + '/pull/' + number
  const pr = (await c.get(path, id))?.body
  if (!pr) return
  const pages = (name: string) =>
    c.pages(id + '/' + name, (n) => path + '/' + name + '?per_page=100&page=' + n)
  const files = await pages('files')
  const paths = files.map((f) => c.text(f.filename, id))
  if (pr.changed_files > paths.length)
    c.gaps.push({ resource: id + '/files', reason: 'truncated', cursor: String(paths.length) })
  c.add(id, 'implementation', [pr.title, pr.state, pr.body].join('\n'), {
    ...metadata(pr),
    url,
    paths,
    thread: id,
    base: pr.base?.sha,
    head: pr.head?.sha,
    merge: pr.merged ? pr.merge_commit_sha : undefined,
  })
  if (repository !== c.ref.alias || number !== c.ref.number) {
    const discussion = await c.pages(
      id + '/discussion',
      (n) => 'repos/' + repository + '/issues/' + number + '/comments?per_page=100&page=' + n,
    )
    for (const row of discussion)
      c.add(id + '/discussion:' + row.id, 'comment', row.body ?? '', {
        ...metadata(row),
        thread: id,
        head: pr.head?.sha,
        url: url + '#issuecomment-' + row.id,
      })
  }
  for (const name of ['reviews', 'comments']) {
    for (const review of await pages(name)) {
      c.add(
        id + '/' + name + ':' + review.id,
        'review',
        [review.state, review.body].filter(Boolean).join('\n'),
        {
          ...metadata(review),
          url,
          head: review.commit_id ?? pr.head?.sha,
          thread: name === 'comments' ? id + '/comments:' + (review.in_reply_to_id ?? review.id) : id,
          parent: review.in_reply_to_id ? id + '/comments:' + review.in_reply_to_id : undefined,
          paths: review.path ? [c.text(review.path, id)] : undefined,
        },
      )
    }
  }
}

export function github(p: GitHub, fixture?: Request): Tracker {
  let session: Session
  const base = 'repos/' + p.repository
  const prefix = 'https://' + p.host + '/' + p.repository + '/issues/'
  async function read(number: number) {
    if (!Number.isSafeInteger(number) || number <= 0) throw new IntakeError('Invalid issue number')
    const issue = await required(session.request, base + '/issues/' + number, 'issue ' + number)
    if (issue.number !== number || !issue.node_id) throw new IntakeError('Issue mismatch')
    return issue
  }
  function reference(issue: any) {
    return source({
      provider: 'github',
      host: p.host,
      scope: session.scope,
      sourceId: issue.node_id,
      alias: p.repository,
      number: issue.number,
    })
  }
  return {
    async probe(profile = p) {
      if (JSON.stringify(profile) !== JSON.stringify(p)) throw new IntakeError('Profile mismatch')
      session = await connect(p, fixture)
    },
    async resolve(input, known) {
      if (!session) session = await connect(p, fixture)
      if (input.startsWith('search:')) {
        const query = encodeURIComponent('repo:' + p.repository + ' ' + input.slice(7))
        const refs: SourceRef[] = []
        for (let n = 1; n <= 10; n++) {
          const page = await required(
            session.request,
            'search/issues?q=' + query + '&per_page=100&page=' + n,
            'search',
          )
          if (page.incomplete_results || page.total_count > 1000)
            throw new IntakeError('Narrow incomplete search')
          for (const row of page.items) {
            if (
              row.html_url !== prefix + row.number &&
              row.html_url !== prefix.replace(/issues\/$/, 'pull/') + row.number
            )
              throw new IntakeError('Search outside repository')
            refs.push(reference(row))
          }
          if (refs.length >= page.total_count) return freeze(refs)
        }
        throw new IntakeError('Incomplete search')
      }
      const start = [prefix, p.repository + '#'].find((s) => input.startsWith(s))
      if (!start || !/^[1-9]\d*$/.test(input.slice(start.length)))
        throw new IntakeError('Expected configured issue URL or owner/repo#number')
      const number = Number(input.slice(start.length))
      const existing = known?.(session.scope, prefix + number)
      return freeze([existing ?? reference(await read(number))])
    },
    async capture(ref, previous) {
      const issue = await read(ref.number)
      if (reference(issue).canonical !== ref.canonical || ref.url !== reference(issue).url)
        throw new IntakeError('Issue identity changed')
      const c = new Capture(ref, session)
      const linked = new Map<string, [string, number]>()
      const link = (repo: string, n: number) => {
        if (![p.repository, ...p.allowedRepositories].includes(repo) || !Number.isSafeInteger(n) || n <= 0) {
          c.gaps.push({ resource: 'linked PR', reason: 'denied' })
          return
        }
        linked.set(repo + '#' + n, [repo, n])
      }
      if (issue.pull_request) link(p.repository, issue.number)
      else {
        const query =
          'query Closing { node(id:' +
          JSON.stringify(issue.node_id) +
          ') { ... on Issue { closedByPullRequestsReferences(first:10, includeClosedPrs:true) { nodes { number repository { nameWithOwner } } pageInfo { hasNextPage endCursor } } } } }'
        const page = await c.get('graphql', 'closing', '1', query)
        const closing = page?.body.data?.node?.closedByPullRequestsReferences
        if (page && (!closing || page.body.errors))
          c.gaps.push({ resource: 'closing', reason: 'unavailable' })
        if (closing?.pageInfo.hasNextPage)
          c.gaps.push({ resource: 'closing', reason: 'truncated', cursor: closing.pageInfo.endCursor })
        for (const row of closing?.nodes ?? []) {
          link(row.repository.nameWithOwner, row.number)
          c.add('closing:' + row.repository.nameWithOwner + '#' + row.number, 'relation', 'closing reference')
        }
      }
      function mentions(text: string, anchor: string) {
        for (const match of text.matchAll(
          /(?:https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/pull\/|(?:[\w-]+\/[\w.-]+)?#)\d+/g,
        ))
          c.add(anchor + ':mention:' + match.index, 'candidate', match[0])
      }
      // A label edit also updates the issue timestamp. Keep that clock out of the report hash.
      const body = c.add('body', 'report', issue.body ?? '', { ...metadata(issue), updated: undefined })
      mentions(body, 'body')
      const pages = (name: string) =>
        c.pages(name, (n) => base + '/issues/' + ref.number + '/' + name + '?per_page=100&page=' + n)
      for (const row of await pages('comments')) {
        const id = 'comment:' + row.id
        const text = c.add(id, 'comment', row.body ?? '', {
          ...metadata(row),
          parent: row.in_reply_to_id ? 'comment:' + row.in_reply_to_id : undefined,
          url: ref.url + '#issuecomment-' + row.id,
        })
        mentions(text, id)
      }
      for (const row of await pages('timeline')) {
        const related = row.source?.issue
        if (related?.pull_request)
          link(
            related.repository?.full_name ?? related.html_url?.split('/').slice(3, 5).join('/'),
            related.number,
          )
        if (['commented', 'labeled', 'unlabeled', 'closed', 'reopened'].includes(row.event)) continue
        const key =
          row.node_id ?? row.id ?? [row.event, row.created_at, related?.node_id, row.commit_id].join(':')
        c.add(
          'event:' + key,
          'event',
          [row.event, related?.node_id, row.commit_id, row.rename?.to].filter(Boolean).join(' '),
          metadata(row),
        )
      }
      for (const [repo, number] of [...linked.values()].slice(0, 10)) await pull(c, repo, number)
      if (linked.size > 10) c.gaps.push({ resource: 'pulls', reason: 'truncated', cursor: '10' })
      return c.finish(
        issue.title,
        issue.pull_request ? 'pull_request' : (issue.type?.name ?? 'issue'),
        issue.state,
        issue.labels.map((label: any) => label.name ?? label),
        { updated: iso(issue.updated_at) ?? '' },
        previous,
      )
    },
  }
}
