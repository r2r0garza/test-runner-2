import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { globSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { dispatch, manifest, merge } from '@tickettest/ci'
import { impact } from '@tickettest/maintenance'
import { pinLocal, PlaywrightRunner } from '@tickettest/runner'
import { site } from '../../.plan/example/support/site.mjs'

const mode = process.argv[2]
const root = resolve('.plan/example')
mkdirSync('ci-results', { recursive: true })
const output = mkdtempSync(resolve('ci-results', 'run-'))
const state = resolve('.tickettest/ci')
mkdirSync(state, { recursive: true, mode: 0o700 })
function archive(name, data) {
  writeFileSync(resolve(output, name + '.json'), JSON.stringify(data, null, 2), { flag: 'wx' })
}
function changed() {
  try {
    const diff = execFileSync('git', ['diff', '--name-only', '-z', 'HEAD^1', 'HEAD'], { encoding: 'utf8' })
    return diff.split('\0').filter(Boolean).map(f => f.replace(/^\.plan\/example\//, ''))
  } catch {
    return []
  }
}
const controller = new AbortController()
process.on('SIGINT', () => controller.abort())
process.on('SIGTERM', () => controller.abort())
const bundle = pinLocal(root)
const build = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const preview = site()
preview.prependListener('request', (_, res) => res.setHeader('X-Library-Build', build))
preview.listen(0, '127.0.0.1')
await once(preview, 'listening')
try {
  const url = 'http://127.0.0.1:' + preview.address().port
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  if (!response.ok || response.headers.get('x-library-build') !== build ||
      !(await response.text()).includes('<title>Library</title>')) throw new Error('Wrong preview')
  const files = new Map(globSync('{tests,support}/**/*.ts', { cwd: root }).map(path => [
    path.replaceAll('\\', '/'), readFileSync(resolve(root, path), 'utf8'),
  ]))
  const paths = ['tests/ado-books-42.spec.ts', 'tests/gh-library-17.spec.ts']
  const changes = changed()
  const selection = impact({ files, specs: paths }, [], { files: changes, claims: [] })
  const runner = new PlaywrightRunner(undefined, controller.signal)
  const target = { url, build }
  const matrix = { paths, projects: [], timeoutMs: 60000 }
  const inventory = await runner.list(bundle, target, matrix)
  const m = manifest({
    team: 'demo', app: 'library', suite: bundle.digest, build, seed: 42, mode,
    inventory, projects: [''], durations: {}, shards: 2, workers: 4, capacity: 2, policy: 2,
    role: 'public', slots: ['reader1', 'reader2'], known: [],
    impacted: inventory.filter(t => selection.tests.some(s => s.path === t.path)).map(t => t.id),
    uncertain: !changes.length || !!selection.gaps.length,
    controls: inventory.filter(t => t.path === 'tests/ado-books-42.spec.ts').map(t => t.id),
  })
  archive('manifest', m)
  const reports = await dispatch(state, m, {
    async run(shard, lease, signal) {
      const paths = [...new Set(shard.expected.map(t => t.path))]
      const report = await new PlaywrightRunner(undefined, signal).run(bundle, target, { ...matrix, paths })
      return { lease, report }
    },
    // This preview has no persistent accounts or fixture writes.
    async reconcile() { return true },
  }, controller.signal)
  for (const report of reports) archive('shard-' + report.index, report)
  const result = merge(state, m, reports)
  archive('verdict', result)
  console.log(JSON.stringify(result))
  process.exitCode = result.verdict === 'passed' ? 0 : 1
} finally {
  preview.close()
}
