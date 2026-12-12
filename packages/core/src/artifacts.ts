import { createHash, randomUUID } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  lstatSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ArtifactRef } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'

export function digest(data: string | Uint8Array) {
  return createHash('sha256').update(data).digest('hex')
}

export class Incomplete extends Error {}

export class Artifacts {
  private readonly dir: string
  constructor(root: string) {
    this.dir = workspacePath(root, 'blobs')
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
  }

  private verify(path: string, ref: ArtifactRef) {
    if (!lstatSync(path).isFile()) throw new Incomplete()
    const data = readFileSync(path)
    if (data.length !== ref.bytes || digest(data) !== ref.digest) throw new Incomplete()
    return data
  }

  read(ref: ArtifactRef) {
    ArtifactRef.parse(ref)
    try {
      return this.verify(join(this.dir, ref.digest), ref)
    } catch (cause) {
      throw new Incomplete('Missing or corrupt evidence', { cause })
    }
  }

  put(data: Uint8Array): ArtifactRef {
    const ref = ArtifactRef.parse({ version: 1, digest: digest(data), bytes: data.length })
    const path = join(this.dir, ref.digest)
    if (lstatSync(path, { throwIfNoEntry: false })) {
      this.read(ref)
      return ref
    }
    const temp = join(this.dir, randomUUID() + '.tmp')
    try {
      writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true })
      this.verify(temp, ref)
      renameSync(temp, path)
      return ref
    } finally {
      rmSync(temp, { force: true })
    }
  }

  // Caller holds the database write lock for the entire sweep.
  collect(referenced: Set<string>, cutoff: number) {
    let count = 0
    for (const name of readdirSync(this.dir)) {
      if (!/^([a-f0-9]{64}|[a-f0-9-]{36}\.tmp)$/.test(name) || referenced.has(name)) continue
      const path = join(this.dir, name)
      const stat = lstatSync(path)
      if (stat.isFile() && stat.mtimeMs < cutoff) {
        rmSync(path)
        count++
      }
    }
    return count
  }
}
