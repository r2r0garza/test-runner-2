import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { Coordinator, Journal } from '@tickettest/core'
import { Profile, Tracker } from '@tickettest/contracts'
import {
  azureIdentity,
  captureHandler,
  connect,
  exportFile,
  fileTracker,
  intake,
  latest,
  tracker,
  type Request,
} from '@tickettest/trackers'

const gh = { provider: 'github', repository: 'sample/books', principal: '7' }
const az = {
  provider: 'ado',
  organization: 'org',
  project: 'Team A',
  tenant: 'tenant',
  principal: 'person',
  fields: { acceptance: 'Custom.AC', expected: 'Custom.Expected' },
}
const issue = {
  number: 17,
  node_id: 'I_a',
  state: 'open',
  labels: [{ name: 'bug' }],
  title: 'Search',
  user: { id: 8 },
  created_at: '2026-01-01T01:00:00+01:00',
  body: '<script>bad()</script><li>Find &amp; show</li> token=ghp_abcdef #12',
}
function githubFixture() {
  const state = { text: 'yes', head: 'abc', denied: false, deleted: false, attempts: 0, tag: 'bug' }
  const request: Request = async (path) => {
    if (path === 'user') return { status: 200, body: { id: 7 } }
    const route = path.replace(/^repos\/[^/]+\/[^/]+/, '')
    switch (route) {
      case 'graphql':
        return {
          status: 200,
          body: {
            data: {
              node: {
                closedByPullRequestsReferences: {
                  nodes: [{ number: 83, repository: { nameWithOwner: gh.repository } }],
                  pageInfo: { hasNextPage: false },
                },
              },
            },
          },
        }
      case '':
        return { status: 200, body: { id: 102 } }
      case '/issues/17':
        return { status: 200, body: { ...issue, labels: [{ name: state.tag }] } }
      case '/issues/17/comments?per_page=100&page=1':
        if (state.denied) return { status: 403 }
        if (!state.attempts++) return { status: 429 }
        return { status: 200, next: 'next', body: [{ id: 1, user: { id: 7 }, body: state.text }] }
      case '/issues/17/comments?per_page=100&page=2':
        return { status: 200, body: state.deleted ? [] : [{ id: 2, user: { id: 9 }, body: 'no' }] }
      case '/issues/17/timeline?per_page=100&page=1':
        return {
          status: 200,
          body: [83, 84].map((number) => ({
            id: number,
            event: 'cross-referenced',
            source: { issue: { number, repository: { full_name: gh.repository }, pull_request: {} } },
          })),
        }
      case '/issues/83/comments?per_page=100&page=1':
        return { status: 200, body: [] }
      case '/pulls/84':
        return { status: 404 }
      case '/pulls/83':
        return {
          status: 200,
          body: { head: { sha: state.head }, state: 'merged', merged: true, merge_commit_sha: 'def' },
        }
      case '/pulls/83/files?per_page=100&page=1':
        return { status: 200, body: [{ filename: 'form.ts' }] }
      case '/pulls/83/reviews?per_page=100&page=1':
        return { status: 200, body: [{ id: 2, user: { id: 7 }, body: 'ok' }] }
      case '/pulls/83/comments?per_page=100&page=1':
        return { status: 403 }
      default:
        throw new Error('Unexpected request ' + path)
    }
  }
  return { request, state }
}

function workspace(t: import('node:test').TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'intake-'))
  const j = new Journal(root)
  t.after(() => {
    j.close()
    rmSync(root, { force: true, recursive: true })
  })
  return j
}

test('GitHub pages, bounded retry, inaccessible PR, sanitized offline CLI round trip', async (t) => {
  const j = workspace(t)
  const { request, state } = githubFixture()
  const provider = tracker(gh, request)
  Tracker.parse(provider)
  const { snapshots, results } = await intake(j, provider, 'https://github.com/sample/books/issues/17')
  assert.equal(state.attempts, 2)
  const s = snapshots[0]!
  assert.equal(s.evidence.find((e) => e.id === 'body')!.created, '2026-01-01T00:00:00.000Z')
  assert.deepEqual(
    s.evidence.filter((e) => e.kind === 'comment').map((e) => e.text),
    ['yes', 'no'],
  )
  assert.deepEqual(s.evidence.find((e) => e.head)?.paths, ['form.ts'])
  assert.deepEqual(
    s.gaps.map((g) => g.reason),
    ['denied', 'hidden'],
  )
  const raw = exportFile(snapshots)
  assert.doesNotMatch(raw, /bad\(\)|ghp_/)
  assert.throws(() => fileTracker(raw.replace('Search', 'Changed')))
  assert.throws(() => exportFile([{ ...s, ref: { ...s.ref, host: 'wrong.com' } }]))
  const offline = await intake(j, fileTracker(raw), '', true)
  assert.deepEqual(offline.snapshots, snapshots)
  assert.equal(offline.results[0]!.id, results[0]!.id)
  assert.deepEqual(offline.results[0]!.changes, {})
  const file = join(j.root, 'bundle.json')
  writeFileSync(file, raw)
  for (const cmd of ['doctor', 'import', 'refresh']) {
    const run = spawnSync(process.execPath, ['packages/cli/tickettest.mjs', cmd, j.root, '--file', file], {
      encoding: 'utf8',
    })
    assert.equal(run.status, 0, run.stderr)
    assert.doesNotMatch(run.stdout, /Find & show/)
  }
  assert.equal(j.db.prepare('SELECT * FROM obligations').all().length, 1)
})

