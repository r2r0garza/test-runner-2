import type { Snapshot } from '@tickettest/contracts'

// A declaration can veto a route. It never selects a suite or grants access.
export function ownership(snapshot: Snapshot, destinations: string[]) {
  const sources = [
    { id: 'title', text: snapshot.title },
    { id: 'fields.description', text: snapshot.fields.description ?? '' },
    ...snapshot.evidence.filter((e) => e.kind === 'report'),
  ]
  const evidence = sources.flatMap(({ id, text }) =>
    text.split(/\r?\n/).flatMap((line, index) => {
      const match =
        /^(?:(?:application|app)\s*[:=]\s*([\w-]{1,64})|(?:(?:this (?:ticket|issue|story|bug) )?(?:belongs to|only affects|targets)|application|app)\s*[:=]?\s+(app-[\w-]+))(?=[\s.,;:!]|$)/i.exec(
          line.trim(),
        )
      return match ? [{ id, line: index + 1, app: (match[1] ?? match[2]!).toLowerCase() }] : []
    }),
  )
  const owners = [...new Set(evidence.map((e) => e.app))]
  if (!owners.length || (owners.length === 1 && destinations.every((id) => id.toLowerCase() === owners[0])))
    return
  const owner = owners.length === 1 ? owners[0] : undefined
  return {
    owner,
    evidence,
    reason: owner ? 'Ticket declares a different application' : 'Conflicting application declarations',
    recommendation: owner
      ? 'Review routing for ' + owner + ' before dispatch'
      : 'Resolve conflicting application declarations before dispatch',
  }
}
