import { lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import type { RedactedJob, Session } from '@tickettest/contracts'
import { capabilities, check, decode, prompt, SessionError, validate } from '../protocol.js'

export class ManualSession implements Session {
  constructor(private root: string) {}
  async probe() {
    return capabilities('manual')
  }
  async propose(job: RedactedJob, signal: AbortSignal) {
    check(signal, job.deadline)
    const dir = '.tickettest/inbox/' + job.inputDigest
    mkdirSync(workspacePath(this.root, dir), { recursive: true, mode: 0o700 })
    atomicWrite(workspacePath(this.root, dir + '/job.json'), prompt(job))
    const file = workspacePath(this.root, dir + '/proposal.json')
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) throw new SessionError('awaiting_manual')
    if (!stat.isFile() || stat.nlink !== 1) throw new SessionError('invalid_proposal')
    if (stat.size > job.bytesOut) throw new SessionError('output_limit')
    return decode(job, readFileSync(file, 'utf8'))
  }
}

export class FakeSession implements Session {
  async probe() {
    return capabilities('fake')
  }
  async propose(job: RedactedJob, signal: AbortSignal) {
    check(signal, job.deadline)
    return validate(job, {
      protocol: 1,
      schema: job.schema,
      role: job.role,
      inputDigest: job.inputDigest,
      findings: [{ text: 'Recorded input', citations: [job.inputs[0]!.id] }],
      changes: [],
      questions: [],
    })
  }
}
