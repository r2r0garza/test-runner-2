import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir, release } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { chromium, firefox, webkit } from '@playwright/test'
import { Artifacts, digest } from '@tickettest/core'
import { RunReport, type ArtifactRef } from '@tickettest/contracts'
import { affected } from '@tickettest/helpers'
import { pinLocal, PlaywrightRunner } from '@tickettest/runner'
import { playback, timeline } from '@tickettest/verification'
import { resolveProgram, run } from '@tickettest/platform'
import { drills } from './drills.js'
import { apps } from './apps.js'
import { jobs, paths, score, type Job, type Sample } from './score.js'

const browser = process.argv[2] ?? 'chromium'
assert.ok(['chromium', 'firefox', 'webkit'].includes(browser))
const started = Date.now()
const root = resolve('.tickettest/qualification')
mkdirSync(root, { recursive: true, mode: 0o700 })
const dir = mkdtempSync(join(root, browser + '-'))
const store = new Artifacts(dir)
const refs: Partial<Record<Job, ArtifactRef>> = {}
const git = (...args: string[]) => execFileSync('git', args)
const commit = git('rev-parse', 'HEAD').toString().trim()
const dataset = readFileSync('tests/qualification/cases.json')
const cases = z
  .array(
    z.object({
      id: z.string(),
      app: z.enum(['library', 'notes', 'approvals', 'store']),
      difficulty: z.enum(['easy', 'medium', 'hard']),
      ticket: z.string().min(1),
    }),
  )
  .parse(JSON.parse(dataset.toString()))
const reviews = process.argv[3]
  ? z
      .array(
        z.strictObject({
          id: z.string().refine((id) => cases.some((c) => c.id === id)),
          minutes: z.number().nonnegative(),
          usd: z.number().nonnegative(),
          elapsedMs: z.int().nonnegative(),
        }),
      )
      .parse(JSON.parse(readFileSync(process.argv[3], 'utf8')))
  : []
assert.equal(new Set(reviews.map((r) => r.id)).size, reviews.length)
assert.deepEqual(
  cases.map((c) => c.id),
  ['GH-17', 'ADO-42', 'GH-81', 'ADO-82', 'GH-83', 'GH-84', 'ADO-85'],
)
const timeoutMs = 60000
const env: NodeJS.ProcessEnv = {}
for (const name of [
  'PATH',
  'HOME',
  'USERPROFILE',
  'SystemRoot',
  'TEMP',
  'TMP',
  'TMPDIR',
  'APPDATA',
  'LOCALAPPDATA',
  'PLAYWRIGHT_BROWSERS_PATH',
  'LANG',
  'DISPLAY',
  'npm_config_cache',
])
  if (process.env[name]) env[name] = process.env[name]
const manifest = {
  commit,
  dirty: !!git('status', '--porcelain').length,
  dataset: digest(dataset),
  started,
  platform: process.platform,
  arch: process.arch,
  os: release(),
  node: process.version,
  npm: process.env.npm_config_user_agent?.split(' ')[0],
  browser,
  version: '',
  timeoutMs,
  workers: 1,
  retries: 0,
  reviewIds: reviews.map((r) => r.id),
  refs,
  selected: [] as string[],
  drills: [] as string[],
  playwright: JSON.parse(readFileSync('node_modules/@playwright/test/package.json', 'utf8')).version,
  harness: digest(
    Buffer.concat(
      ['run.ts', 'apps.ts', 'temporary.spec.txt', 'score.ts', 'drills.ts', 'offline.cjs'].map((file) =>
        readFileSync('tests/qualification/' + file),
      ),
    ),
  ),
  standalone: false,
  approvedIntact: false,
  modelCalls: null as number | null,
  providers: {
    gh: 'unverified',
    az: 'unverified',
    codex: 'unverified',
    claude: 'unverified',
    copilot: 'unverified',
  },
}
const cwd = mkdtempSync(join(tmpdir(), 'Prueba Ñ '))
console.log(dir)
const samples: Partial<Record<Job, Sample>> = {}
const playable = new Set<string>()
async function standalone(url: string) {
  const log = join(dir, 'access.log')
  const guard = resolve('tests/qualification/offline.cjs')
  const restricted = {
    ...env,
    PATH: process.env.PATH,
    DEMO_URL: url,
    REPLAY_LOG: log,
    NODE_OPTIONS: '--require=' + JSON.stringify(guard),
  }
  const probe = await run(process.execPath, ['-e', "require('net').connect(443,'blocked.invalid')"], {
    cwd,
    env: restricted,
  })
  assert.ok(probe.code !== 0 && readFileSync(log, 'utf8').includes('denied'))
  writeFileSync(log, '')
  const plain = await run(
    process.execPath,
    ['node_modules/@playwright/test/cli.js', 'test', '--reporter=json'],
    { cwd, env: restricted, timeoutMs },
  )
  const events = readFileSync(log, 'utf8').split('\n')
  assert.ok(events.filter((e) => e === 'loaded').length >= 2)
  manifest.modelCalls = events.filter((e) => e === 'denied').length
  assert.equal(manifest.modelCalls, 0)
  assert.equal(plain.code, 0, 'Standalone Playwright replay failed')
  const { stats } = JSON.parse(plain.stdout.text)
  assert.ok(stats.expected === 2 && !stats.skipped && !stats.flaky && !stats.unexpected)
  manifest.standalone = true
}

