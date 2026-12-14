# 006 · Ticket intelligence

Turn evidence into reviewable behavior claims before a browser or code generator can bias the expected result.

**Requires** [004 Ticket providers](004-Ticket-providers.md), [005 AI providers](005-AI-providers.md)

Read [the design](01-intake.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

**006C update** — [Resolution](006C-Autonomous-evidence-resolution.md#implementation-and-replay) retains the v1 contract and returns a separate interpretation. Its opt-in reconciliation policy admits quoted intent in a linked description or review with an applicable criterion. It binds relevant discussion changes to approval scopes and preserves independent decisions for [explicitly disjoint roles](006C-Autonomous-evidence-resolution.md#permission-corroboration). The original reconciliation mode remains available for the frozen comparison.

## Deliverables

- `packages/contracts/src/behavior.ts` — Claim, BehaviorContract, Decision, Conflict and CoveragePlan.
- `packages/intelligence/src/analyst.ts` — Manual and AI claim extraction against a snapshot.
- `packages/intelligence/src/reconcile.ts` — Provenance checks, conflict handling and semantic diffs.
- `packages/intelligence/prompts/analyst.md` — Versioned role instructions and examples.
- `tests/engine/intelligence.test.ts` — Golden story and bug cases with conflicting evidence.

## Decisions and interface

For the [unattended workflow](01-intake.md#resolve-questions-without-user-input), questions are internal evidence searches. The local decision API below documents explicit review capabilities. Analysis must finish without an operator submitting decisions. Preserve the approval boundary and distinguish completed analysis from approved coverage.

A claim has stable ID, actor, preconditions, action, observable expectation, excluded side effects, project matrix, priority and source anchors. Keep observed bug behavior and intended behavior in distinct fields. Record approved decisions with source, owner and scope. Freeze the approved contract digest before authoring.

Use the project's verified identity policy for formal approvals. [006C comment interpretation](006C-Autonomous-evidence-resolution.md#comment-interpretation-and-supersession) will resolve working requirements from tracker conversations without a roster. The current verbatim validator and owner-bound decision API remain the baseline. A linked implementation is evidence about where to look. A screenshot of current behavior alone cannot define the expected result.

## Build in order

- [x] Split compound criteria into atomic claims. Label proposed exploration separately from required coverage. Reject invented anchors or unsupported expectations.
- [x] Classify conflicts and generate the smallest question that changes the assertion. Persist answers in testing/decisions/<ticket>.md. Continue unaffected claims.
- [x] Write the sanitized contract to testing/contracts/<ticket>.json with a collision-safe ticket key. Map every required claim to proposed scenarios including relevant roles and negative cases.
- [x] Match prior claim IDs across edits. Route changed semantics to review and preserve unchanged spec bytes on status-only refreshes.
- [x] If no UI behavior exists, consider an agreed Playwright request assertion. Keep the obligation open when there is no meaningful observable.

## Automated acceptance checks

- [x] A story with four criteria maps all four. A vague bug remains unresolved. A conflicting PR cannot supersede an approved criterion.
- [x] Reorder comments and rename a ticket. Preserve claim IDs. Edit a required expectation and invalidate only dependent decisions.
- [x] Generate the same validated contract shape with the manual inbox and a recorded analyst proposal. Reject citations from another ticket.

## Definition of done

Each required claim is either approved with evidence and a planned assertion or visibly blocked with a specific question. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Resolving product disputes by model confidence, selecting locators and changing application behavior.

Next in sequence · [006A Repository intelligence](006A-Repository-intelligence.md)

## Local review

Use the [broker](005-AI-providers.md#local-use) with an analyst route and a sanitized snapshot approved for that route. The [role instructions](../packages/intelligence/prompts/analyst.md) describe the JSON in each finding. Cite the opaque input IDs in the job. The ticket header and instructions are context only. The same workflow accepts a manual inbox response or a provider proposal.

```ts
import { analyze, reconcile, saveContract } from '@tickettest/intelligence'

const analysis = await analyze(broker, snapshot)
const policy = { projects: ['chromium'], criteria: ['body'], verifiedOwners: ['42'] }
const draft = reconcile(snapshot, analysis, policy, previous)
const reviewed = reconcile(snapshot, analysis, policy, draft, answers)
const { file, notes } = saveContract(root, reviewed)
```

Supply policy and answers from a trusted project caller. Use stable owner IDs verified for this project. The library does not authenticate the person submitting local decisions. Pass undefined for the first review and use `verifyContract(JSON.parse(...))` to load the previous JSON on refresh. The Markdown file is a generated view. Earlier JSON versions remain under `testing/contracts/history`.

- List evidence IDs containing acceptance criteria in `criteria`. Use an empty list for a bug without explicit criteria. The omission check treats each nonempty line or semicolon clause as an obligation. Review free prose for additional outcomes, contextual qualifiers and unrelated headings. Keep outcome keys stable across edits.
- Review each claim and submit only explicit answers. For example, use `{ owner: '42', scope: claim.scope, source: 'body', answer: claim.expectation, observable: 'ui' }` for a reviewed, nonempty criterion. A cited owner comment can supersede it. A separately verified answer can use `source: 'local'` and plain text, including an agreed `observable: 'request'` result. Leave unresolved claims unanswered. Extract omitted criteria before approval.
- Use `semanticDiff(previous, reviewed)` to review additions, changes and removals. Supply `reviewed.digest` as the engine contract input and map claim IDs to their scopes for the claims input. Recheck the snapshot revision and use only approved coverage rows for discovery. The decision answer is the approved assertion. Keep blocked claims visible even if other scenarios pass.

Run `npm run build` then `node --test tests/dist/engine/intelligence.test.js` for the [offline examples](../tests/engine/intelligence.test.ts).
