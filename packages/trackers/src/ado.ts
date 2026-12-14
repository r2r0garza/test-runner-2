import type { Profile, Tracker } from '@tickettest/contracts'
import { Capture, freeze, iso } from './common.js'
import { source } from './file.js'
import { connect, IntakeError, required, type Request, type Session } from './identity.js'

type Azure = Extract<Profile, { provider: 'ado' }>
const mapping = {
  description: 'System.Description',
  acceptance: 'Microsoft.VSTS.Common.AcceptanceCriteria',
  repro: 'Microsoft.VSTS.TCM.ReproSteps',
  expected: 'Microsoft.VSTS.TCM.ExpectedResult',
  actual: 'Microsoft.VSTS.TCM.ActualResult',
  area: 'System.AreaPath',
  iteration: 'System.IterationPath',
}

async function pull(c: Capture, project: string, repo: string, number: string) {
  const path = project + '/_apis/git/repositories/' + repo + '/pullRequests/' + number
  const id = 'pr:' + repo + ':' + number
  const pr = (await c.get(path + '?api-version=7.1', id))?.body
  if (!pr) return
  const url = c.ref.url.split('/_workitems/')[0] + '/_git/' + repo + '/pullrequest/' + number
  const iterations = (await c.get(path + '/iterations?api-version=7.1', id + '/iterations'))?.body.value
  const last = iterations?.at(-1)
  const paths: string[] = []
  if (last && Number.isSafeInteger(last.id)) {
    const changes = await c.pages(
      id + '/changes',
      (n) =>
        path + '/iterations/' + last.id + '/changes?$top=100&$skip=' + (n - 1) * 100 + '&api-version=7.1',
      (b) => b.changeEntries,
      100,
    )
    for (const change of changes) paths.push(c.text(change.item.path, id))
  }
  c.add(id, 'implementation', [pr.title, pr.status, pr.description].join('\n'), {
    url,
    paths,
    author: pr.createdBy?.id,
    created: iso(pr.creationDate),
    thread: id,
    base: pr.lastMergeTargetCommit?.commitId,
    head: pr.lastMergeSourceCommit?.commitId,
    merge: pr.status === 'completed' ? pr.lastMergeCommit?.commitId : undefined,
  })
  const threads = await c.pages(
    id + '/threads',
    () => path + '/threads?api-version=7.1',
    (b) => b.value,
  )
  for (const thread of threads)
    for (const row of thread.comments ?? []) {
      if (!row.isDeleted)
        c.add(id + '/threads:' + thread.id + ':' + row.id, 'review', row.content ?? '', {
          url,
          thread: id + '/threads:' + thread.id,
          parent: row.parentCommentId ? id + '/threads:' + thread.id + ':' + row.parentCommentId : undefined,
          head: pr.lastMergeSourceCommit?.commitId,
          author: row.author?.id,
          created: iso(row.publishedDate),
          updated: iso(row.lastUpdatedDate),
        })
    }
}

