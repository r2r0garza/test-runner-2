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

- [x] **Preserve the first interpretation.** Run 006 against the sanitized snapshot alone. Retain atomic criteria, omissions, observations and conflicts. Reject malformed proposals through the existing validators. Never use code to reconstruct a missing valid analyst response.
- [x] **Plan the search.** Convert material gaps into scoped investigations. Drop redundant questions already settled by evidence and keep optional exploration off the critical path. Share one lookup across dependent criteria only when the app, role, preconditions, fact and evidence scope agree.
- [x] **Resolve from the cheapest available evidence.** Check description, criteria, relevant comments and verified decisions. Inspect linked changes against their base, then follow relevant unchanged dependencies in permitted pinned repositories. Trace calls across frontend, API, services and persistence code when useful. Check for conflicts before accepting a conclusion. Skip redundant searches once the evidence suffices.
- [x] **Bound the work.** Prefer deterministic lookup. Use a brokered review only for remaining ambiguity and send only authorized excerpts. Share the existing per-ticket call and time budget across claims, retries and reviews. Respect repository limits and cancellation. Stop on sufficient evidence, no new anchors, repeated traversal, lost access or budget exhaustion. Record attempts, elapsed time and the stop reason. Never switch providers or request unrestricted access.
- [x] **Reconcile per claim.** Apply supported setup and verification details with citations. Keep inferred checks exploratory. Flag contradictions as possible defects. When essential evidence is missing, mark only the dependent assertion incomplete. Finish independent work and report partial results without waiting. Do not count a missing or unapproved assertion as covered.
- [x] **Reuse safely.** Bind cached findings to team, app, ticket revision, claim scope, relevant source hashes, pinned commits, permissions and analysis version. On refresh, revalidate access before reuse or dispatch. Recompute affected findings and dependents, retaining unaffected work after checking its anchors. Resume interrupted work within the original budget. Never reuse a revoked excerpt.
- [x] **Hand off to 007.** Provide approved claims, cited verification hints and remaining observable gaps separately. A gap needing browser confirmation can inform discovery for an approved claim. Runtime observations cannot silently redefine the expected result. Show a final summary of completed investigations, unresolved obligations, conflicts and next evidence needed, without a clarification prompt.

## Comment interpretation and supersession

