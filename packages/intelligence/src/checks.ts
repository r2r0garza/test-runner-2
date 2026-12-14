import { paymentPath, viewerEditRule, type Excerpt } from './excerpts.js'
import type { Investigation } from '@tickettest/contracts'

export const pendingPayment =
  'Payment completion is unverified. Check the eventual result for an eligible order.'
export const missingExample =
  'No matching request example verified. The HTTP assertion can still be checked directly.'

// shortcut: recognize literal call patterns, leave dynamic dispatch and runtime effects unverified.
export function checks(
  fact: string,
  source: Excerpt[],
  prior: string,
  expected: string,
  result: Investigation,
) {
  const { conclusion, hints, gaps, blockers } = result
  const tests = source.filter((s) => s.test).map((s) => s.code)
  const parts = source.filter((s) => !s.test)
  const implementation = parts.map((s) => s.code).join('\n')
  const calls = (name: string) => parts.some((p) => p.calls.has(name))
  const has = (pattern: RegExp) => pattern.test(implementation)
  const conflict = (message: string, evidence = parts) => {
    conclusion.push('Possible defect: ' + message)
    for (const { anchor } of evidence) if (!result.conflicts.includes(anchor)) result.conflicts.push(anchor)
  }
  if (tests.length)
    hints.push('Compare existing test assertions, build, role, data and configuration before reuse.')
  const label = /^(.+) appears$/i.exec(fact)?.[1]
  if (label && (implementation.includes(JSON.stringify(label)) || implementation.includes("'" + label + "'")))
    hints.push('Check the visible label against the quoted criterion before adding permanent coverage.')
  const request = /^(GET|POST|PUT|DELETE|PATCH) (\/\S+)/.exec(fact)
  if (request) {
    const [, method, path] = request
    const found = tests.some((line) =>
      [...line.matchAll(/\brequest\.(get|post|put|delete|patch)\s*\(\s*(['"])([^'"]+)\2\s*[,)]/g)].some(
        (m) => m[1] === method!.toLowerCase() && m[3] === path,
      ),
    )
    if (found) hints.push('Compare the existing request example with ' + method + ' ' + path + '.')
    else gaps.push(missingExample)
  }
  if (/login screen/i.test(fact) && calls('loginScreen'))
    hints.push('Check that the login screen appears after sign-out.')
  if (/protected paths require a new login/i.test(expected))
    hints.push('After sign-out, open a previously authenticated path and verify it requires a new login.')
  if (/filter/i.test(fact) && calls('persistFilters'))
    hints.push('Reopen the view and compare the selected filters.')
  if (/confirmation/i.test(fact) && has(/confirmation\(/) && !has(/toast|showNotice|sendOrder/))
    gaps.push('The call alone does not establish visible delivery or count.')
  if (/refresh.*search/i.test(fact) && has(/throw Error/))
    conclusion.push('Source contains an error path. Preserve actual failure evidence for QA.')
  if (calls('checkAccess')) hints.push('Check the shared access guard on this path.')
  if (/confirmation|notice/i.test(fact)) {
    if (parts.some((p) => (p.calls.get('showNotice') ?? 0) >= 2)) {
      conclusion.push('Two notice calls.')
      if (calls('alreadyShown') || calls('toastOnce')) conclusion.push('Delivery has a duplicate guard.')
      else if (calls('toast')) conflict('Both calls reach toast. Count visible confirmations after one save.')
      else gaps.push('Notice delivery and duplicate suppression unverified.')
    }
    if (calls('toast') || calls('toastOnce')) hints.push('Count visible toasts after one action.')
    if (calls('sendOrder') && calls('sendPayment')) {
      conclusion.push('Separate order and payment sends.')
      if (/one confirmation email/i.test(expected))
        conflict('Compare delivered messages with the required count.')
    }
  }
  if (/duplicate/i.test(fact)) {
    if (calls('upsertByTitleId')) {
      conclusion.push('Save uses an upsert by title ID.')
      hints.push('Repeat with the same title ID and count stored results.')
    } else blockers.push('Duplicate identity and uniqueness enforcement unverified.')
  }
  if (/persist|survive.*refresh/i.test(fact)) {
    const names = parts.flatMap((p) => [...p.calls.keys()])
    if (
      names.some((n) => /^(?:upsert|insert|write|save)(?:[A-Z_]|$)/.test(n)) &&
      names.some((n) => /^(?:read|select)(?:[A-Z_]|$)/.test(n))
    ) {
      conclusion.push('The path contains a write and readback. Durability remains unverified.')
      hints.push('Check the same record after a fresh read with the same account.')
    } else if (!(/filter/i.test(fact) && calls('persistFilters')))
      blockers.push('Verify durable write and independent read.')
    if (has(/inMemory|memoryOnly/)) conflict('Storage appears memory-only.')
  }
  if (/viewer.*edit/i.test(fact)) {
    const guards = Object.groupBy(
      parts.filter((part) => part.name === 'edit'),
      (part) => viewerEditRule(part) ?? 'unknown',
    )
    if (guards.own) hints.push('Compare editing an owned record with another account’s record.')
    if (calls('requireEditor')) {
      conclusion.push('The save path calls the editor guard.')
      hints.push('Exercise the editor guard as a viewer.')
    } else if (guards.unknown || !Object.keys(guards).length)
      gaps.push('Viewer permission boundary unverified.')
    if (guards.none && /viewers can edit/i.test(expected))
      conflict('Unconditional viewer denial.', guards.none)
    if (guards.all && /viewers cannot edit\b/i.test(expected))
      conflict('Implementation permits viewer edits.', guards.all)
    if (guards.own) {
      if (/^viewers cannot edit(?: own records)?[.]?$/im.test(expected))
        conflict('Implementation permits viewer edits.', guards.own)
      if (/^viewers can edit(?: other records)?[.]?$/im.test(expected))
        conflict('Viewer edits restricted to own records.', guards.own)
    }
  }
  if (/payment|refund|cancel/i.test(fact)) {
    const assertions = [
      ...new Set(
        source.filter(
          (s) => s.test && /expect\(\s*payment\(\)\s*\)\.toBe\(\s*['"]refunded['"]\s*\)/.test(s.code),
        ),
      ),
    ]
    if (calls('automaticRefund')) {
      const path = paymentPath(parts, assertions, 'automaticRefund')
      if (path !== 'unconditional')
        gaps.push('Verify the automatic refund conditions before reporting a conflict.')
      else conclusion.push('Automatic refund attempted.')
      if (path === 'unconditional' && /no automatic refund|payment is retained/i.test(expected))
        conflict('Refund attempt contradicts payment policy.')
    }
    if (calls('retainPayment')) {
      const path = paymentPath(parts, assertions, 'retainPayment')
      const applicable = path === 'unconditional' || path === 'matches'
      if (applicable) conclusion.push('Payment retention path.')
      else
        gaps.push(
          path === 'mismatch'
            ? 'Historical test inputs do not satisfy the payment retention guard.'
            : 'Payment retention conditions are unverified.',
        )
      const refund = applicable && /^payment (?:is|should be|must be) refunded[.]?$/i.test(expected.trim())
      const retain = applicable && /^payment (?:is|should be|must be) retained[.]?$/i.test(expected.trim())
      if (refund) conflict('Retention contradicts refund intent.')
      if (assertions.length) {
        result.maintenance = {
          applicability: path,
          assessment: refund ? 'possible-regression' : retain ? 'stale-test-candidate' : 'unresolved',
          tests: assertions.map((s) => s.anchor),
          implementation: parts.filter((p) => p.calls.has('retainPayment')).map((s) => s.anchor),
        }
        if (retain) hints.push('Review the historical refund assertion against current retention intent.')
        if (applicable && !retain && !refund)
          gaps.push('Test expects a refund but current payment intent is unverified.')
        gaps.push(
          'Confirm the test and implementation use the same build, role, data and configuration before maintenance.',
        )
      }
    }
    if (has(/REFUND_REQUESTED/)) {
      conclusion.push('Refund requested. Completion unverified.')
      if (/payment|refund/i.test(expected)) blockers.push(pendingPayment)
      else gaps.push(pendingPayment)
    } else if (calls('settlePayment') && !calls('automaticRefund') && !calls('retainPayment')) {
      const missing = 'Payment handling after settlement is unverified.'
      if (/payment|refund/i.test(expected)) blockers.push(missing)
      else gaps.push(missing)
    }
    if (calls('automaticRefund') || calls('retainPayment') || has(/REFUND_REQUESTED/))
      hints.push(
        'Check eligibility, cancellation success and observable payment outcome separately before reporting a failure.',
      )
    if (/shipped.*cannot.*cancel/i.test(fact) && has(/=== ['"]shipped['"]\) return cancel/)) {
      conflict('Shipped orders enter cancellation.')
      if (calls('releaseStock')) hints.push('Check for unintended stock release.')
      if (calls('recordHistory')) hints.push('Check for unintended history entries.')
    }
  }
  if (/refresh.*search/i.test(fact) && calls('restoreFilter')) {
    if (tests.some((line) => /filter\(/i.test(line)))
      hints.push('Check the existing filter preservation test before proposing another regression.')
    if (calls('clearFilter')) gaps.push('Refresh behavior varies by screen. Identify the affected screen.')
    if (/clearFilter\(/.test(prior) && !calls('clearFilter'))
      hints.push(
        'Inferred regression only: compare active filters before and after refresh. Preserve failures for QA.',
      )
    else gaps.push('Filter restoration intent and applicable screens unconfirmed.')
  }
  if (calls('sharedLabel')) {
    const consumers = [...new Set(implementation.match(/screen\d+/gi))]
    if (consumers.length)
      hints.push('Shared label consumers: ' + consumers.join(', ') + '. Check each distinct rendering path.')
  }
  if (/permission|access/i.test(fact) && calls('authorizeUser'))
    hints.push('Exercise the shared authorization rule with the selected role.')
}
