import { spawn, spawnSync } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, isAbsolute, resolve } from 'node:path'

export function resolveProgram(program: string, cwd: string) {
  if (/\.[cm]?js$/i.test(program)) {
    const file = resolve(cwd, program)
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error('Missing JS entry point')
    return [process.execPath, [file]] as const
  }
  if (/\.(cmd|bat|ps1)$/i.test(program)) throw new Error('Unsafe shim. Specify a JS entry point.')
  const win = process.platform === 'win32'
  const name = win && !/\.exe$/i.test(program) ? program + '.exe' : program
  const dirs = /[/\\]/.test(name) ? [cwd] : (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)
  for (const dir of dirs) {
    const file = resolve(dir, name)
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return [file, []] as const
    } catch {
      continue
    }
  }
  throw new Error('Executable unavailable. Check PATH or supply an absolute path.')
}

export async function run(
  program: string,
  args: string[],
  options: {
    cwd?: string
    signal?: AbortSignal
    timeoutMs?: number
    maxBytes?: number
    input?: string
    supervise?: boolean
    env?: NodeJS.ProcessEnv
  } = {},
) {
  const cwd = resolve(options.cwd ?? process.cwd())
  const [exe, prefix] = resolveProgram(program, cwd)
  const limit = options.maxBytes ?? 65536
  options.signal?.throwIfAborted()
  const child = spawn(exe, [...prefix, ...args], {
    cwd,
    shell: false,
    env: options.env,
    detached: options.supervise && process.platform !== 'win32',
    stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  })
  let inputFailed = false
  if (child.stdin) {
    child.stdin.on('error', () => {
      inputFailed = true
    })
    child.stdin.end(options.input)
  }
  function capture(stream: NodeJS.ReadableStream) {
    const chunks: Buffer[] = []
    let size = 0
    stream.on('data', (chunk: Buffer) => {
      if (size < limit) chunks.push(chunk.subarray(0, limit - size))
      size += chunk.length
    })
    return () => ({ text: Buffer.concat(chunks).toString(), truncated: size > limit })
  }
  const stdout = capture(child.stdout!)
  const stderr = capture(child.stderr!)
  let timedOut = false
  const kill = () => {
    if (options.supervise && child.pid) {
      if (process.platform === 'win32') {
        const result = spawnSync(
          resolve(process.env.SystemRoot!, 'System32', 'taskkill.exe'),
          ['/pid', String(child.pid), '/T', '/F'],
          { stdio: 'ignore' },
        )
        if (result.status === 0) return
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL')
          return
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') return
        }
      }
    }
    child.kill('SIGKILL')
  }
  const timer = setTimeout(() => {
    timedOut = true
    kill()
  }, options.timeoutMs ?? 30000)
  options.signal?.addEventListener('abort', kill)
  try {
    const code = await new Promise<number | null>((done, fail) => {
      child.once('error', fail)
      child.once('close', done)
    })
    options.signal?.throwIfAborted()
    return { code: inputFailed && code === 0 ? null : code, timedOut, stdout: stdout(), stderr: stderr() }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', kill)
  }
}
