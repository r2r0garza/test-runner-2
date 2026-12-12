import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { ImmutableBundle } from '@tickettest/contracts'

export const capabilities = Object.freeze({ trustedLocal: true, verifiedIsolation: false })

export async function disposable<T>(trust: ImmutableBundle['trust'], work: (dir: string) => Promise<T>) {
  if (trust !== 'trusted-local') throw new Error('Verified isolation unavailable')
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'tickettest-'))
  try {
    return await work(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

export async function launch(cwd: string, args: string[], report: string, timeout: number, url?: string, session?: string, signal?: AbortSignal) {
  const env: NodeJS.ProcessEnv = { TICKETTEST_REPORT: report, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1' }
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'USERPROFILE',
    'LOCALAPPDATA', 'APPDATA', 'PLAYWRIGHT_BROWSERS_PATH', 'LANG', 'DISPLAY'])
    if (process.env[key]) env[key] = process.env[key]
  if (session) env.TICKETTEST_SESSION = session
  if (url) env.PLAYWRIGHT_TEST_BASE_URL = env.DEMO_URL = url

  const windows = process.platform === 'win32'
  signal?.throwIfAborted()
  const worker = spawn(process.execPath, args, { cwd, env, detached: !windows, stdio: 'ignore' })
  const closed = new Promise<number | null>((resolve, reject) => {
    worker.once('error', reject)
    worker.once('close', resolve)
  })
  const timer = new AbortController()
  const cancelled = new Promise<'cancelled'>(resolve => {
    signal?.addEventListener('abort', () => resolve('cancelled'), { once: true, signal: timer.signal })
  })
  try {
    const code = await Promise.race([closed, cancelled, delay(timeout, 'timeout', { signal: timer.signal })])
    if (code !== 'timeout' && code !== 'cancelled') return code
    const pid = worker.pid!
    if (windows) {
      const kill = spawnSync(join(process.env.SystemRoot!, 'System32', 'taskkill.exe'),
        ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
      if (kill.status !== 0) worker.kill()
    } else {
      // Give Playwright a chance to close browsers and managed web servers.
      for (const signal of ['SIGINT', 'SIGKILL'] as const) {
        try { process.kill(-pid, signal) }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') break
          throw error
        }
        if (signal === 'SIGINT') await delay(1000)
      }
    }
    await closed
    return code
  } finally {
    timer.abort()
  }
}
