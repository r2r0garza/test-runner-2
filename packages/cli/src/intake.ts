import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { Journal, digest } from '@tickettest/core'
import { connection, type AppContext } from './workspace.js'
import { Profile } from '@tickettest/contracts'
import { exportFile, fileTracker, intake, tracker, IntakeError } from '@tickettest/trackers'
import { workspacePath } from '@tickettest/platform'
import { save } from './checkpoint.js'
import { batch, type Result, type Status } from './output.js'

export async function tickets(
  command: string,
  root: string,
  args: string[],
  dry: boolean,
  context?: AppContext,
): Promise<Result> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      tracker: { type: 'string' },
      file: { type: 'string' },
      export: { type: 'string' },
    },
  })
  if (Boolean(values.file) === Boolean(values.tracker) || positionals.length !== (values.file ? 0 : 1))
    throw new IntakeError('Use --file export.json or --tracker profile.json <ticket>')
  const input = positionals[0] ?? ''
  const profile = !values.tracker
    ? undefined
    : context
      ? connection(context, values.tracker, input)
      : Profile.parse(JSON.parse(readFileSync(values.tracker, 'utf8')))
  const provider = profile ? tracker(profile) : fileTracker(readFileSync(values.file!, 'utf8'))
  if (command === 'doctor' || dry) {
    await provider.probe()
    const refs = await provider.resolve(input)
    if (!refs.length) throw new IntakeError('No tickets resolved')
    const results = []
    for (const ref of refs) {
      const { gaps } = await provider.capture(ref)
      results.push({
        host: ref.host,
        scope: ref.scope,
        principal: profile?.principal,
        tenant: profile?.provider === 'ado' ? profile.tenant : undefined,
        resource: ref.url,
        gaps,
      })
    }
    return {
      status: 'success',
      results,
      changes:
        command === 'doctor' ? [] : ['.tickettest/journal.sqlite', ...(context ? ['.tickettest/sources'] : []), ...(values.export ? [values.export] : [])],
    }
  }
  const j = new Journal(root)
  try {
    const captured = await intake(j, provider, input, command === 'refresh')
    const results = captured.results.map((item) => {
      const status: Status = !item.failure
        ? 'success'
        : /unavailable|throttled/.test(item.failure)
          ? 'infrastructure'
          : 'blocked'
      if (context && !item.failure) {
        const refresh = ['tickettest', 'refresh', '--app', context.profile.app,
          ...(values.file ? ['--file', values.file] : ['--tracker', values.tracker!, input])]
        save(workspacePath(root, '.tickettest/sources/' + digest(item.key) + '.json'), JSON.stringify(refresh))
      }
      return { ...item, app: context?.profile.app, status }
    })
    const status = batch(results)
    if (status === 'success' && values.export)
      writeFileSync(values.export, exportFile(captured.snapshots), { flag: 'wx', mode: 0o600 })
    return { status, batch: captured.batch, results }
  } finally {
    j.close()
  }
}
