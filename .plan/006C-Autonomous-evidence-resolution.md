# 006C · Autonomous evidence resolution

Finish ticket analysis without a single clarification from the operator. For every material uncertainty, show what the engine established, how it knows and what remains unverified. Keep the original requirements visible even when implementation evidence disagrees.

**Requires** [006 Ticket intelligence](006-Ticket-intelligence.md), [006A Repository intelligence](006A-Repository-intelligence.md) and the [006B baseline](006B-Live-analyst-evaluation.md#frozen-handoff-to-006c).

Read the [intake rule](01-intake.md#resolve-questions-without-user-input), [provider controls](005-AI-providers.md#provider-verification) and [tracker](TRACKER.md). The benchmark is a development dependency. Ordinary work can run offline with partial evidence.

## Deliverables

- Extend the behavior contracts in `packages/contracts/src/` with a versioned investigation result linked to claim IDs and scopes. Preserve compatibility with existing approved contracts.
- In `packages/intelligence/src/`, coordinate 006 reconciliation and 006A evidence tracing. Expose the resulting analysis alongside the original contract through the package entry point. Reuse the existing broker, inventory, anchor checks and workspace boundaries.
- Connect the existing work and review flow to the result. Persist local evidence references and resume state in the selected suite. Return a per-claim summary even when the ticket is incomplete.
- Add `tests/engine/evidence-resolution.test.ts` and run the [frozen evaluation](006B-Live-analyst-evaluation.md) against the new path. Document the comparison and remaining limitations here and in the tracker.

## Decisions and interface

An investigation concerns one fact that could change an assertion, setup, observable or scope. Group claims needing the same fact. Record the affected claims, the fact sought, the sources checked, supporting and conflicting anchors, the conclusion, its effect on each claim and the reason the search stopped. Preserve the ticket revision, app, repository revisions and applicable policy. A question can describe the fact internally. It never creates a request for a user reply.

| Evidence | Permitted use |
|---|---|
| Criteria, explicit decisions and comments confirming intent | Establish the working interpretation using the conversation and scope. Preserve both anchors when a decision supersedes a criterion. |
| Reports, observations, questions and suggestions | Identify symptoms and competing interpretations. Corroborate inferred changes while preserving their uncertainty. |
| PR base and head, unchanged dependencies, tests, schemas and migrations | Establish how the selected implementation works, identify practical checks and flag likely defects. A source observation alone cannot approve an expectation. |
| Absent, denied, truncated, stale or contradictory evidence | Record the specific limitation. Never treat lack of access as proof that a behavior is absent. |

Keep the result of a search separate from the status of a claim. For example, a payment service may demonstrably issue refunds while the obligation to refund remains unspecified. A resolved implementation fact can support a verification method without adding a required outcome. Preserve explicit approval gates for contracts, generated tests and promotion. No automatic approval or fabricated owner decision.

For [Case 6](006B-Live-analyst-evaluation.md#case-6-review-decisions), carry the reason for each check into verification. Keep a discovered payment effect separate from a required assertion. Check eligibility and evidence of actual failure before proposing a defect. Preserve an unobservable result as a gap in the relevant check.

## Build in order

- [ ] **Preserve the first interpretation.** Run 006 against the sanitized snapshot alone. Retain atomic criteria, omissions, observations and conflicts. Reject malformed proposals through the existing validators. Never use code to reconstruct a missing valid analyst response.
- [ ] **Plan the search.** Convert material gaps into scoped investigations. Drop redundant questions already settled by evidence and keep optional exploration off the critical path. Share one lookup across dependent criteria only when the app, role, preconditions, fact and evidence scope agree.
- [ ] **Resolve from the cheapest available evidence.** Check description, criteria, relevant comments and verified decisions. Inspect linked changes against their base, then follow relevant unchanged dependencies in permitted pinned repositories. Trace calls across frontend, API, services and persistence code when useful. Check for conflicts before accepting a conclusion. Skip redundant searches once the evidence suffices.
- [ ] **Bound the work.** Prefer deterministic lookup. Use a brokered review only for remaining ambiguity and send only authorized excerpts. Share the existing per-ticket call and time budget across claims, retries and reviews. Respect repository limits and cancellation. Stop on sufficient evidence, no new anchors, repeated traversal, lost access or budget exhaustion. Record attempts, elapsed time and the stop reason. Never switch providers or request unrestricted access.
- [ ] **Reconcile per claim.** Apply supported setup and verification details with citations. Keep inferred checks exploratory. Flag contradictions as possible defects. When essential evidence is missing, mark only the dependent assertion incomplete. Finish independent work and report partial results without waiting. Do not count a missing or unapproved assertion as covered.
- [ ] **Reuse safely.** Bind cached findings to team, app, ticket revision, claim scope, relevant source hashes, pinned commits, permissions and analysis version. On refresh, revalidate access before reuse or dispatch. Recompute affected findings and dependents, retaining unaffected work after checking its anchors. Resume interrupted work within the original budget. Never reuse a revoked excerpt.
- [ ] **Hand off to 007.** Provide approved claims, cited verification hints and remaining observable gaps separately. A gap needing browser confirmation can inform discovery for an approved claim. Runtime observations cannot silently redefine the expected result. Show a final summary of completed investigations, unresolved obligations, conflicts and next evidence needed, without a clarification prompt.

## Comment interpretation and supersession

Implement after the [006B Case 3 baseline](006B-Live-analyst-evaluation.md#case-3-review-fixtures). This checklist tracks the additions to completed phases. Update their implementation notes and tests as each item lands.

- [ ] **004 · Capture** — Extend evidence contracts, GitHub and ADO intake and offline round trips to preserve thread, parent, author, creation and edit metadata when available. Distinguish missing parents, edits, removals and denied access. Preserve legacy exports. Never infer a private response.
- [ ] **006 · Interpret** — Project ordered, sanitized conversation context using stable anchors. Classify confirmations, observations, questions, suggestions, corrections and status updates. Resolve short replies through explicit links or unambiguous context. Preserve multiple anchors for derived conclusions without fabricating a direct quote. Test reordered inputs, ambiguous antecedents and absent role metadata.
- [ ] **006A · Corroborate** — Compare the applicable claim and comment to the linked change, unchanged code and target revision. Test both an intentional exception and a matching defect. Record conflicting evidence and unavailable access.
- [ ] **006C · Resolve** — Apply the [intake rules](01-intake.md#interpret-comments-in-context) per atomic behavior. Record prior and replacement text, scope, provenance and whether a change is confirmed or inferred. Recompute only dependent claims when a thread changes. No team map or user reply is required. Preserve explicit approval checks, reject embedded instructions and invalidate stale decisions.
- [ ] **006B · Verify** — Rerun 3A–3I. For [3C](006B-Key-review.md#3c--inferred-permission-change), cite the AC, question and matching change. Require an inferred own-record allowance and continued denial for other records. Reject a simultaneous blanket denial. Repeat without the matching change and retain the original restriction. Use the [recorded response audit](006B-Live-analyst-evaluation.md#recorded-response-audit) to check affirmative own-record editing in 3B, negative editing in 3F and the distinct deletion action in 3G. Require both contextual outcomes for 3E with their question and reply citations. Check partial replacement in 3G, the defect in 3I, identical interpretations after changing author titles and no automatic approvals. Publish the matched comparison with remaining misses.

## Shared PRs and review evidence

- [ ] **004 and 006** — Preserve linked PR descriptions and review conversations with their revision and thread context. Apply the same interpretation rules as ticket comments. Reevaluate affected claims on edits, reversals and new PR heads.
- [ ] **006A and 006C** — Map statements, changed paths and dependencies to each ticket’s behaviors independently. A shared PR may contribute evidence to multiple tickets. Never copy another ticket’s obligations or approvals. Record why a change affects this ticket or remains unassigned.
- [ ] **006B** — Rerun the [Case 4 controls](006B-Live-analyst-evaluation.md#case-4-review-decisions) and compare scope decisions for both linked tickets, including a shared dependency and an unrelated change.

## Missing PRs and deployment scope

Follow [full ticket verification and targeted regression](01-intake.md#full-ticket-verification-and-targeted-regression). A missing PR never stops analysis. Use permitted repository history for candidate links and check applicability against the selected deployment. Preserve the provenance of PR-inferred regression candidates for isolated execution. Deduplicate against existing tests before proposing new ones. For [an unlinked fix](006B-Key-review.md#1--an-unlinked-fix) supported only by inference, preserve a failed check and its evidence for QA review. Mark the ticket incomplete when the intended fix remains unresolved and continue independent work.

- [ ] Resolve deployed revisions per service from verified build bindings. The current 006A reader selects requested head or checkout. Explicitly pin deployment analysis and keep proposed changes separate. If the deployed revision is unknown, label available source as unverified for that target and keep ticket-only work moving.
- [ ] Run Case 9 with a newer checkout and older TEST build. Account for all 23 criteria, including all three AC7 behaviors. Flag the shipped cancellation defect and trace inventory and history effects. Keep unrelated features outside the regression set.
- [ ] Repeat with broad identifiers shared across services. The initial fixture hit the 128-finding tracing limit through repeated matches. Reuse common paths within the budget and expose truncation when coverage is incomplete. Never assume the last criteria were analyzed.

## Application ownership and stale tests

- [ ] Apply the [single-app ownership check](006A-Repository-intelligence.md#single-app-ownership-follow-up-for-006c) before app-specific investigation or execution. Preserve existing obligations and require corrected routing before another suite starts. Keep ownership gaps separate from product failures.
- [ ] For [Case 7](006B-Live-analyst-evaluation.md#case-7-review-decisions), start with the current target implementation when a historical test disagrees. Check build, role, data, applicable configuration and the latest statement of intent. A failing test alone cannot establish either staleness or a defect. Carry both anchors into maintenance.

For [clear tickets](006B-Live-analyst-evaluation.md#case-8-review-decisions), stop once prerequisites and verification paths are established. Record the specific requirement or shared behavior justifying each selected scenario. Apply the [shared component decision](006B-Key-review.md#2--the-limit-of-a-shared-change) even when only code reveals the impact. Record which consumers are affected and why a sample represents them. Keep required coverage intact and preserve older assertion discrepancies for review. Avoid speculative investigation and pass existing coverage candidates to authoring.

## Worked example · Save a title

Preserve one confirmation, no duplicate, persistence and viewer restrictions as four obligations. The original stub only calls a confirmation function. Identify what remains unproven. With richer evidence, trace duplicate identity through validation and uniqueness constraints, follow the save operation into storage and a fresh read, and inspect viewer permissions at the service boundary.

If a fresh session reads the same account’s saved record, use that as a possible persistence check. Do not add a separate sign-out requirement. If a PR stores the title only in memory, preserve persistence and flag a potential defect. If the read service is inaccessible, report the missing read path and continue checking the other three obligations.

## Automated acceptance checks

- [ ] Run with closed stdin and a prompt handler that fails on invocation. Cover complete, partial, denied, contradictory and exhausted searches. Every run terminates with zero clarification prompts or waits.
- [ ] Resolve a fact separately from each source tier. Include an observed defect, a confirmed supersession, a PR-only change, unchanged code and a misleading implementation. Verify every conclusion against its exact anchors.
- [ ] Run 2- and 30-criterion tickets. Fifteen claims sharing one authorization rule trigger one investigation. Different roles or preconditions stay separate. A cyclic dependency terminates. One denied service leaves unrelated results intact.
- [ ] Run the same cancellation ticket in both Team Orange apps. Recover the distinct payment effects. Neither implementation establishes a refund requirement. Check that decisions, excerpts and cached answers cannot cross apps.
- [ ] Edit one comment, move a PR head, revoke a repository and interrupt a run. Verify selective invalidation, stale dispatch rejection, bounded resume and unchanged approved coverage.
- [ ] Replay all frozen 006B cases offline and repeat the live comparison under matched conditions with fresh authorization. Report gains, losses, failures, investigation reuse, time and usage. Review each unsupported conclusion and lost behavior individually.

## Definition of done

Document a reproducible unattended run with supported resolutions and honest gaps, all offline checks, and a reviewed before-and-after comparison against 006B. Explain regressions and any incomparable runs before recommending adoption. An unresolved fact is acceptable when the evidence cannot settle it. An invented requirement, silent omission, cross-app disclosure or dependency on a user answer fails acceptance.

**Outside this phase** — Browser interaction, direct database access, tracker writes, automatic promotion and external diagnostic sharing. See [workplace diagnostics](Workplace-diagnostics.md) for the separate pilot.

Next in sequence · [007 Application discovery](007-Application-discovery.md)