Implement after the [006B Case 3 baseline](006B-Live-analyst-evaluation.md#case-3-review-fixtures). This checklist tracks the additions to completed phases. Update their implementation notes and tests as each item lands.

- [x] **004 · Capture** — Extend evidence contracts, GitHub and ADO intake and offline round trips to preserve thread, parent, author, creation and edit metadata when available. Distinguish missing parents, edits, removals and denied access. Preserve legacy exports. Never infer a private response.
- [x] **006 · Interpret** — Project ordered, sanitized conversation context using stable anchors. Classify confirmations, observations, questions, suggestions, corrections and status updates. Resolve short replies through explicit links or unambiguous context. Preserve multiple anchors for derived conclusions without fabricating a direct quote. Test reordered inputs, ambiguous antecedents and absent role metadata.
- [x] **006A · Corroborate** — Compare the applicable claim and comment to the linked change, unchanged code and target revision. Test both an intentional exception and a matching defect. Record conflicting evidence and unavailable access.
- [x] **006C · Resolve** — Apply the [intake rules](01-intake.md#interpret-comments-in-context) per atomic behavior. Record prior and replacement text, scope, provenance and whether a change is confirmed or inferred. Recompute only dependent claims when a thread changes. No team map or user reply is required. Preserve explicit approval checks, reject embedded instructions and invalidate stale decisions.
- [x] **006B · Verify** — Rerun 3A–3I. For [3C](006B-Key-review.md#3c--inferred-permission-change), cite the AC, question and matching change. Require an inferred own-record allowance and continued denial for other records. Reject a simultaneous blanket denial. Repeat without the matching change and retain the original restriction. Use the [recorded response audit](006B-Live-analyst-evaluation.md#recorded-response-audit) to check affirmative own-record editing in 3B, negative editing in 3F and the distinct deletion action in 3G. Require both contextual outcomes for 3E with their question and reply citations. Check partial replacement in 3G, the defect in 3I, identical interpretations after changing author titles and no automatic approvals. Publish the matched comparison with remaining misses.

## Shared PRs and review evidence

- [x] **004 and 006** — Preserve linked PR descriptions and review conversations with their revision and thread context. Apply the same interpretation rules as ticket comments. Reevaluate affected claims on edits, reversals and new PR heads.
- [x] **006A and 006C** — Map statements, changed paths and dependencies to each ticket’s behaviors independently. A shared PR may contribute evidence to multiple tickets. Never copy another ticket’s obligations or approvals. Record why a change affects this ticket or remains unassigned.
- [x] **006B** — Rerun the [Case 4 controls](006B-Live-analyst-evaluation.md#case-4-review-decisions) and compare scope decisions for both linked tickets, including a shared dependency and an unrelated change.

## Missing PRs and deployment scope

Follow [full ticket verification and targeted regression](01-intake.md#full-ticket-verification-and-targeted-regression). A missing PR never stops analysis. Use permitted repository history for candidate links and check applicability against the selected deployment. Preserve the provenance of PR-inferred regression candidates for isolated execution. Deduplicate against existing tests before proposing new ones. For [an unlinked fix](006B-Key-review.md#1--an-unlinked-fix) supported only by inference, preserve a failed check and its evidence for QA review. Mark the ticket incomplete when the intended fix remains unresolved and continue independent work.

- [x] Resolve deployed revisions per service from verified build bindings. The current 006A reader selects requested head or checkout. Explicitly pin deployment analysis and keep proposed changes separate. If the deployed revision is unknown, label available source as unverified for that target and keep ticket-only work moving.
- [x] Run Case 9 with a newer checkout and older TEST build. Account for all 23 criteria, including all three AC7 behaviors. Flag the shipped cancellation defect and trace inventory and history effects. Keep unrelated features outside the regression set.
- [x] Repeat with broad identifiers shared across services. The initial fixture hit the 128-finding tracing limit through repeated matches. Reuse common paths within the budget and expose truncation when coverage is incomplete. Never assume the last criteria were analyzed.

## Application ownership and stale tests

- [x] Apply the [single-app ownership check](006A-Repository-intelligence.md#single-app-ownership-follow-up-for-006c) before app-specific investigation or execution. Preserve existing obligations and require corrected routing before another suite starts. Keep ownership gaps separate from product failures.
- [x] For [Case 7](006B-Live-analyst-evaluation.md#case-7-review-decisions), start with the current target implementation when a historical test disagrees. Check build, role, data, applicable configuration and the latest statement of intent. A failing test alone cannot establish either staleness or a defect. Carry both anchors into maintenance.

For [clear tickets](006B-Live-analyst-evaluation.md#case-8-review-decisions), stop once prerequisites and verification paths are established. Record the specific requirement or shared behavior justifying each selected scenario. Apply the [shared component decision](006B-Key-review.md#2--the-limit-of-a-shared-change) even when only code reveals the impact. Record which consumers are affected and why a sample represents them. Keep required coverage intact and preserve older assertion discrepancies for review. Avoid speculative investigation and pass existing coverage candidates to authoring.

## Worked example · Save a title

Preserve one confirmation, no duplicate, persistence and viewer restrictions as four obligations. The original stub only calls a confirmation function. Identify what remains unproven. With richer evidence, trace duplicate identity through validation and uniqueness constraints, follow the save operation into storage and a fresh read, and inspect viewer permissions at the service boundary.

If a fresh session reads the same account’s saved record, use that as a possible persistence check. Do not add a separate sign-out requirement. If a PR stores the title only in memory, preserve persistence and flag a potential defect. If the read service is inaccessible, report the missing read path and continue checking the other three obligations.

## Automated acceptance checks

- [x] Run with closed stdin and a prompt handler that fails on invocation. Cover complete, partial, denied, contradictory and exhausted searches. Every run terminates with zero clarification prompts or waits.
- [x] Resolve a fact separately from each source tier. Include an observed defect, a confirmed supersession, a PR-only change, unchanged code and a misleading implementation. Verify every conclusion against its exact anchors.
- [x] Run 2- and 30-criterion tickets. Fifteen claims sharing one authorization rule trigger one investigation. Different roles or preconditions stay separate. A cyclic dependency terminates. One denied service leaves unrelated results intact.
- [x] Run the same cancellation ticket in both Team Orange apps. Recover the distinct payment effects. Neither implementation establishes a refund requirement. Check that decisions, excerpts and cached answers cannot cross apps.
- [x] Edit one comment, move a PR head, revoke a repository and interrupt a run. Verify selective invalidation, stale dispatch rejection, bounded resume and unchanged approved coverage.
- [x] Replay all frozen 006B cases offline and repeat the live comparison under matched conditions with fresh authorization. Report gains, losses, failures, investigation reuse, time and usage. Review each unsupported conclusion and lost behavior individually.

## Definition of done

Document a reproducible unattended run with supported resolutions and honest gaps, all offline checks, and a reviewed before-and-after comparison against 006B. Explain regressions and any incomparable runs before recommending adoption. An unresolved fact is acceptable when the evidence cannot settle it. An invented requirement, silent omission, cross-app disclosure or dependency on a user answer fails acceptance.

**Outside this phase** — Browser interaction, direct database access, tracker writes, automatic promotion and external diagnostic sharing. See [workplace diagnostics](Workplace-diagnostics.md) for the separate pilot.

Next in sequence · [007 Application discovery](007-Application-discovery.md)

## Implementation and replay

**2026-12-13 · Complete** — `resolveEvidence(context, snapshot, policy, options)` in [intelligence](../packages/intelligence/src/resolution.ts) accepts a suite context, a validated export, the 006 policy and a broker or existing analysis. Supply `previous` and `decisions` for explicit review. Only `approved` comes from the v1 coverage plan. `summary` links the original claim, scope and interpretation to a versioned investigation. `verification`, `targeted`, `testingCandidates`, `unresolved` and `conflicts` are separate discovery inputs. An investigation can finish while the claim still needs approval. The contract preserves analyst questions for audit. None are sent to stdin.

Run from the selected team directory with a 004 export. The first command uses local state only. The second accepts an existing manual proposal through the suite inbox. A missing or invalid proposal returns an incomplete summary of available criteria. No repository code supplies a replacement analyst response.

```sh
tickettest work --app app-a --file ticket.json </dev/null
tickettest work --app app-a --file ticket.json --analyst manual </dev/null
```

For an authorized live ticket select one of `codex`, `claude` or `copilot` explicitly after checking the account. Optional review uses the same broker and ticket budget. Only share-enabled excerpts can leave the suite. Local checkpoints live under `.tickettest/resolution/` in that suite. Repeating the command validates current inputs and permissions again. A change of ownership blocks automatic dispatch. Use `--preview` to inspect routing, `--app` for a corrected route and `--multi-app` only for intentional fan-out. Existing obligations stay in their original suites.

### Ownership and shared changes

The [ownership check](../packages/intelligence/src/ownership.ts) reads explicit declarations in the title, description and report. A contradiction or competing declarations block dispatch before suite intake, target probes and analyst calls. The local result provides source IDs, line numbers and a routing recommendation. An incidental comparison with another app has no routing effect. Intentional fan-out requires `--multi-app` and cannot override a single declared owner. A changed single destination still needs explicit selection. The direct resolver also checks the selected app before using a cached analysis.

A linked PR can contain sections beginning with `For ticket #17:`, `orange/shop#17:` or `AB#17:`. The resolver matches the current ticket before interpreting each section and preserves the original evidence ID and hash. A section continues to the next recognized label. Simple Markdown headings and list prefixes work too. A heading naming multiple tickets leaves that section unassigned. When no label matches, a shared title or filename cannot establish intent for this ticket. The resolver also checks observation quotes and exclusions against the selected text.

Editing another section preserves the approval and investigation when the applicable text, interpretation and revisions stay the same. The resolver refreshes citations against the full export. It still uses edit times to check reply order. Reversing the applicable section invalidates the decision. Dismissed reviews and reviews tied to an earlier PR head remain in conversation history with an exclusion reason. A matching filename in a different GitHub repository, a different head or a different changed path cannot substantiate the inferred own-record exception. Explicit intent can stand independently of the implementation. Unlabelled prose, ambiguous cross-repository references and missing revision metadata still require caution.

For Case 4G, the resolver also separates unlabelled PR sentences when each expresses an obligation with `should`, `must` or `shall`. It matches each sentence to the ticket criteria. A following qualifier such as “Only for administrators.” stays with the requirement on that line. Multiple obligations that cannot be separated this way stay in history as `ambiguous-behavior`. The rule uses word overlap and can miss paraphrases or confuse behaviors with similar wording.

The two shared PR controls keep the changed access check for both tickets. Each retains its own amendment and reuses the investigation after an edit to the other sentence. The `reasons` list links claims to statement paths. The `unassigned` list explains when a permitted changed file has no verified claim link or the search was truncated.

### Investigation planning

The resolver groups required claims by action, actor, prerequisites, observed behavior, outcome, observable, exclusions, projects, evidence and decision context. Missing expectations stay separate. Repeated numbered permissions can share an authorization lookup until a statement addresses a specific permission. In the 30-criterion test, a change to Permission 1 separated that investigation and retained the other 14 approvals. The matching rule recognizes explicit numbers on permissions, rules, reports and screens. It does not infer ranges or aliases.

Duplicate analyst questions stay in the contract for audit. Only unresolved facts from required claims with shareable source evidence can trigger the optional critic. Each submitted fact includes its actor, prerequisites, observable, remaining material gaps and authorized excerpt IDs. A missing request example remains visible when the method, path and exact response status are already specified. That gap alone does not trigger review. A request example must match both method and literal path. Sign-out only adds a protected-path check when explicitly required.

### Search limits

A search reads one pinned inventory for both tracing and excerpt validation. If the frozen tracer exhausts its finding limit, the resolver searches up to 128 representative claims individually against those same files. It keeps at most 128 observations in rounds, taking the first match for each claim before considering second matches. Each claim that loses observations, reaches a traversal cap or cannot be searched gets a specific gap. A conflict can coexist with a truncation gap. Critic dispatch and reuse recheck the inventory and permissions.

The cyclic order fixture has 34 repetitive files and a separate address handler. The resolver now reaches the last of 27 behaviors and locates the address write and readback while reporting incomplete paths on other claims. A separate five-statement chain stops at four and leaves the downstream refund unverified. Repository access failures stay visible in the overall limitations. The resolver attributes denial to an unresolved check when the repository name or role matches the fact or gap, or when no repository was accessible. The missing payments service leaves unrelated save checks unchanged.

### Refresh and interruption

The resolver records the dependency search separately from individual conclusions. A repeat captures a fresh inventory and compares the contract subset, deployment, team, app, ticket, policy, resolver version, repository roots, tree hashes, revisions, path restrictions, repository preferences, sharing permissions and gaps. A matching search restores observation anchors and traversal limits. The reader still checks cited excerpts against the permitted inventory. `searchReused` reports this match. `reused` counts validated investigations. Changing the file allowlist at the same commit removed the deduplication guard from both the available evidence and the conclusion.

Base comparisons read only repositories with a changed path selected by the search. The critic checks the current deployment and inventory fingerprint before dispatch, after receiving a proposal and before accepting a cached review. These checks do not repeat the dependency search. Git subprocesses get at most five seconds each, capped by the remaining ticket time. Expiry during cached review revalidation discards that review. The next resume reports budget exhaustion without probing again.

The resolver checkpoints a validated analyst response before probing the target. On an interrupted probe, the same revision resumes with the elapsed time charged against the eight-minute allowance. An exhausted resume returns the claim summary with budget gaps and skips further probes and source reads. The broker persists live call and time reservations separately across ticket revisions. Checkpoint timing is measured at save points. A process crash between checkpoints can lose intervening local time. In-process parsing and tracing stop at work boundaries and can finish a bounded operation after the deadline.

When a proposed head moves, the resolver reads the permitted sources again. It can reuse a plain conclusion if all selected statement locations and hashes, base evidence, claim scope, permissions, gaps and interpretation still match. Each returned investigation receives its current key and fresh citations. Conflicts, maintenance assessments, deployed checks and critic outputs require their pinned inputs. The moved-head test changed the confirmation statement, recomputed that investigation and reused the other three. The critic rejects a finding if no single unresolved investigation supports all its citations.

### Historical test review

The `maintenance` list links the claim, current intent evidence, implementation and test anchors. A test expecting a refunded payment alongside a retention path is a stale-test candidate when retention is explicitly required. An explicit refund requirement instead flags a possible regression. With only a cancellation confirmation requirement the discrepancy remains unresolved. No case grants approval or edits a test. `targetVerified` records whether the service commits matched the selected build. An unmapped target cannot support an assessment. The [source reader](../packages/intelligence/src/excerpts.ts) compares the historical test’s direct call with a guard on the selected implementation. For Case 7 it checks a role, order state and refund flag passed as string or boolean literals. A test must call the named function in the same repository, followed by the refund assertion. The comparison supports strict equality conditions joined by `&&`. A mismatch or unknown condition keeps the assessment unresolved and preserves both citations. A later confirmed retention requirement changes the assessment while leaving the old refund test intact.

The maintenance field `applicability` reports `matches`, `mismatch`, `unknown` or `unconditional`. The last value means the selected function starts with the direct payment call. These are static checks. The build mapping does not prove the historical run used that build, role, order or flag. Computed fixtures, indirect calls and deployed flag values still require runtime evidence before maintenance.

### Per-claim reconciliation

Each summary row preserves the analyst source, original criterion anchor when available, observed symptom, working interpretations and decision. The `assertions` list contains the decision when approved. Otherwise it contains supported candidates for review, with the original restriction retained outside a scoped exception. An observed failure alone yields no assertion. An inferred exception appears as a targeted check linked to its ticket and source evidence. Only the approved contract supplies coverage.

`status` records approval. `effect` reports whether the assertion is incomplete, pending approval or approved with no known blocker. `blockers` identifies essential missing evidence within the broader list of gaps. The CLI reports `incomplete` if any required assertion lacks approval or has a blocker. An approved claim with a blocker can still enter discovery. The save-title control preserves four approvals when a fresh read is unavailable. Only persistence is incomplete. A possible defect does not silently change the expected result.

A queued refund leaves the payment outcome unverified. This blocks an explicit refund check while keeping a cancellation-only assertion independent. A historical test can support a discrepancy without being identified as the conflicting implementation. These are planning results. No runtime outcome follows from a code observation.

### Discovery handoff

Use `approved` for assertions and join `verification` by claim ID and scope. Each verification entry includes the investigation key, reason, hints, outstanding gaps and supporting citations. Only IDs in the approved coverage plan enter this list. If a comment invalidates one decision, the other approved claims remain available. The full `investigations` and `summary` retain pending work. `targeted` and `testingCandidates` are suggestions for review and confer no approval.

Explicitly linked replies can resolve a question even when missing timestamps put the reply first in the export. A known edit after the reply prevents that inference. Opposing yes and no answers to the same permission question preserve the original criterion for the disputed scope, cite the question and both replies as conflicts and record an observable gap. A later unambiguous statement can settle that scope. The cache version changed to invalidate earlier interpretations.

### Permission corroboration

The Case 3 checks distinguish direct returns in the selected edit function from ownership comparisons in logs, callbacks and tests. An own-record question supports an inferred exception only when the current rule allows own edits and the pinned base denied viewer edits. Available PR repository, path, base and head or merge metadata must agree. Both revisions and the question remain in the investigation. A different base, unchanged rule or observation alone leaves the original restriction in force. A deployed own-record allowance can then conflict with that restriction. When access is revoked, the investigation drops its source excerpts and records the denial.

The same allowance can fall short of a confirmed requirement permitting all viewer edits. The conflict cites the applicable guard. Explicitly disjoint roles stay independent on refresh. An editor-only amendment preserves the viewer decision, while a viewer amendment reopens it. The role vocabulary and supported guard forms are deliberately narrow. Indirect checks leave a verification gap.

### Source attribution

The [source reader](../packages/intelligence/src/excerpts.ts) uses the workspace TypeScript parser on sanitized JavaScript and TypeScript inventory text. It does not run repository code or read project configuration. Each selected top-level statement is limited to 32 lines and 8,000 bytes. A partial line carries one-based inclusive UTF-16 columns and the digest covers only the selected text. The resolver follows up to four local statements per entry, including constant aliases. It checks links between excerpts against parsed calls and literal routes. The reader counts direct calls across lines, excludes deferred function bodies outside recognized route and test callbacks, and avoids resolving a parameter, destructured binding or object method to an unrelated top-level declaration. A test can supply a reuse candidate without establishing an implementation effect. Computed calls leave an explicit gap.

The [offline replay](../tests/engine/evidence-resolution.test.ts) checks every ticket ID, anchor and hash against the exported snapshot. For each source anchor it reads the blob at the recorded commit directly from Git, selects the cited lines and columns and recomputes the digest. Conflict citations must belong to the investigation’s support. Every working outcome citation must resolve within the same investigation. The Case 3I conflict must point to the selected guard. The PR-only notice case sees two calls, while the unchanged dependency in the deduplication case supplies the additional guard. The implementation description alone leaves the original confirmation count in force. These checks establish citation integrity. Semantic checks are specific to the fixtures.

The unattended resolver tests fail on calls to either Node readline question API. Run the suite with stdin closed as shown below.

### Verify the selected build

`tickettest work --app app-a --file ticket.json --analyst manual --against test` reads the configured build header after ownership and proposal validation. Neither preview nor a run without `--against` contacts the target. Add a `deployments` array to each applicable repository in the suite’s private `testing/repositories.local.json`. For example, replace the sample commit with the exact Git object from the trusted release manifest.

```json
{
  "version": 1,
  "repositories": {
    "a-api": {
      "path": "/absolute/path/to/api",
      "share": false,
      "deployments": [
        { "target": "test", "build": "release-17", "commit": "0123456789abcdef0123456789abcdef01234567" }
      ]
    }
  }
}
```

A service is verified only when exactly one entry matches both target and observed build, and Git confirms the commit. A legacy `deployed` pin alone remains usable for offline source inspection. Missing headers, unmapped builds and duplicate mappings leave the affected source unverified. No unverified service enters a selected-build conclusion or critic excerpt. Proposed heads remain available separately. The build is checked again before critic dispatch and reuse. The release manifest is trusted local input. A header alone cannot prove a service’s commit.

### Reproduce the comparison

Run `npm test` from the repository root on Node 24 with Git. The [resolver test](../tests/engine/evidence-resolution.test.ts) writes an ignored `.tickettest/resolution-*/report.json` with ticket input digests, scopes, citations, limitations, timings and stop reasons. Compare against the v2 evaluation directory printed by the [frozen test](../tests/engine/analyst-evaluation.test.ts). The locked files are unchanged. To replay a saved live comparison locally, set `ANALYST_REPLAY` to its report path and run the following command after building.

```sh
node --test tests/dist/engine/evidence-resolution.test.js </dev/null
```

Set `ANALYST_FROZEN_REPORT` to the **original** private 006B live report to reconstruct the three critic inputs from its saved analyst proposals. The test checks the original proposal hashes and all three projected input digests against the locked reference. All three matched in the follow-up offline replay. A fresh comparison requires separate authorization and the explicit setting `ANALYST_MATCHED_CRITIC=codex` alongside `ANALYST_FROZEN_REPORT`. The test refuses changed inputs and correction attempts before provider dispatch. It runs offline by default. The 006C interpretation is evaluated separately because its claim scopes can differ from the original ones.

Both allowances are exhausted. The initial six calls covered development and the held-out run. Three further calls covered only the matched critic comparison. The [006B live commands](006B-Live-analyst-evaluation.md#repeating-the-comparison) need fresh authorization for any further provider run.

### Reviewed findings

The final local run on macOS and Node 24 passed 134 tests with 12 opt-in skips. Across 52 recordings, 122 required claim rows yielded 107 investigations in 14,569 ms summed over resolver calls. Fifteen numbered permission claims shared one investigation in the larger workload, and two shared one in the smaller workload. The stop reasons were 47 sufficient, 48 without further anchors, 11 conflicts and one denied. These are search dispositions, not coverage scores. There were no automatic approvals. The live ticket replays took 221 ms for the PR and 624 ms for cancellation locally.

- The final replay matched the 132-test run on all outcomes, hints, conclusions, citations, conflicts, gaps, blockers and stop reasons. The new controls verify search invalidation after a narrower file policy and rejection of cached review evidence when the deadline expires during revalidation.
- Compared with the 129-test run, all 52 recordings retained the same outcomes, conclusions, hints, supporting citations, conflicts, gaps, blockers and stops. The audit checked 160 ticket and 186 source citations, counting repeated references. An intermediate role filter dropped the general order description from the support history and administrator cancellation claims. Restricting that filter to discussion rows restored both citations.
- Compared with the 127-test run, all 52 recordings retained the same outcomes, conclusions, hints, citations, conflicts, gaps, blockers and stops. Additional Case 4G checks cover independent sentences, ambiguous amendments, role qualifiers and an unrelated changed file.
- Compared with the 125-test run, all 52 recordings retained the same outcomes, conclusions, hints, citations, conflicts, gaps, blockers and stops. The Case 7 maintenance entries now identify the direct retention call as unconditional within its function. The additional tests cover a matching guard, three mismatches, a computed flag and a later correction of intent.
- The shared PR refresh changes preserved all 52 outcomes, conclusions, hints, supporting citations, conflicts, gaps, blockers and stop reasons from the 124-test run. Separate tests covered ambiguous headings, foreign observations, approval reuse with fresh citations and reversal of the approved section.
- Compared with the 119-test run, all 52 cases retained the same outcomes, conclusions, hints and supporting citations. Thirteen investigations identified blockers. The filter check now stops as sufficient because reopening the view and checking the selected filters provides an observable. The pending refund case gained an explicit completion gap. Conflict citations dropped the order-total test, the previous guards in 3H and 3I and the historical refund test in the regression case. Those anchors remain available for comparison. The saved-address gaps changed order only.
- Between the 115-test and 119-test runs, all 52 cases retained identical outcomes, conclusions and supporting citations. Five searches changed to sufficient. For `api`, `mixed`, `requestonly` and `apidenied`, the explicit method, route and status support a direct check. Missing request examples remain visible. The second `signout` criterion gained a check for a new login on a protected path. The login-screen-only control stayed limited to that screen. No test was executed against a deployment.
- Between the earlier 101-test and 115-test runs, all 52 cases retained identical outcomes, conclusions and hints. Two searches changed from sufficient to no further anchors. The historical refund test remains a stale-test candidate pending build, role, data and configuration checks. This was the only stop change between the 105-test and 115-test replays. For “Support agents can read order history,” a total-display test and the cancellation history write do not establish a support agent’s read path. The resolver kept the obligation and flagged the missing link.
- The prior 006C report counted 130 claim rows. The eight removed rows were duplicate omission markers in 3A, 3B, 3E, 3F, 3G and the three explicit notification amendments. Comparing each case’s outcome text found no lost interpretations. The duplicate 3B marker had counted its denial conflict twice.
- All 52 recorded ticket inputs matched v2. The original 006B path rejected `intentpr` and `intentreview`. The resolver accepted the explicit, anchored amendment in both and kept the original count visible. Observational variants and the implementation-only description retained the count. Both shared PR controls selected the shared guard and their own behavior.
- 3A permits editing. 3B permits own records, retains the restriction elsewhere and flags the unconditional denial. 3C infers only the own-record exception from the question and changed guard. Reverting the head removes the exception. 3D remains a suggestion. 3E gained both missing outcomes, with C1/C2 and C3/C4 linked through the conversation. 3F retains the corrected negative interpretation. 3G leaves deletion denied. 3H and 3I flag the exception as a discrepancy. The observation in 3I cannot authorize editing. No result grants approval.
- Both cancellation apps retain the confirmation requirement. The traced paths attempt a refund in A and retention in B. Eligibility, actual success and the business obligation are separate. A missing payment service leaves an explicit gap. The older TEST order fixture retained 27 behaviors across 23 criteria including all three AC7 behaviors. Its previous build lacks the DEV branch that permits shipped cancellation. Only the merged fixture supports the stock and history warning. A separate broad cyclic fixture exercised the tracing cap and reported truncation.
- The fresh development trial passed in 7,478 ms with 8,612 input and 178 output tokens. All five held-out calls completed in 52,802 ms summed across conditions with 42,853 input and 1,731 output tokens. The saved reference used 61,418 ms and 42,875 / 1,869 tokens. Cost and model identity were unavailable. Both ticket digests matched with no gained or lost required outcomes or unsupported approvals. All three critic digests changed with the proposals and are excluded from paired deltas. Separate blind-output inspection supported duplicate-call risk and a possible refund attempt. Neither establishes visible duplication or payment success. Replaying the two fresh proposals through 006C verified the same repository anchors without more model calls. This comparison does not establish a live speedup or validate an independent live 006C critic.

### Matched critic comparison

On 2026-12-13 all three separately authorized Codex calls completed once each, without corrections or failures. The private 006B report supplied the two original analyst proposals. Both proposal hashes and all three projected critic input hashes matched the frozen reference. Every returned citation resolved to an input for its condition. The provider was known during review. The [fact key](../tests/fixtures/analyst/v2/facts.json) and the original [review](006B-Live-analyst-evaluation.md#codex-results) were unchanged.

| Condition | Reference | Repeat | Repeat input / output tokens | Reviewed evidence |
|---|---:|---:|---:|---|
| PR diff | 9.268 s | 9.726 s | 8,394 / 277 | The first finding cites two calls in web/change.ts. Visible delivery remains unknown. |
| PR repository | 15.258 s | 11.256 s | 8,554 / 344 | The first finding links both calls to toast in web/notice.ts. Deduplication could prevent a visible duplicate. |
| Cancellation A repository | 19.846 s | 18.912 s | 8,679 / 749 | The first finding cites web, API and payments for a possible automatic refund. Neither success nor a refund obligation follows. |

The repeat retained all four reviewed fact occurrences across three distinct facts, with no gains or losses. The additional PR suggestions to count queued notices, repeat saves and inspect toast calls are exploratory. For cancellation, persistence, confirmation timing, order selection, HTTP method, retries and failure handling require further evidence. None adds a requirement, demonstrates a defect or confers approval. The critic cannot change the contract.

Summed condition time was 39.894 s against 44.372 s, with 25,627 / 1,370 tokens against 25,625 / 1,484. Cost and model identity were unavailable. One repeat per condition cannot establish a speedup. This isolates the frozen critic inputs. The new resolver's own review prompt is outside that comparison. In separate offline reuse tests, the unchanged cancellation investigation was reused once and never after payment access was revoked. Changing the viewer comment reused three of four save investigations.

### Remaining limits

Literal call and language patterns are conservative approximations. The resolver follows moved, uniquely named function declarations within the same file and excludes neighboring named functions outside the selected call path. Computed dispatch, renamed functions, indirect callbacks and complex actor scopes still need stronger attribution. Binding checks cover a whole statement and can miss a valid call outside a nested binding’s scope. A service can match the ticket independently of the UI. Its behavior alone cannot establish that the UI reaches it. Ambiguous replies retain the original criterion. Only a confirmed amendment with all citations and a unique clause match can replace an omission marker. Count approved coverage only. A cache hit still requires repository access and source validation. The fallback can still miss dependencies beyond the per-claim limit. More than 128 distinct investigations can leave later claims without source anchors. An incomplete inventory can affect the entire search. Repository name and role matching cannot establish every dependency. The bounded history scan only identifies candidate commits. The build probe was tested against loopback and synthetic service manifests only. Free-text ownership checks recognize explicit declarations only. Discovery, execution, test maintenance and promotion remain separate.

### Adoption decision

Use 006C for unattended evidence gathering and the [007 discovery handoff](007-Application-discovery.md) with explicit contract approval. All 52 offline comparisons preserved required behaviors, with 13 investigations still identifying blockers. Carry those gaps forward. The matched live comparison supports the frozen 006B inputs only. The evidence does not establish a live speedup or production accuracy for the new critic prompt. Keep review optional and verify runtime effects on the selected target.