async function benchmark() {
  const original = process.env.PATH
  try {
    for (const path of [
      'package.json',
      'package-lock.json',
      'playwright.config.ts',
      'support/library.ts',
      'support/site.mjs',
      ...paths.slice(0, 2),
    ]) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true })
      writeFileSync(join(cwd, path), git('show', commit + ':.plan/example/' + path))
    }
    const install = await run(
      process.execPath,
      [process.env.npm_execpath!, 'ci', '--offline', '--ignore-scripts', '--no-audit'],
      { cwd, env, timeoutMs },
    )
    assert.equal(install.code, 0, install.stderr.text)
    const instance = await { chromium, firefox, webkit }[browser]!.launch()
    manifest.version = instance.version()
    await instance.close()
    const { site } = await import(pathToFileURL(join(cwd, 'support/site.mjs')).href)
    const config = join(cwd, 'playwright.config.ts')
    const base = readFileSync(config, 'utf8')
    const project = `workers:1, projects:[{ name:'${browser}', use:{ browserName:'${browser}' } }],`
    writeFileSync(config, base.replace('retries:', project + ' retries:'))
    const approved = pinLocal(cwd)
    const specs = paths.slice(0, 2)
    const files = new Map(
      [...specs, 'support/library.ts'].map((p) => [p, readFileSync(join(cwd, p), 'utf8')]),
    )
    manifest.selected = affected({ files, specs }, 'support/library.ts').specs

    const bin = join(cwd, 'node_modules', '.bin')
    // The Linux MiniBrowser wrapper also resolves its installation via readlink -f.
    if (browser === 'webkit' && process.platform !== 'win32') {
      for (const name of ['bash', 'dirname', 'uname'])
        symlinkSync(name === 'bash' ? '/bin/bash' : '/usr/bin/' + name, join(bin, name))
      if (process.platform === 'linux') symlinkSync('/usr/bin/readlink', join(bin, 'readlink'))
    }
    process.env.PATH = bin
    for (const cli of ['gh', 'az', 'codex', 'claude', 'copilot'])
      assert.throws(() => resolveProgram(cli, cwd))
    for (const job of jobs) {
      const temporary = job === 'temporary'
      if (temporary) {
        assert.equal(pinLocal(cwd).digest, approved.digest)
        manifest.approvedIntact = true
        copyFileSync('tests/qualification/temporary.spec.txt', join(cwd, paths[2]!))
        copyFileSync('packages/runner/fixtures/record.ts', join(cwd, 'tests/record.ts'))
        writeFileSync(config, `export default { ${project} use:{video:'on',baseURL:process.env.DEMO_URL} }`)
      }
      const build = job === 'repeat' ? 'fixed' : job
      const server = (temporary ? apps() : site(build)).listen(0, '127.0.0.1')
      await once(server, 'listening')
      try {
        const url = 'http://127.0.0.1:' + server.address().port
        if (job === 'fixed') await standalone(url)
        const runner = new PlaywrightRunner(
          undefined,
          undefined,
          temporary
            ? {
                authorizedSynthetic: true,
                retain: (bytes) => store.put(bytes),
              }
            : undefined,
        )
        const bundle = temporary ? pinLocal(cwd) : approved
        const start = Date.now()
        const report = await runner.run(
          bundle,
          { url, build },
          {
            paths: temporary ? paths.slice(2) : paths.slice(0, 2),
            projects: [browser],
            timeoutMs,
          },
        )
        refs[job] = store.put(
          Buffer.from(JSON.stringify({ report, start, end: Date.now(), digest: bundle.digest })),
        )
        console.log(job, report.verdict, report.errors)
      } finally {
        server.close()
      }
    }
  } finally {
    process.env.PATH = original
    rmSync(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
}

try {
  await benchmark()
  for (const job of jobs) {
    const sample = JSON.parse(store.read(refs[job]!).toString())
    samples[job] = { ...sample, report: RunReport.parse(sample.report) }
  }
  for (const a of samples.temporary!.report.attempts) {
    const clips = a.steps?.flatMap((_, i) => timeline(a, i, a.id, a.title!)) ?? []
    if (!clips.length || clips.length !== a.steps?.length || a.pages?.length !== 1) continue
    await playback(store, clips)
    playable.add(a.title!.split(' ')[0]!)
  }
  manifest.drills = await drills()
} finally {
  const metrics = score(samples, browser, playable, started, Date.now(), manifest.selected, reviews)
  const ok =
    metrics.ok &&
    manifest.standalone &&
    manifest.approvedIntact &&
    manifest.modelCalls === 0 &&
    manifest.drills.length > 0
  const outcomes = cases.map(({ id, app, difficulty }) => ({
    id,
    app,
    difficulty,
    status: metrics.blocked.some((b) => b.id === id)
      ? 'blocked'
      : metrics.rejected.some((r) => r.id === id)
        ? 'rejected'
        : metrics.unresolved.some((gap) => gap.startsWith(id + '@'))
          ? 'incomplete'
          : 'completed',
  }))
  const json = JSON.stringify(
    { ...manifest, outcomes, metrics, ok, elapsedMs: Date.now() - started },
    null,
    2,
  )
  assert.doesNotMatch(json, /planted-secret|PRIVATE_MARKER|synthetic-secret/)
  writeFileSync(join(dir, 'manifest.json'), json)
  console.log(json)
  if (!ok) process.exitCode = 1
}