test('refresh distinguishes edits, changed heads, lost access and deletions, retains moved aliases', async (t) => {
  const j = workspace(t)
  const { request, state } = githubFixture()
  const run = (profile = gh) => intake(j, tracker(profile, request), profile.repository + '#17')
  const first = await run()
  state.tag = 'changed'
  assert.equal((await run()).results[0]!.revision, first.results[0]!.revision)
  state.text = 'edited'
  state.head = 'fed'
  state.deleted = true
  const next = await run()
  assert.equal(next.results[0]!.changes?.['comment:1'], 'edited')
  assert.equal(next.results[0]!.changes?.['comment:2'], 'deleted')
  assert.equal(next.results[0]!.changes?.['pr:sample/books#83'], 'head_changed')
  state.denied = true
  assert.equal((await run()).results[0]!.changes?.['comment:1'], 'access_lost')
  const moved = await run({ ...gh, repository: 'new/books' })
  assert.equal(moved.results[0]!.id, first.results[0]!.id)
  assert.deepEqual(moved.snapshots[0]!.aliases, ['sample/books', 'new/books'])
  const other = await intake(j, tracker({ ...gh, host: 'example.com' }, request), 'sample/books#17')
  assert.notEqual(other.results[0]!.path, first.results[0]!.path)
})

const azureFixture: Request = async (path) => {
  if (path.startsWith('_apis/connectionData'))
    return { status: 200, body: { instanceId: 'collection', authenticatedUser: { id: 'person' } } }
  if (path.startsWith('Team%20A/_apis/wit/wiql/'))
    return { status: 200, body: { workItems: [{ id: 17 }, { id: 17 }, { id: 18 }] } }
  if (path.includes('workitems/18?')) return { status: 403 }
  if (path.includes('workitems/17?'))
    return {
      status: 200,
      body: {
        id: 17,
        rev: 3,
        fields: {
          'System.TeamProject': 'Team A',
          'System.Title': 'Books',
          'System.Tags': 'two; one',
          'System.State': 'Active',
          'System.WorkItemType': 'Bug',
          'Custom.AC': '<div>Return only one</div>',
        },
        deniedFields: ['Custom.Expected'],
        relations: [
          { url: 'vstfs:///Git/PullRequestId/team%2Frepo%2F42' },
          { url: 'vstfs:///Build/Build/88' },
        ],
      },
    }
  if (path.includes('/comments?'))
    return path.endsWith('&continuationToken=two%2B')
      ? { status: 200, body: { comments: [{ id: 2, text: 'Second' }] } }
      : {
          status: 200,
          body: { comments: [{ id: 1, text: 'First', createdBy: { id: 'a' } }], continuationToken: 'two+' },
        }
  if (path.includes('/revisions?'))
    return { status: 200, body: { value: [{ rev: 3, fields: { 'System.History': 'Updated' } }] } }
  if (path.includes('/pullRequests/42?'))
    return { status: 200, body: { title: 'Fix', lastMergeSourceCommit: { commitId: 'abc' } } }
  if (path.includes('/iterations?')) return { status: 200, body: { value: [{ id: 1 }] } }
  if (path.includes('/changes?'))
    return { status: 200, body: { changeEntries: [{ item: { path: '/app.ts' } }] } }
  if (path.includes('/threads?')) return { status: 429, retry: 60 }
  throw new Error('Unexpected ' + path)
}

