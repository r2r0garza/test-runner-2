import type { ClaimBinding } from '@tickettest/contracts'
import { dependencies, type Suite } from '@tickettest/helpers'

export function impact(
  suite: Suite,
  bindings: ClaimBinding[],
  changes: { files: string[]; claims: string[] },
  // Omit obligations only for a project-wide maintenance sweep.
  obligations?: string[],
) {
  const graph = dependencies(suite)
  const selected = new Map<string, Set<string>>()
  const gaps = new Set<string>()
  function select(path: string, reason: string) {
    if (!suite.specs.includes(path) || !suite.files.has(path)) {
      gaps.add('Missing spec ' + path)
      return
    }
    if (!selected.has(path)) selected.set(path, new Set())
    selected.get(path)!.add(reason)
  }
  function uncertain(reason: string) {
    gaps.add(reason)
    if (!obligations) for (const path of suite.specs) select(path, reason)
  }
  if (graph.all) uncertain('Unresolved dependency')
  for (const claim of new Set([...(obligations ?? []), ...changes.claims])) {
    const matches = bindings.filter((b) => b.claim === claim)
    if (!matches.some((b) => !b.impact)) gaps.add('Missing obligation ' + claim)
    for (const b of matches) select(b.path, b.impact ? [claim, ...b.impact].join(' → ') : 'Claim ' + claim)
  }
  for (const file of changes.files) {
    const callers = graph.callers(file)
    for (const path of callers) select(path, 'Depends on ' + file)
    const linked = bindings.filter((b) => b.impact?.includes(file))
    for (const b of linked) select(b.path, b.impact!.join(' → '))
    if (!callers.length && !linked.length) uncertain('Unmapped change ' + file)
  }
  return {
    tests: Array.from(selected, ([path, reasons]) => ({ path, reasons: [...reasons] })),
    gaps: [...gaps],
  }
}
