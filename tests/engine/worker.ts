import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { Coordinator, Journal } from '@tickettest/core'

const [root, id, when] = process.argv.slice(2) as [string, string, string]
const journal = new Journal(root, () => 100)
const stage = journal.job(id).stage
const engine = new Coordinator(
  journal,
  {
    [stage]: async ({ once }: Parameters<import('@tickettest/core').Handler>[0]) => {
      const receipt = await once('fixture', async (op) => {
        appendFileSync(join(root, 'writes'), op + '\n')
        if (when === 'uncertain') process.kill(process.pid, 'SIGKILL')
        return op
      })
      return { version: 1, kind: 'checkpoint', data: receipt }
    },
  },
  { ttl: 10 },
)
// Interrupt the actual SQLite transaction on either side of COMMIT.
const exec = journal.db.exec.bind(journal.db)
journal.db.exec = (sql) => {
  const boundary = sql === 'COMMIT' && journal.history(id).at(-1)?.kind === 'committed'
  if (boundary && when === 'before') process.kill(process.pid, 'SIGKILL')
  exec(sql)
  if (boundary && when === 'after') process.kill(process.pid, 'SIGKILL')
}
await engine.step(id, 'doomed')
throw new Error('Worker missed crash boundary')