test('Azure work item URL aliases share one scoped obligation and discard share parameters', async (t) => {
  const j = workspace(t)
  const provider = tracker(az, azureFixture)
  const first = await intake(j, provider, 'org/Team A#17')
  for (const prefix of [
    'dev.azure.com/org/Team%20A',
    'org.visualstudio.com/Team%20A',
    'org.visualstudio.com/DefaultCollection/Team%20A',
    'dev.azure.com/org',
    'org.visualstudio.com',
  ]) {
    const input = 'https://' + prefix + '/_workitems/edit/17/?source=share#discussion'
    const next = await intake(j, provider, input, true)
    assert.equal(next.results[0]!.id, first.results[0]!.id)
    assert.equal(next.results[0]!.revision, first.results[0]!.revision)
    assert.deepEqual(next.results[0]!.changes, {})
    assert.equal(next.snapshots[0]!.ref.url, 'https://dev.azure.com/org/Team%20A/_workitems/edit/17')
  }
  assert.equal(j.db.prepare('SELECT * FROM obligations').all().length, 1)
  for (const prefix of [
    'https://other.visualstudio.com/Team%20A',
    'https://dev.azure.com/other/Team%20A',
    'https://org.visualstudio.com/OtherCollection/Team%20A',
    'https://org.visualstudio.com/DefaultCollection/Other',
    'https://org.visualstudio.com.example.org/Team%20A',
    'https://org.visualstudio.com@dev.azure.com/org/Team%20A',
    'http://dev.azure.com/org/Team%20A',
  ])
    await assert.rejects(provider.resolve(prefix + '/_workitems/edit/17'))
})

test('Azure saved query freezes distinct obligations including denied items, custom fields and continuation', async (t) => {
  const j = workspace(t)
  const provider = tracker(az, azureFixture)
  const refs = await provider.resolve('query:all')
  assert.ok(Object.isFrozen(refs) && Object.isFrozen(refs[0]))
  const { snapshots, results } = await intake(j, provider, 'query:all')
  assert.equal(results.length, 2)
  assert.match(results[1]!.failure!, /denied/)
  assert.equal(latest(j, results[1]!.key).snapshot, undefined)
  const s = snapshots[0]!
  assert.equal(s.fields.acceptance, 'Return only one')
  assert.deepEqual(s.tags, ['one', 'two'])
  assert.deepEqual(
    s.evidence.filter((e) => e.kind === 'comment').map((e) => e.text),
    ['First', 'Second'],
  )
  assert.ok(s.evidence.find((e) => e.text === 'Build 88'))
  assert.deepEqual(s.evidence.find((e) => e.head)?.paths, ['/app.ts'])
  assert.deepEqual(
    s.gaps.map((g) => g.reason),
    ['denied', 'throttled'],
  )
  assert.equal(s.gaps[1]!.cursor, '1')
  assert.deepEqual((await intake(j, fileTracker(exportFile(snapshots)), '')).snapshots, snapshots)
})

test('wrong principal stops before repository or ticket reads and wrong tenant stops before token acquisition', async () => {
  for (const p of [gh, az]) {
    const calls: string[] = []
    await assert.rejects(
      tracker(p, async (path) => {
        calls.push(path)
        return { status: 200, body: { id: 5, authenticatedUser: { id: 'other' } } }
      }).probe(),
      /principal mismatch/,
    )
    assert.equal(calls.length, 1)
  }
  if (process.env.CI) return
  await assert.rejects(
    connect(Profile.parse(az), undefined, async (_, args) => {
      assert.equal(args[1], 'show')
      return {
        code: 0,
        timedOut: false,
        stdout: { text: '{"tenantId":"other"}', truncated: false },
        stderr: { text: '', truncated: false },
      }
    }),
    /tenant mismatch/,
  )
})

for (const provider of ['github', 'ado']) {
  const optIn = process.env['TICKETTEST_LIVE_' + provider.toUpperCase()]
  test('live CLI intake ' + provider, { skip: !optIn }, async (t) => {
    const { profile, input } = JSON.parse(readFileSync(optIn!, 'utf8'))
    assert.equal(profile.provider, provider)
    assert.equal(Profile.parse(profile).auth, 'cli')
    const j = workspace(t)
    await assert.rejects(intake(j, tracker({ ...profile, principal: 'wrong' }), input), /principal mismatch/)
    const result = await intake(j, tracker(profile), input)
    assert.equal(result.snapshots.length, 1)
  })
}

