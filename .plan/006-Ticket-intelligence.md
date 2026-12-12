# 006 · Ticket intelligence

Turn evidence into reviewable behavior claims before a browser or code generator can bias the expected result.

**Requires** [004 Ticket providers](004-Ticket-providers.md), [005 AI providers](005-AI-providers.md)

Read [the design](01-intake.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/behavior.ts` — Claim, BehaviorContract, Decision, Conflict and CoveragePlan.
- `packages/intelligence/src/analyst.ts` — Manual and AI claim extraction against a snapshot.
- `packages/intelligence/src/reconcile.ts` — Provenance checks, conflict handling and semantic diffs.
- `packages/intelligence/prompts/analyst.md` — Versioned role instructions and examples.
- `tests/engine/intelligence.test.ts` — Golden story and bug cases with conflicting evidence.

## Decisions and interface

A claim has stable ID, actor, preconditions, action, observable expectation, excluded side effects, project matrix, priority and source anchors. Keep observed bug behavior and intended behavior in distinct fields. Record approved decisions with source, owner and scope. Freeze the approved contract digest before authoring.

Resolve authority using the project's verified identity policy. A linked implementation is evidence about where to look. A screenshot of current behavior alone cannot define the expected result.

## Build in order

- [ ] Split compound criteria into atomic claims. Label proposed exploration separately from required coverage. Reject invented anchors or unsupported expectations.
- [ ] Classify conflicts and generate the smallest question that changes the assertion. Persist answers in testing/decisions/<ticket>.md. Continue unaffected claims.
- [ ] Write the sanitized contract to testing/contracts/<ticket>.json with a collision-safe ticket key. Map every required claim to proposed scenarios including relevant roles and negative cases.
- [ ] Match prior claim IDs across edits. Route changed semantics to review and preserve unchanged spec bytes on status-only refreshes.
- [ ] If no UI behavior exists, consider an agreed Playwright request assertion. Keep the obligation open when there is no meaningful observable.

## Automated acceptance checks

- [ ] A story with four criteria maps all four. A vague bug remains unresolved. A conflicting PR cannot supersede an approved criterion.
- [ ] Reorder comments and rename a ticket. Preserve claim IDs. Edit a required expectation and invalidate only dependent decisions.
- [ ] Generate the same validated contract shape with the manual inbox and a recorded analyst proposal. Reject citations from another ticket.

## Definition of done

Each required claim is either approved with evidence and a planned assertion or visibly blocked with a specific question. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Resolving product disputes by model confidence, selecting locators and changing application behavior.

Next in sequence · [007 Application discovery](007-Application-discovery.md)