export function ado(p: Azure, fixture?: Request): Tracker {
  let session: Session
  const project = encodeURIComponent(p.project)
  const base = project + '/_apis/wit/'
  const alias = p.organization + '/' + p.project
  function reference(number: number) {
    if (!Number.isSafeInteger(number) || number < 1) throw new IntakeError('Invalid item ID')
    return source({
      provider: 'ado',
      host: p.host,
      scope: session.scope,
      sourceId: String(number),
      alias,
      number,
    })
  }
  return {
    async probe(profile = p) {
      if (JSON.stringify(profile) !== JSON.stringify(p)) throw new IntakeError('Profile mismatch')
      session = await connect(p, fixture)
    },
    async resolve(input) {
      if (!session) session = await connect(p, fixture)
      if (/^query:[\w-]+$/.test(input)) {
        const result = await required(
          session.request,
          base + 'wiql/' + input.slice(6) + '?api-version=7.1',
          'query',
        )
        if (!Array.isArray(result.workItems)) throw new IntakeError('Expected a flat saved query')
        return freeze(result.workItems.map((row: any) => reference(row.id)))
      }
      if (input.startsWith(alias + '#')) {
        const number = input.slice(alias.length + 1)
        if (!/^[1-9]\d*$/.test(number)) throw new IntakeError('Invalid item ID')
        return freeze([reference(Number(number))])
      }
      // Treat shared links as identifiers only. All API calls use the pinned profile origin.
      const url = URL.parse(input)
      const org = p.organization.toLowerCase()
      const legacy = url?.origin === 'https://' + org + '.visualstudio.com'
      if (!url || url.username || url.password || (!legacy && url.origin !== 'https://' + p.host))
        throw new IntakeError('Expected a configured Azure DevOps URL')
      const parts = url.pathname.replace(/\/$/, '').split('/').slice(1).map(decodeURIComponent)
      if (!legacy && parts.shift()?.toLowerCase() !== org) throw new IntakeError('Organization mismatch')
      if (legacy && parts.length === 5 && parts[0]?.toLowerCase() === 'defaultcollection') parts.shift()
      if (parts.length === 4 && parts.shift()?.toLowerCase() !== p.project.toLowerCase())
        throw new IntakeError('Project mismatch')
      const [area, action, number] = parts
      if (
        parts.length !== 3 ||
        area?.toLowerCase() !== '_workitems' ||
        action?.toLowerCase() !== 'edit' ||
        !number ||
        !/^[1-9]\d*$/.test(number)
      )
        throw new IntakeError('Expected a work item edit URL or org/project#number')
      return freeze([reference(Number(number))])
    },
    async capture(ref, previous) {
      if (reference(ref.number).canonical !== ref.canonical || reference(ref.number).url !== ref.url)
        throw new IntakeError('Work item mismatch')
      const path = base + 'workitems/' + ref.number
      const item = await required(
        session.request,
        path + '?$expand=relations&api-version=7.1',
        'work item ' + ref.number,
      )
      const f = item.fields
      if (item.id !== ref.number || f['System.TeamProject'] !== p.project)
        throw new IntakeError('Project or item mismatch')
      const c = new Capture(ref, session)
      for (const field of ['System.Tags', 'System.AreaPath'])
        if (item.deniedFields?.includes(field)) c.gaps.push({ resource: 'field:' + field, reason: 'denied' })
      for (const [name, key] of Object.entries({ ...mapping, ...p.fields })) {
        const resource = 'field:' + key
        if (f[key] == null) {
          if (name === 'acceptance' || Object.hasOwn(p.fields, name))
            c.gaps.push({ resource, reason: item.deniedFields?.includes(key) ? 'denied' : 'missing' })
          continue
        }
        c.fields[name] = c.add(resource, 'field', String(f[key]), {
          author: f['System.ChangedBy']?.id,
          created: iso(f['System.CreatedDate']),
          updated: iso(f['System.ChangedDate']),
        })
      }
      const comments = await c.pages(
        'comments',
        (_, token) =>
          path +
          '/comments?$top=100&api-version=7.1-preview.4' +
          (token ? '&continuationToken=' + token : ''),
        (b) => b.comments,
      )
      for (const row of comments)
        if (!row.isDeleted)
          c.add('comment:' + row.id, 'comment', row.text ?? '', {
            parent: row.parentCommentId ? 'comment:' + row.parentCommentId : undefined,
            thread: row.threadId ? 'thread:' + row.threadId : undefined,
            author: row.createdBy?.id,
            created: iso(row.createdDate),
            updated: iso(row.modifiedDate),
            url: ref.url + '#comment-' + row.id,
          })
      const revisions = await c.pages(
        'revisions',
        (n) => path + '/revisions?$top=100&$skip=' + (n - 1) * 100 + '&api-version=7.1',
        (b) => b.value,
        100,
      )
      for (const row of revisions)
        c.add('revision:' + row.rev, 'revision', row.fields['System.History'] ?? '', {
          author: row.fields['System.ChangedBy']?.id,
          created: iso(row.fields['System.ChangedDate']),
        })
      const pulls = new Map<string, [string, string]>()
      for (const r of item.relations ?? []) {
        const artifact =
          /^vstfs:\/\/\/(Git|Build)\/(PullRequestId|Commit|Build)\/([\w%-]+(?:\/[\w%-]+)*)$/i.exec(r.url)
        if (!artifact) {
          const related = /\/_apis\/wit\/workitems\/(\d+)$/i.exec(r.url)
          if (related && /^[\w.-]+$/.test(r.rel))
            c.add('relation:' + r.rel + ':' + related[1], 'relation', r.rel + ' ' + related[1])
          continue
        }
        const target = artifact[3]!.replace(/%2f/gi, '/')
        if (!/^[\w/-]+$/.test(target)) continue
        c.add('relation:' + artifact[2] + ':' + target, 'relation', artifact[2] + ' ' + target)
        if (artifact[2] !== 'PullRequestId') continue
        const [projectId, repo, number] = target.split('/')
        if (
          !repo ||
          !/^[\w-]+$/.test(repo) ||
          !number ||
          !/^\d+$/.test(number) ||
          !projectId ||
          !/^[\w-]+$/.test(projectId)
        )
          continue
        pulls.set(target, [repo, number])
      }
      for (const [repo, number] of [...pulls.values()].slice(0, 10)) await pull(c, project, repo, number)
      if (pulls.size > 10) c.gaps.push({ resource: 'pulls', reason: 'truncated', cursor: '10' })
      return c.finish(
        f['System.Title'],
        f['System.WorkItemType'],
        f['System.State'],
        (f['System.Tags'] ?? '').split(';'),
        { rev: String(item.rev), createdBy: f['System.CreatedBy']?.id ?? '' },
        previous,
      )
    },
  }
}
