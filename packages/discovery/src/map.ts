import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { AppMapEntry, type DiscoveryScope } from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { atomicWrite, workspacePath } from '@tickettest/platform'

export const hash = (value: unknown) => digest(JSON.stringify(value))

function path(root: string, { build, ...key }: DiscoveryScope) {
  return workspacePath(root, '.tickettest/discovery/' + hash(key) + '.json')
}

export function lookup(root: string, scope: DiscoveryScope) {
  const file = path(root, scope)
  if (!scope.build || !existsSync(file)) return
  const raw = readFileSync(file, 'utf8')
  try {
    const result = AppMapEntry.safeParse(JSON.parse(raw))
    if (result.success && hash(result.data.scope) === hash(scope)) return result.data
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }
}

export function save(root: string, entry: AppMapEntry) {
  mkdirSync(workspacePath(root, '.tickettest/discovery'), { recursive: true, mode: 0o700 })
  atomicWrite(path(root, entry.scope), JSON.stringify(AppMapEntry.parse(entry)))
}
