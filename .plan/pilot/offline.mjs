import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { run } from '@tickettest/platform'

// Only the coordinator selects the two reviewed runtime images and commands.
// Source and checks travel over stdin. Never mount a working tree or publish a port.
export async function offlinePair(targetImage, workerImage, work) {
  for (const image of [targetImage, workerImage])
    if (!/^sha256:[a-f0-9]{64}$/.test(image)) throw Error('Expected local image digest')
  const home = mkdtempSync(join(tmpdir(), 'offline-'))
  const socket = process.platform === 'darwin' ? join(homedir(), '.docker/run/docker.sock') : '/var/run/docker.sock'
  const env = { PATH: process.env.PATH, HOME: home, DOCKER_CONFIG: home, DOCKER_HOST: 'unix://' + socket }
  async function docker(args, input, timeoutMs = 30000) {
    const r = await run('docker', args, { env, input, timeoutMs, maxBytes: 2 ** 20 })
    if (r.timedOut) throw Error('Container timeout')
    if (r.stdout.truncated || r.stderr.truncated) throw Error('Container output limit')
    if (r.code !== 0) throw Error('Container ' + args[0] + ' failed: ' + r.stderr.text.slice(-1500))
    return r.stdout.text
  }
  async function use(image, network, action) {
    const name = 'pilot-' + randomUUID()
    try {
      await docker(['create', '--rm', '--pull=never', '--name', name, '--network', network,
        '--init', '--read-only', '--user', '1001:1001', '--cap-drop', 'ALL',
        '--security-opt', 'no-new-privileges', '--pids-limit', '192', '--memory', '1g',
        '--cpus', '2', '--shm-size', '256m', '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=128m',
        '--env', 'HOME=/tmp', '--log-driver', 'none', '--entrypoint', '/bin/sleep', image, '300'])
      const mounts = JSON.parse(await docker(['inspect', '--format', '{{json .Mounts}}', name]))
      if ((mounts ?? []).some(m => m.Type !== 'tmpfs')) throw Error('Unexpected mount')
      await docker(['start', name])
      const exec = (args, input, timeout) => docker(['exec', '-i', name, ...args], input, timeout)
      return await action(exec, name)
    } finally {
      await docker(['rm', '-fv', name])
    }
  }
  try {
    return await use(targetImage, 'none', (target, name) =>
      use(workerImage, 'container:' + name, worker => work(target, worker)))
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
