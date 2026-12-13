import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, symlinkSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ProjectConfig, Diagnostic, TicketRef } from '@tickettest/contracts'
import { atomicWrite, workspacePath, resolveProgram, run } from '@tickettest/platform'

test('CLI works outside a project and doctor fails closed', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'prueba Ñ '))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const cli = resolve('packages/cli/tickettest.mjs')
  const invoke = (...args: string[]) => run(process.execPath, [cli, ...args], { cwd })
  assert.match((await invoke('--help')).stdout.text, /doctor/)
  assert.equal((await invoke('--version')).stdout.text.trim(), '0.1.0')
  mkdirSync(join(cwd, 'testing'))
  const path = workspacePath(cwd, 'testing/project.json')
  for (const config of ['{', '{"version":2}', '{"version":1,"account":"private"}']) {
    atomicWrite(path, config)
    assert.equal((await invoke('doctor', cwd)).code, 2)
    assert.deepEqual(readdirSync(cwd), ['testing'])
    assert.deepEqual(readdirSync(join(cwd, 'testing')), ['project.json'])
  }
  atomicWrite(path, JSON.stringify(ProjectConfig.parse({ version: 1 })))
  assert.equal((await invoke('doctor', cwd)).code, 0)
  assert.throws(() => TicketRef.parse({ version: 1, canonical: ' ' }))
  assert.throws(() => Diagnostic.parse({ code: 'unknown' }))
  symlinkSync(tmpdir(), join(cwd, 'escape'), 'junction')
  for (const path of ['../a', '/abs', 'escape/a', 'Testing/a', 'CON.txt', 'C:/a', 'a\\b'])
    assert.throws(() => workspacePath(cwd, path))
})

test('portable child arguments, limits and cancellation', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'prueba Ñ '))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const arg = 'hello & $HOME | *'
  atomicWrite(
    join(cwd, 'hola ñ.mjs'),
    "console.log(process.argv[2]);console.error('x'.repeat(80));process.exitCode=7",
  )
  const result = await run('hola ñ.mjs', [arg], { cwd, maxBytes: 32 })
  assert.equal(result.code, 7)
  assert.equal(result.stdout.text.trim(), arg)
  assert.equal(result.stderr.text.length, 32)
  assert.ok(result.stderr.truncated)
  const delay = ['-e', 'setInterval(()=>{},1000)']
  assert.ok((await run(process.execPath, delay, { timeoutMs: 50 })).timedOut)
  await assert.rejects(run(process.execPath, delay, { signal: AbortSignal.timeout(50) }), /timeout/i)
  await assert.rejects(run('missing.cmd', []), /shim/)
  await assert.rejects(run('missing-tickettest-program', []), /unavailable/)
})

test('Windows Azure CLI resolves the bundled interpreter without running az.cmd', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'Azure CLI '))
  const bin = join(root, 'wbin')
  mkdirSync(bin)
  atomicWrite(join(bin, 'az.cmd'), 'exit /b 1')
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const path = process.env.PATH
  t.after(() => {
    Object.defineProperty(process, 'platform', platform)
    if (path === undefined) delete process.env.PATH
    else process.env.PATH = path
    rmSync(root, { recursive: true, force: true })
  })
  Object.defineProperty(process, 'platform', { value: 'win32' })
  process.env.PATH = bin
  assert.throws(() => resolveProgram('az', root), /unavailable/)
  const python = join(root, 'python.exe')
  atomicWrite(python, '')
  assert.deepEqual(resolveProgram('az', root), [python, ['-IBm', 'azure.cli']])
  assert.throws(() => resolveProgram('az.cmd', root), /shim/)
})