test('a hidden issue invalidates the last readable capture without claiming deletion', async (t) => {
  const j = workspace(t)
  const { request } = githubFixture()
  const input = 'sample/books#17'
  const first = await intake(j, tracker(gh, request), input)
  const { id, key } = first.results[0]!
  const c = new Coordinator(j, {
    register: () => ({ version: 1, kind: 'checkpoint', data: null }),
    capture: captureHandler(j),
  })
  await c.step(id, 'test')
  await c.step(id, 'test')
  assert.equal(j.job(id).stage, 'interpret')
  const hidden = tracker(gh, (path) =>
    path.endsWith('/issues/17') ? Promise.resolve({ status: 404 }) : request(path),
  )
  const refresh = await intake(j, hidden, input, true)
  assert.match(refresh.results[0]!.failure!, /hidden/)
  assert.equal(latest(j, key).snapshot, undefined)
  assert.equal(j.job(id).stage, 'capture')
  assert.deepEqual(await c.step(id, 'test'), { version: 1, kind: 'stop', reason: 'needs_access' })
})

test(
  'host-pinned gh transport strips overrides and checks the identity again on 401',
  { skip: !!process.env.CI },
  async () => {
    const calls: string[][] = []
    const session = await connect(Profile.parse(gh), undefined, async (program, args, options) => {
      calls.push(args)
      assert.equal(program, 'gh')
      assert.equal(args[args.indexOf('--hostname') + 1], 'github.com')
      assert.equal(options?.env?.GH_PROMPT_DISABLED, '1')
      assert.equal(options?.env?.GH_TOKEN, undefined)
      const route = args.at(-1)
      const status = route === 'issue' && calls.length === 4 ? 401 : 200
      const text =
        'HTTP/2.0 ' +
        status +
        ' OK\r\nLink: <next>; rel="next"\r\n\r\n' +
        JSON.stringify({ id: route === 'user' ? 7 : 123 })
      return {
        code: status === 200 ? 0 : 1,
        timedOut: false,
        stdout: { text, truncated: false },
        stderr: { text: '', truncated: false },
      }
    })
    assert.equal((await session.request('issue')).next, 'next')
    assert.equal(calls.filter((args) => args.at(-1) === 'user').length, 2)
    assert.equal(calls.length, 8)
  },
)

test('legacy gh retries only an unsupported --active flag and still pins the principal', { skip: !!process.env.CI }, async () => {
  const calls: string[][] = []
  const probe = (message: string) => connect(Profile.parse(gh), undefined, async (program, args) => {
    calls.push(args)
    assert.equal(program, 'gh')
    assert.equal(args[args.indexOf('--hostname') + 1], 'github.com')
    const failed = args.includes('--active')
    return {
      code: failed ? 1 : 0,
      timedOut: false,
      stdout: { text: args[0] === 'api' ? 'HTTP/2.0 200 OK\r\n\r\n{"id":8}' : '', truncated: false },
      stderr: { text: failed ? message : '', truncated: false },
    }
  })
  await assert.rejects(probe('unknown flag: --active\n\nUsage: gh auth status [flags]'), /principal mismatch/)
  assert.deepEqual(calls, [
    ['auth', 'status', '--active', '--hostname', 'github.com'],
    ['auth', 'status', '--hostname', 'github.com'],
    ['api', '--hostname', 'github.com', '--include', 'user'],
  ])
  calls.length = 0
  await assert.rejects(probe('Invalid credentials'), /gh auth login/)
  assert.equal(calls.length, 1)
})

test('scoped search freezes IDs, refuses foreign URLs and records a text boundary', async () => {
  const calls: string[] = []
  const provider = tracker(gh, async (path) => {
    calls.push(path)
    if (path === 'user') return { status: 200, body: { id: 7 } }
    if (path === 'repos/sample/books') return { status: 200, body: { id: 102 } }
    if (path.startsWith('search/issues?'))
      return {
        status: 200,
        body: {
          total_count: 1,
          items: [{ ...issue, html_url: 'https://github.com/sample/books/issues/17' }],
        },
      }
    if (path.endsWith('/issues/17')) return { status: 200, body: { ...issue, body: '😀'.repeat(500001) } }
    if (path === 'graphql') return { status: 403 }
    throw new Error('Unexpected route')
  })
  await assert.rejects(provider.resolve('https://wrong.com/sample/books/issues/17'))
  const refs = await provider.resolve('search:is:issue')
  assert.equal(refs.length, 1)
  assert.ok(calls.some((path) => path.includes('repo%3Asample%2Fbooks')))
  const snapshot = await provider.capture(refs[0]!)
  assert.ok(snapshot.gaps.some((g) => g.resource === 'text' && g.reason === 'truncated'))
  assert.ok(fileTracker(exportFile([snapshot])))
})

