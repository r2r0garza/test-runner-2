import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { Journal, digest } from '@tickettest/core'
import { jobs, inspect, score, paths, type Sample } from '../qualification/score.js'

test('copied journal migrates and restores the last schema without losing obligations', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'upgrade ñ '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, '.tickettest')
  mkdirSync(dir)
  const source = join(root, 'v1.sqlite')
  const path = join(dir, 'journal.sqlite')
  const old = new DatabaseSync(source)
  old.exec(readFileSync('packages/core/src/migrations/001.sql', 'utf8'))
  old.exec(
    "INSERT INTO tickets VALUES('1','GH-17'); INSERT INTO obligations VALUES('1','a.spec.ts','team','a.spec.ts')",
  )
  old.close()
  copyFileSync(source, path)
  const upgraded = new Journal(root)
  assert.equal(upgraded.db.prepare('PRAGMA user_version').get()?.user_version, 2)
  assert.equal(upgraded.db.prepare('SELECT owner FROM obligations').get()?.owner, 'team')
  upgraded.close()
  copyFileSync(
    join(
      dir,
      readdirSync(dir).find((f) => f.endsWith('.bak'))!,
    ),
    path,
  )
  const restored = new DatabaseSync(path, { readOnly: true })
  assert.equal(restored.prepare('PRAGMA user_version').get()?.user_version, 1)
  assert.equal(restored.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
  assert.equal(restored.prepare('SELECT owner FROM obligations').get()?.owner, 'team')
  restored.close()
})

test('qualification rejects missing, stale, skipped and misattributed evidence', () => {
  const expected = paths
    .slice(0, 2)
    .map((path, i) => ({ path, id: String(i), browser: 'chromium', project: 'chromium' }))
  const sample: Sample = {
    start: 1,
    end: 10,
    digest: 'd',
    report: {
      version: 1,
      digest: 'd',
      target: { build: 'fixed' },
      expected,
      errors: [],
      verdict: 'passed',
      matrix: { paths: paths.slice(0, 2), projects: ['chromium'], timeoutMs: 60000 },
      attempts: expected.map((e, i) => ({
        ...e,
        title: i ? 'ADO-42 clear' : 'GH-17 search',
        started: new Date(5).toISOString(),
        durationMs: 2,
        status: 'passed',
        expectedStatus: 'passed',
        retry: 0,
        errors: [],
        attachments: [],
        steps: (i ? [7, 9, 11, 12] : [7, 8, 10, 13]).map((line) => ({
          location: { file: e.path, line, column: 1 },
          failed: false,
          startMs: 0,
          endMs: 1,
        })),
      })),
    },
  }
  assert.ok(inspect('fixed', sample, 'chromium'))
  const shifted = structuredClone(sample)
  shifted.report.attempts[1]!.started = new Date(9).toISOString()
  assert.ok(inspect('fixed', shifted, 'chromium'))
  for (const change of [
    { started: new Date(11).toISOString() },
    { durationMs: 11 },
    { steps: [] },
    { retry: 1 },
    { status: 'skipped' },
    { started: new Date(0).toISOString() },
    { project: 'other' },
  ]) {
    const bad = structuredClone(sample)
    Object.assign(bad.report.attempts[0]!, change)
    assert.ok(!inspect('fixed', bad, 'chromium'))
  }
  const incomplete = score(
    { fixed: sample },
    'chromium',
    new Set(),
    1,
    10,
    [],
    [
      { minutes: 1, usd: 2, elapsedMs: 3 },
      { minutes: 4, usd: 5, elapsedMs: 6 },
    ],
  )
  assert.ok(!incomplete.ok)
  assert.equal(incomplete.sensitivity.numerator, 0)
  assert.equal(incomplete.p50Ms, 3)
  assert.equal(incomplete.p95Ms, 6)
  assert.equal(incomplete.reviewerMinutes, 5)
  assert.equal(incomplete.authoringUSD, 7)
  const a = sample.report.attempts[0]!
  sample.report.target.build = 'encoding'
  sample.report.verdict = 'failed'
  a.status = 'failed'
  a.errors = ['mismatch']
  a.steps = a.steps!.slice(0, 1)
  a.steps[0]!.failed = true
  a.location = a.steps[0]!.location
  a.assertion = 'BUG1 literal title survives submit'
  assert.ok(inspect('encoding', sample, 'chromium'))
  a.assertion = 'other'
  assert.ok(!inspect('encoding', sample, 'chromium'))
  sample.report.attempts.pop()
  assert.ok(!inspect('encoding', sample, 'chromium'))
})

test('release inventory requires all nine distinct passing cells from this revision', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'matrix '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'tests/qualification'), { recursive: true })
  const dataset = readFileSync('tests/qualification/cases.json')
  writeFileSync(join(root, 'tests/qualification/cases.json'), dataset)
  mkdirSync(join(root, 'cells'))
  const check = () =>
    spawnSync(process.execPath, [resolve('tests/qualification/matrix.mjs')], {
      cwd: root,
      env: { ...process.env, GITHUB_SHA: 'build', BROWSER_RESULT: 'success', PROVIDER_RESULT: 'success' },
    }).status
  for (const platform of ['darwin', 'linux', 'win32']) {
    for (const browser of ['chromium', 'firefox', 'webkit']) {
      const cell = join(root, 'cells', platform + browser)
      mkdirSync(cell)
      writeFileSync(
        join(cell, 'manifest.json'),
        JSON.stringify({
          platform,
          browser,
          dirty: false,
          commit: 'build',
          dataset: digest(dataset),
          ok: true,
          standalone: true,
          approvedIntact: true,
          modelCalls: 0,
          refs: Object.fromEntries(jobs.map((job) => [job, { digest: digest(job), bytes: 50 }])),
          metrics: {
            ok: true,
            passed: jobs,
            completeness: { numerator: 5, denominator: 5 },
            sensitivity: { numerator: 3, denominator: 3 },
          },
        }),
      )
    }
  }
  assert.equal(check(), 0)
  const last = join(root, 'cells/win32webkit/manifest.json')
  const duplicate = join(root, 'cells/linuxwebkit/manifest.json')
  const bad = JSON.parse(readFileSync(last, 'utf8'))
  delete bad.refs.clear
  writeFileSync(last, JSON.stringify(bad))
  assert.equal(check(), 1)
  copyFileSync(duplicate, last)
  assert.equal(check(), 1)
  rmSync(last)
  assert.equal(check(), 1)
})
