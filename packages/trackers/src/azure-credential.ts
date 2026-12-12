import { run } from '@tickettest/platform'

// Only the credential child parses Azure CLI stdout. Never forward diagnostics or the full response.
async function acquire(tenant: string) {
  const result = await run('az', [
    'account',
    'get-access-token',
    '--tenant',
    tenant,
    '--resource',
    '499b84ac-1321-427f-aa17-267ca6975798',
    '--output',
    'json',
  ])
  if (result.code !== 0 || result.stdout.truncated || result.timedOut) return
  const token = JSON.parse(result.stdout.text)
  if (token.tenant === tenant && typeof token.accessToken === 'string') process.send?.(token.accessToken)
}

if (process.send && process.argv[2])
  await acquire(process.argv[2]).catch(() => {
    process.exitCode = 1
  })
