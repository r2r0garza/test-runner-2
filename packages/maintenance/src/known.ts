import { readFileSync } from 'node:fs'
import { isDeepStrictEqual as equal } from 'node:util'
import { KnownDefect, MaintenanceAttempt } from '@tickettest/contracts'
import { workspacePath } from '@tickettest/platform'

export function loadKnown(root: string) {
  const path = workspacePath(root, 'testing/known-defects.json')
  return KnownDefect.array().parse(JSON.parse(readFileSync(path, 'utf8')))
}

export function triage(input: MaintenanceAttempt, declarations: KnownDefect[], now = new Date()) {
  const { ticket, deployment, project, binding, failure } = MaintenanceAttempt.parse(input)
  const { app, environment, role } = deployment
  const matches = KnownDefect.array()
    .parse(declarations)
    .filter(
      (d) =>
        d.ticket === ticket &&
        equal(d.scope, { app, environment, role }) &&
        d.signature.claim === binding.claim &&
        d.signature.project === project,
    )
  if (!matches.length) return failure ? 'new-failure' : 'passed'
  if (!failure) return 'unexpected-pass'
  const exact = matches.filter((d) => equal(d.signature, { ...failure, claim: binding.claim, project }))
  if (!exact.length) return 'changed-signature'
  return exact.every((d) => d.reviewBy >= now.toISOString().slice(0, 10)) ? 'known-failure' : 'expired'
}