test('CI refuses implicit CLI sign-in and workload identity is checked before repository reads', async () => {
  const original = process.env.CI
  process.env.CI = '1'
  try {
    await assert.rejects(
      connect(Profile.parse(gh), undefined, async () => assert.fail('interactive launch')),
      /in CI/,
    )
    const calls: string[] = []
    const provider = tracker(
      { ...gh, auth: { kind: 'workload', env: 'TEST_WORKLOAD' } },
      async (path, query) => {
        calls.push(path)
        assert.match(query!, /viewer/)
        return { status: 200, body: { data: { viewer: { id: 'wrong' } } } }
      },
    )
    await assert.rejects(provider.probe(), /principal mismatch/)
    assert.deepEqual(calls, ['graphql'])
  } finally {
    if (original === undefined) delete process.env.CI
    else process.env.CI = original
  }
})

test(
  'Azure credential process scopes the bearer token and discards raw output',
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'azure fixture '))
    const cwd = process.cwd()
    const { PATH, CI } = process.env
    t.after(() => {
      process.chdir(cwd)
      if (PATH === undefined) delete process.env.PATH
      else process.env.PATH = PATH
      if (CI !== undefined) process.env.CI = CI
      rmSync(root, { recursive: true, force: true, maxRetries: 3 })
    })

    // Both real processes invoke "az account ...", so Node runs the local account script.
    if (process.platform === 'win32') copyFileSync(process.execPath, join(root, 'az.exe'))
    else symlinkSync(process.execPath, join(root, 'az'))
    writeFileSync(
      join(root, 'account'),
      `const args = process.argv.slice(2).join(' ')
if (args === 'show --output json') console.log('{"tenantId":"tenant"}')
else if (args === 'get-access-token --tenant tenant --resource 499b84ac-1321-427f-aa17-267ca6975798 --output json')
  console.log('{"tenant":"tenant","accessToken":"test-value","other":"discard"}')
else process.exitCode = 1
`,
    )
    process.chdir(root)
    process.env.PATH = root
    delete process.env.CI
    const calls = t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
      assert.equal(url.origin, 'https://dev.azure.com')
      assert.equal(options.redirect, 'error')
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer test-value')
      assert.equal(new Headers(options.headers).get('X-VSS-ForceMsaPassThrough'), 'true')
      return Response.json({ authenticatedUser: { id: 'person' }, instanceId: 'collection' })
    })
    const session = await connect(Profile.parse(az))
    assert.equal(calls.mock.callCount(), 1)
    await assert.rejects(session.request('https://other.example/path'), /Invalid tracker route/)
    assert.doesNotMatch(JSON.stringify(session), /test-value|discard/)
    const identity = await azureIdentity('org', 'Team A')
    assert.equal(identity.profile.principal, 'person')
    assert.equal(identity.profile.tenant, 'tenant')
    assert.doesNotMatch(JSON.stringify(identity), /test-value|discard/)
    calls.mock.mockImplementation(async () => new Response('private denial details', { status: 403 }))
    await assert.rejects(connect(Profile.parse(az)), /denied access to https:\/\/dev.azure.com\/org\//)
  },
)

test('review parents, missing replies and pinned revisions survive offline transfer', async (t) => {
  const { request } = githubFixture()
  for (const [profile, input, transport] of [
    [gh, 'sample/books#17', request],
    [az, 'org/Team A#17', azureFixture],
  ] as const) {
    const provider = tracker(profile, async (path, query) => {
      if (path.includes('/pulls/83/comments?'))
        return {
          status: 200,
          body: [
            {
              id: 9,
              in_reply_to_id: 8,
              body: 'Yes.',
              commit_id: 'abc',
              created_at: '2026-01-02T10:00:00Z',
              updated_at: '2026-01-02T11:00:00Z',
            },
          ],
        }
      if (path.includes('/threads?'))
        return {
          status: 200,
          body: {
            value: [
              {
                id: 5,
                comments: [
                  { id: 8, isDeleted: true },
                  {
                    id: 9,
                    parentCommentId: 8,
                    content: 'Yes.',
                    publishedDate: '2026-01-02T10:00:00Z',
                    lastUpdatedDate: '2026-01-02T11:00:00Z',
                  },
                ],
              },
            ],
          },
        }
      return transport(path, query)
    })
    const { snapshots } = await intake(workspace(t), provider, input)
    const offline = fileTracker(exportFile(snapshots))
    const saved = await offline.capture(snapshots[0]!.ref)
    const reply = saved.evidence.find((e) => e.text === 'Yes.')!
    assert.ok(reply.thread)
    assert.match(reply.parent!, /:8$/)
    assert.equal(reply.head, 'abc')
    assert.notEqual(reply.created, reply.updated)
    assert.ok(saved.gaps.some((g) => g.resource === reply.parent && g.reason === 'missing'))
  }
})
