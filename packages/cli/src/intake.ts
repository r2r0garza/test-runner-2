import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { Journal } from '@tickettest/core'
import { connection, type AppContext } from './workspace.js'
import { Profile } from '@tickettest/contracts'
import { exportFile, fileTracker, intake, tracker, IntakeError } from '@tickettest/trackers'

export async function tickets(command: string, root: string, args: string[], context?: AppContext) {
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
  const profile = !values.tracker ? undefined : context
    ? connection(context, values.tracker, positionals[0]!)
    : Profile.parse(JSON.parse(readFileSync(values.tracker, 'utf8')))
  const provider = profile ? tracker(profile) : fileTracker(readFileSync(values.file!, 'utf8'))
  const input = positionals[0] ?? ''
  if (command === 'doctor') {
    await provider.probe()
    const refs = await provider.resolve(input)
    if (!refs.length) throw new IntakeError('No tickets resolved')
    for (const ref of refs) {
      const { gaps } = await provider.capture(ref)
      console.log(
        JSON.stringify({
          host: ref.host,
          scope: ref.scope,
          principal: profile?.principal,
          tenant: profile?.provider === 'ado' ? profile.tenant : undefined,
          resource: ref.url,
          gaps,
        }),
      )
    }
    return
  }
  const j = new Journal(root)
  try {
    const { batch, results, snapshots } = await intake(j, provider, input, command === 'refresh')
    console.log(JSON.stringify({ batch, results }))
    if (results.some((r) => r.failure)) process.exitCode = 2
    else if (values.export) writeFileSync(values.export, exportFile(snapshots), { flag: 'wx', mode: 0o600 })
  } finally {
    j.close()
  }
}
