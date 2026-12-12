import { lstatSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

export function workspacePath(root: string, relative: string) {
  let current = realpathSync(root)
  for (const part of relative.split('/')) {
    if (!part || /[. ]$|[<>:"\\|?*\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))
      throw new Error('Unsafe path')
    const key = part.normalize().toLowerCase()
    try {
      const entries = readdirSync(current)
      if (
        entries.some(
          (entry) => entry.normalize().toLowerCase() === key && entry.normalize() !== part.normalize(),
        )
      )
        throw new Error('Path case collision')
      if (lstatSync(join(current, part), { throwIfNoEntry: false })?.isSymbolicLink())
        throw new Error('Unsafe symlink')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    current = join(current, part)
  }
  return current
}

export function atomicWrite(path: string, data: string | Uint8Array) {
  const temp = join(dirname(path), randomUUID() + '.tmp')
  try {
    writeFileSync(temp, data, { mode: 0o600, flag: 'wx', flush: true })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}
