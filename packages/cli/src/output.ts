import { IntakeError, ReadError } from '@tickettest/trackers'
import { Incomplete } from '@tickettest/core'

const codes = { success: 0, failed: 1, invalid_config: 2, blocked: 3, infrastructure: 4, unstable: 5 }
export type Status = keyof typeof codes
export type Result = { status: Status; [key: string]: unknown }
const priority: Status[] = ['invalid_config', 'infrastructure', 'blocked', 'failed', 'unstable', 'success']

export function batch(items: { status: Status }[]): Status {
  return priority.find((status) => items.some((item) => item.status === status)) ?? 'blocked'
}

export class Stop extends Error {
  constructor(
    readonly status: Status,
    message: string,
  ) {
    super(message)
  }
}

export function failure(error: unknown): Result {
  if (error instanceof Stop) return { status: error.status, retry: error.message }
  if (error instanceof Incomplete) return { status: 'blocked', retry: 'Restore missing or corrupt evidence' }
  if (error instanceof ReadError)
    return {
      status: ['throttled', 'unavailable'].includes(error.reason) ? 'infrastructure' : 'blocked',
      retry: error.reason,
    }
  if (error instanceof IntakeError) {
    const status = /Could not start|exceeded limit/.test(error.message)
      ? 'infrastructure'
      : /auth login|az login|credentials|denied|hidden/i.test(error.message)
        ? 'blocked'
        : 'invalid_config'
    return { status, retry: error.message }
  }
  if (
    ['EIO', 'ENOSPC', 'EACCES', 'EROFS', 'ERR_SQLITE_ERROR'].includes(
      (error as NodeJS.ErrnoException)?.code ?? '',
    )
  )
    return { status: 'infrastructure', retry: 'Check storage and workspace access' }
  return {
    status: 'invalid_config',
    retry: 'Check command options, source, project and --app selection. Run tickettest --help',
  }
}

export function output(command: string, app: string | null, result: Result, json: boolean) {
  const exitCode = codes[result.status]
  process.exitCode = exitCode
  if (result.retry) console.error(result.retry)
  const data = { app, ...result, version: 1, command, exitCode }
  if (!json && result.text) console.log(result.text)
  else if (!json && process.stdout.isTTY) {
    console.log(command, data.app ?? '', result.status)
    // Keep complete evidence in the local report and JSON contract.
    const summary = JSON.stringify(result, (key, value) => {
      if (key === 'resolution') return {
        reason: value.reason, incomplete: value.incomplete,
        behaviors: value.investigations?.map(({ fact, checked, gaps, blockers }: Record<string, unknown>) =>
          ({ fact, checked, gaps, blockers })) ?? value.summary,
      }
      if (key === 'files' && result.report) return value?.map(({path}: {path:string}) => path)
      return value
    }, 2)
    console.log(summary)
  } else console.log(JSON.stringify(data))
}
