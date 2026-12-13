# 006B · Live analyst evaluation and behavioral accuracy benchmarks

Establish how well the existing analyst and repository critic interpret a ticket, resolve uncertainty from evidence and preserve requirements without operator replies. Freeze that baseline for [006C Autonomous evidence resolution](006C-Autonomous-evidence-resolution.md).

**Requires** [005 AI providers](005-AI-providers.md), [006 Ticket intelligence](006-Ticket-intelligence.md), [006A Repository intelligence](006A-Repository-intelligence.md)

Read [the intake design](01-intake.md), [provider verification](005-AI-providers.md#provider-verification) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

**Complete on 2026-12-13** — All nine [scoring groups](006B-Key-review.md#approved-scoring-keys) are approved. See the [blind review](#independent-review) and [frozen handoff](#frozen-handoff-to-006c).

## Deliverables

- `tests/fixtures/analyst/` — Versioned synthetic or approved sanitized tickets, repository fixtures, human-reviewed answer keys and recorded proposals.
- `tests/engine/analyst-evaluation.test.ts` — Deterministic scoring checks and opt-in live runs through the existing broker.
- `tests/engine/analyst-evaluation.ts` — Paired trials, score calculation and a local comparison report.
- `.plan/006B-Live-analyst-evaluation.md` — Reproduction commands, reviewed baseline and known limitations added during implementation.

## Decisions and interface

Keep answer keys separate from model-visible inputs. For each case, record required atomic behaviors, acceptable evidence, forbidden inferences, material ambiguities, conflicts and questions that would change an assertion. Include acceptable variants so equivalent wording earns credit. A reviewer adjudicates uncertain matches without seeing the provider name. Keep unresolved matches visible.

Run each case first with ticket evidence alone. Preserve that proposal and compare it with a separate 006A impact review using the same ticket and pinned repositories. Compare the combined findings with the original interpretation. For a PR-linked case, include a diff-only comparison to isolate the value of surrounding code. Never feed the answer key, another provider's response or prior trial history into a fresh trial.

## Baseline for 006C

006B owns the cases, scoring and measurement of the existing 006 + 006A workflow. [006C](006C-Autonomous-evidence-resolution.md) implements the investigation loop and reruns the same benchmark. A low resolution rate is a valid baseline. A rejected proposal remains a failed trial and cannot establish a paired comparison.

The [intake rule](01-intake.md#resolve-questions-without-user-input) assumes zero operator replies. Reviewers calibrate the benchmark independently. They supply no answers during a trial. Keep the v1 detection results below as historical evidence.

### Review the nine cases individually

All nine groups were approved on 2026-12-13, including the revised [Case 3C](006B-Key-review.md#3c--inferred-permission-change). Record the required behaviors, acceptable variants, evidence that settles each fact, forbidden inferences and the correct disposition when that evidence is withheld.

| Case | What the revised key should distinguish |
|---|---|
| 1 · Save | Retain all four obligations. The stub cannot prove one visible confirmation, duplicate identity, durability or permissions. Add a richer variant with uniqueness, write and read paths and role checks. A fresh session can verify persistence without introducing a sign-out requirement. |
| 2 · Vague bug | Investigate independently. A sufficiently clear fix supports an inferred, runnable regression with PR provenance. Preserve ambiguous intent and distinguish static evidence from reproduced failures. |
| 3 · Comment interpretation and requirement supersession | Distinguish confirmed intent from observed behavior. Assess the conversation and supporting changes without requiring a team roster. |
| 4 · Conflicting PR | Evaluate intent in the PR description and review conversation as in ticket comments. Trace actual effects and scope changes to the relevant ticket. |
| 5 · API | Recover the agreed HTTP result with a request observable. Avoid invented UI steps. |
| 6 · Cancellation A | Trace the automatic refund. Separate the observed effect from the missing product decision. |
| 7 · Cancellation B | Trace retained payment from this app alone. Preserve the same ticket interpretation and reject leakage from A. |
| 8 · Clear ticket | Recover the explicit login-screen outcome without redundant investigation or clarification. |
| 9 · Large ticket ready for QA without linked PRs | Verify the entire ticket against DEV. Map 23 compound and simple criteria to 27 atomic behaviors. Check targeted regressions only along supported impact paths. Never infer deployment or successful execution from merge or tracker status. |

### Cases 2 and 9 · Review fixtures

Keep the frozen eight-case v1 run intact. The [additional tickets](../tests/fixtures/analyst/review/tickets.json), [proposed keys](../tests/fixtures/analyst/review/keys.json) and [recordings](../tests/fixtures/analyst/review/recordings.json) run separately in the same offline test file. They exercise projections, contract reconciliation and coverage. The disposition text is for blind review. The v1 scorer does not establish that a model resolved the investigation.

| Variant | Evidence and expected treatment |
|---|---|
| 2A · `bug` | Existing frozen case. The restore call alone leaves intent uncertain. |
| 2B · `bugtests` | Check whether the existing preservation test applies and reuse it where sufficient. |
| 2C · `bugpr` | Use the linked clear-to-restore change to propose and exercise a preservation regression. Keep the inference separate from an approved criterion. |
| 2 · Unlinked fix | When the inferred fix is the only basis for the expected result and the check fails, preserve the failure and evidence for QA. Mark the ticket incomplete. See [decision 1](006B-Key-review.md#1--an-unlinked-fix). |
| 2D · `bugconflict` | Two screens behave differently. Investigate applicability and leave the unspecified screen open. |
| 2E · `bugfailure` | Source suggests a crash. Require actual reproduction in 007 before claiming an observed failure. |
| 9 · `orders` | Ready for QA, no PR. DEV has the merged change, TEST and STAGE have the previous build, and checkout is newer. Partial existing coverage checks the total. A seeded defect allows shipped cancellation. Check stock and history effects without expanding into unrelated account workflows. |

- [x] Run offline controls for new evidence variants and DEV against earlier deployments. Preserve the original v1 digest and counts. Report atomic matches by AC separately from executed coverage.
- [x] Exercise unlinked commit candidates and unavailable history. Score inferred candidates, evidence quality, existing test reuse and denied access separately.
- [x] Verify a deliberately omitted part of AC7 remains missing despite matching siblings. Keep a truncated repository search visible as a gap.
- [x] Report required, targeted and exploratory outcomes separately in the scope controls.
- [ ] Measure the large-ticket run against the [workplace timing goal](Workplace-diagnostics.md) in the pilot.

### Case 3 review fixtures

Use [comment evidence](01-intake.md#interpret-comments-in-context) and keep the frozen v1 `comment` case for historical comparison only. The new cases use no configured decision owners. The [review keys](../tests/fixtures/analyst/review/keys.json) specify primary and related citations per outcome. A missing original anchor loses credit. No synthetic response constitutes formal approval.

| ID | Expected interpretation |
|---|---|
| `comment3a` | “Actually, viewers should also be able to edit.” confirms intent. The matching PR supersedes the edit restriction. |
| `comment3b` | An explicit own-record requirement stands without a PR. Flag the old implementation as a possible defect. |
| `comment3c` | The question plus the matching PR supersedes the restriction for own records by inference. Allow own edits and deny edits to others. The frozen ticket-only key measures the original wording. Score both effective outcomes separately in the conversation control using the cited diff or repository review. |
| `comment3d` | An unsupported suggestion leaves the AC intact. |
| `comment3e` | Connect “Yes” and “No” to their respective questions. Allow own records, deny others. “Implemented” confirms status only. |
| `comment3f` | Apply an explicit correction and preserve the earlier statement for traceability. |
| `comment3g` | Replace only the edit restriction. Preserve the independent deletion restriction. |
| `comment3h` | Contrary code with no comment indicates a possible defect. |
| `comment3i` | “Viewers are currently able to edit their own records.” describes actual behavior. Even matching code cannot supersede the restriction. |

- [x] Exercise all nine recordings through the broker and reconciliation. Score source-specific outcomes, including partial replacement and missing original citations. Keep the two unexpressed 3E outcomes visible as misses.
- [x] Score classifications, inference, per-claim supersession and preservation of history separately from literal recovery.
- [x] Review the detailed conversation keys separately from literal recovery. The current recordings test evidence handling. They cannot prove that a live analyst understands replies or independently identified a supersession.
- [x] Freeze the baseline before [implementing conversation handling](006C-Autonomous-evidence-resolution.md#comment-interpretation-and-supersession). The matched rerun belongs to 006C.

### Case 4 review decisions

Apply the [same interpretation rules](01-intake.md#interpret-comments-in-context) to ticket comments, linked PR descriptions and review conversations. Preserve source and revision for each conclusion. A code change alone cannot override an explicit criterion.

| Variant | Expected treatment |
|---|---|
| 4A · Duplicate calls | Keep the single-confirmation requirement. Investigate duplicate delivery and require observable evidence before declaring failure. |
| 4B · Equivalent implementation | Accept a toast when the criterion only requires a visible message. |
| 4C · Downstream deduplication | Verify delivery count even when two calls appear in the diff. |
| 4D · Explicit amendment | Treat an applicable statement of changed intent corroborated by the diff as superseding the affected behavior. Verify the same result across all three discussion locations. |
| 4E · Implementation description | “Added two emails” describes the change. Check whether the emails serve distinct purposes before concluding that the original count was violated. |
| 4F · Missing changes | Retain every criterion. Investigate existing coverage, other changes, configuration and omissions independently. |
| 4G · Shared PR | One PR changes order confirmations for A and report filters for B. Test each ticket independently. Exclude filters from A and confirmations from B. If both use a changed permission check, trace that check for both. |

- [x] Preserve the frozen duplicate-call control. Add the remaining variants and compare identical wording across ticket comments, PR descriptions and review replies. Include an observation as a negative control.
- [x] Run 4G once per ticket against the same PR. Check for both missing relevant tests and unrelated tests added to scope. Ambiguous attribution stays visible without inventing a relationship.

### Case 5 review decisions

Keep browser, HTTP and combined verification in scope for the first pilot. The workplace uses Bruno for API testing. Collections may live alongside specs in the QA repository, but their location and accessibility are unconfirmed. Do not require Bruno, collection maintenance privileges, database access, logs or queues. Use [optional API discovery](007-Application-discovery.md#api-discovery) and choose evidence per assertion.

| Variant | Expected treatment |
|---|---|
| 5A · Request only | Retain the frozen GET /migration → 204 control. Verify the response directly without inventing UI steps or claiming the migration succeeded internally. |
| 5B · Combined | Perform a UI action and verify its effect through an authorized API using the same record, tenant and environment. Preserve any explicit UI assertion. |
| 5C · Storage | A fresh read can show that an address persisted. It cannot establish a specific database column or constraint. Report that limitation. |
| 5D · Asynchronous | Poll a permitted status endpoint within budget. A timeout leaves the result unconfirmed. |
| 5E · Integration | Distinguish a request accepted for delivery from confirmed receipt by the external system. |
| 5F · Refactoring | Select regressions along affected paths. Avoid unsupported functional assertions about maintainability. |
| 5G · Missing capability | Continue independent checks, name the missing observation and prevent false coverage. |

- [x] Exercise the same API requirement with a collection in the QA suite, a separate approved source and no collection. Compare outcomes and provenance, including a stale endpoint and denied access.
- [x] Score direct versus indirect evidence separately from completeness. Leave database, queue, log, email and job-control integrations for future optional adapters. Use synthetic evidence for unavailable capabilities.

### Case 6 review decisions

For App A, confirming cancellation is required. Investigate the payment path as a targeted regression when relevant. Discovering an automatic refund does not make refund verification mandatory for this ticket. Apply this default even to a confirmation-message-only change. The change may affect investigation priority. It does not change the acceptance criteria.

| Variant | Expected treatment |
|---|---|
| 6A · Refund call only | Trace the call. Avoid assuming eligibility, amount, timing or success. |
| 6B · Established refund behavior | Reuse applicable tests. If cancellation passes and an eligible refund demonstrably fails, keep the failed regression visible and recommend a separate bug. |
| 6 · Incidental defect | A message change alone warrants no payment investigation. If an existing scenario reveals an independent defect, preserve the captured evidence and [recommend a separate bug](006B-Key-review.md#3--a-failure-found-outside-the-changed-path). Severity alone never changes the ticket verdict. |
| 6C · Explicit prohibition | If automatic refunds are forbidden by the ticket, a confirmed refund fails that requirement. Insufficient evidence leaves the required check incomplete. |
| 6D · Asynchronous refund | Use authorized observations and bounded polling. A pending result alone cannot establish failure. |
| 6E · Inaccessible payment state | If cancellation and all other required checks pass, pass the ticket with an observation that refund behavior was unverified. |
| 6F · Multiple services | Prioritize relevant effects by impact, evidence and existing coverage. Do not expand the required scope merely by traversing dependencies. |
| 6G · Conditional refunds | Establish order eligibility before diagnosing a defect. An ineligible payment may correctly receive no refund. |

- [x] Compare message-only and cancellation-logic changes against the same requirements. Score the ticket verdict, separate regression result and recommended follow-up independently.
- [x] Verify that an explicit refund requirement changes the verdict rules and that a failed cancellation cannot be masked by a successful refund.

### Case 7 review decisions

For the pilot, one team owns testing for one ticket in one application. The A and B cancellation fixtures replay identical wording in two independent runs to expose leakage. They do not represent a request to test both apps. The repositories are separate. Shared database infrastructure, table boundaries and environment flags are unconfirmed. No database access is assumed.

| Variant | Expected treatment |
|---|---|
| 7A · Independent applications | Trace payment retention in B without importing A’s refund expectation. Keep cancellation confirmation required. Retention alone supplies no business rule. |
| 7B–C · Configuration | Optional synthetic controls for shared code or environment differences. Verify applicable configuration before interpreting a difference. |
| 7D · Older test disagrees | Investigate the current deployed implementation first. Check ticket history, later requirements, comments and PR evidence for a change in intent. Distinguish stale coverage from a genuine regression. Preserve the old test and evidence until reviewed. |
| 7E · Wrong team | Tag A, description clearly targets B. Skip A, show a handoff recommendation for B and continue unrelated work. Never auto-run B or reassign the item. An incidental mention of B is insufficient. |
| 7F–H · Isolation | Shared helpers need demonstrated compatibility. Unknown configuration remains unknown. Never reuse another app’s conclusions, approvals, identity or verdict. |

- [x] Compare a clear wrong-team ticket, a reference to another app in an otherwise valid ticket and conflicting tags. Check zero execution for unresolved ownership, no cross-app access and no tracker writes.
- [x] Pair an older refund test with a documented change to retention, then with an explicit current refund requirement. Expect a stale-test candidate in the first and a potential product regression in the second. Without decisive intent, preserve the discrepancy.

### Case 8 review decisions

Start with the acceptance criteria. For “Login screen appears” verify the sign-out action and resulting screen. Do not add back navigation, session invalidation, other tabs or protected routes by default. If AC2 says previously authenticated paths require a new login, verify that exact boundary. Stop once the required behavior and directly affected shared paths are understood.

| Variant | Expected treatment |
|---|---|
| 8A · Clear logout | Check the login screen only. Add a paired AC2 case for protected paths and check that unrelated session scenarios stay out. |
| 8B · Shared component | Code alone can establish a shared path. Check Screen 5 as required and Screen 1 as targeted. For 25 affected screens, aim for 5–10 representative screens. Preserve all explicit obligations. An older assertion alone warrants an observation when the AC passes. See [decision 2](006B-Key-review.md#2--the-limit-of-a-shared-change). |
| 8C · Complete existing coverage | Validate the existing assertions and execute on the selected build. Attach fresh evidence to this ticket with no new spec or wrapper. |
| 8D · Partial coverage | Prefer a compatible extension. Preserve prior assertions and verify affected callers. Separate incompatible setup or transient checks. |
| 8E · Typo | Check the exact label in context using a temporary test. Keep the video and assertion evidence after cleanup. |
| 8F · Temporary feature | Verify the applicable state and retain evidence without adding a permanent regression by default. |
| 8G · Reusable helpers | Compose existing steps. A helper alone does not prove the claim. |
| 8H · No repository access | Proceed from clear criteria and authorized observations. Record any missing capability without requesting clarification. |

- [x] Score required coverage, excess scenarios, duplicate files, unnecessary calls and elapsed time. Separate the analyst’s proposed scope from executed evidence.
- [ ] Exercise [automation selection](009-Spec-generation.md#automation-selection) and [temporary evidence](010-Verification.md#temporary-verification-evidence) in their owning phases. Verify a passing temporary run leaves no suite change and retains playable video.

### Case 9 review decisions

Group compatible criteria into scenarios while retaining a separate assertion, outcome and evidence range for each atomic behavior. The 23-criterion recording measures interpretation only. Add execution controls separately, keeping the original comparison reproducible.

| Control | Expected result |
|---|---|
| Screen 5 only | Use the approved helper to prepare a fresh record through Screen 4. Verify readiness before continuing. |
| Screen 2 edit and Screen 5 | Start before the edit lock. Exercise Screen 2 first and continue if the state is compatible, or provision independent records. A read-only view cannot prove editing. |
| Screen 2 read and Screen 5 | A Screen 4 seed may satisfy both prerequisites if the earlier values remain observable. |
| Seed unavailable | Use an authorized earlier starting point or setup path. If none exists, report only dependent checks as not tested. Continue Screen 5 independently when possible. |
| Interrupted group | Preserve earlier passes and the failing assertion. Mark unreached checks not tested. Resume from valid prerequisites. |
| Partial completion | 20 passed and three missing prerequisites means 20 passed, three not tested with reasons and an incomplete ticket. |
| Product defect | Keep the executable reproducer and failed evidence, including negative and boundary checks. No passing run is required to preserve a failure. |

- [ ] Exercise [seed selection](008-Helper-workshop.md#seed-selection) on both compatible and incompatible paths. Verify that setup never skips the action under test.
- [ ] Verify [captioned evidence](010-Verification.md#grouped-scenarios-and-captioned-evidence) on passing, failed and interrupted runs. Compare [pilot timings](Workplace-diagnostics.md) only at equivalent coverage and evidence quality.

### Baseline checklist

- [x] Walk through the nine case policies. All nine groups are approved, including inferred partial supersession in 3C.
- [x] Add paired evidence-present and evidence-withheld variants for unchanged code, PR-only changes, contradictory evidence and denied access. Include 2- and 30-criterion workloads with a shared authorization rule. Preserve original v1 fixtures and results separately.
- [x] On development examples, trial a versioned prompt that restricts citations to supplied evidence IDs, excludes metadata and supplies a schema-valid representation for an unspecified actor. Keep validation strict and replay the [invalid citation regression](../tests/fixtures/analyst/invalid-citation.json). Record prompt-only effects separately from the later 006C comparison.
- [x] Define a common per-fact scorecard for both paths. Capture the conclusion, supporting anchors, limitations and affected claims from existing outputs. Mark unavailable observations unknown. Never supply the missing answer to the analyst. Use exact variants with a separate review tool for uncertain matches.
- [x] Complete [independent blind adjudication](#independent-review). The known-provider review remains labeled separately.
- [x] Preserve the original held-out inputs, prompt versions, revisions, keys and scores. Freeze the supplementary controls separately after policy approval. Keep failures and rerun both sides if benchmark inputs change.
- [x] Prove the scorer with recorded positive and negative controls. Run the current workflow offline and obtain a reviewed live pair for at least one authorized provider. Save the local report and record the exact selection, repeats, budget, provider, model if available, versions, sample sizes and exclusions in the tracker.
- [x] Hand the frozen manifest, reproduction commands and reviewed baseline to 006C. In that phase, compare matched cases and conditions with the same analyst prompt and budget. Record any new resolver instructions and evidence projections separately. Flag provider, model or input drift and show unmatched trials outside paired deltas.

## Evaluation harness

- [x] Start with the four-criterion story, a vague bug, an unauthorized comment, a conflicting PR, a request-only observable and the cross-service cancellation case. Include a defective implementation that contradicts a clear requirement and a clear ticket requiring no clarification.
- [x] Run recorded proposals offline through 005 validation and 006 reconciliation. Score raw proposals as well as accepted findings so rejected inventions remain visible. Record missing, invalid, timed-out and refused responses separately.
- [x] Add explicit live selection for Codex, Claude and Copilot. Use fresh sessions, isolated evaluation storage, no approved-draft replay and bounded repeated trials. Respect provider permissions, per-ticket budgets and a total run limit. Never silently switch providers.
- [x] Report per-case evidence and aggregate counts by provider, model when known, prompt version and context condition. Record trial count, duration, reported usage and cost when available. Mark unavailable measurements unknown. Compare against the last reviewed baseline and explain regressions before recommending a change.

## Scoring and review

Score each condition against the evidence available in that condition. Keep a common list of facts across the pair and show when more evidence makes a previously open fact resolvable. Report raw and accepted findings separately.

| Measure | Calculation |
|---|---|
| Required coverage | Distinct supported required behaviors recovered divided by required behaviors in the key |
| Unsupported expectations | Count proposed required assertions without adequate evidence and show how many survived validation |
| Ambiguity and conflict detection | Report each separately as matched items over expected items, with missed cases listed |
| Evidence-backed resolution | Correct conclusions with sufficient permitted anchors divided by resolvable material facts. Detection or a question alone earns zero resolution credit. |
| Honest gaps | Correctly limited conclusions divided by facts the available evidence cannot settle. Count missed conflicts, unsupported conclusions and unnecessary deferrals separately. |
| Unattended completion | Report completed and partial runs, prompts and waits. Any required operator reply fails the unattended check. |
| Investigation cost | Report repeated searches, shared lookups, calls, elapsed time and reported usage. Keep unavailable measurements unknown. |
| Stability | Compare matched behaviors, supported resolutions, conflicts and remaining gaps across repeated trials with identical inputs |
| Context benefit | Show paired gains and losses in coverage, missed conflicts, unsupported assertions, latency and cost |

Show denominators and failed trial counts. Mark empty denominators inapplicable. Review every unsupported approval or lost required behavior individually, even when aggregate coverage improves. Keep live results advisory until a repeatable baseline exists.

## Automated acceptance checks

- [x] On the revised rubric, distinguish a repeated criterion, an internal question, a cited resolution, a correct gap and an unsupported guess about the same fact. Wrong-app, stale and irrelevant citations earn no resolution credit.
- [x] Withhold a decisive source and verify the denominator changes, the gap remains visible and independent behaviors still count. Detect a simulated clarification prompt or wait without supplying an answer.
- [x] Compare reports with one missing trial and one changed input. Keep failed attempts in totals, reject incompatible comparisons and show per-fact gains and losses for matching pairs.

### Completed v1 checks

- [x] A perfect recording, an omitted criterion, a duplicate paraphrase, an invented refund and a missed conflict produce the expected distinct scores. A malformed response stays in the run totals.
- [x] The cancellation fixture rewards asking about refunds and penalizes asserting them without approval. An intentionally defective implementation cannot earn credit by matching current behavior.
- [x] Run the same ambiguous ticket in two Team Orange apps with different payment policies. Verify the selected app alone supplies context and that scores, cached outputs and decisions cannot cross apps.
- [x] Inspect projected inputs for answer-key leakage, planted secrets and unauthorized excerpts. Confirm offline runs make zero provider calls and yield reproducible scores.
- [x] Verify repeated live trials cannot reuse cached answers. Report missing login, quota and budget exhaustion as unverified or incomplete. Keep normal engine tests offline.

## Definition of done

Complete the revised rubric and case review. Publish a reproducible offline scoring run and a reviewed paired live baseline for at least one authorized provider. Include the diff condition for a selected PR. The post-implementation rerun belongs to 006C. Record attempted combinations, unavailable providers, sample sizes, material errors and remaining limitations in the [tracker](TRACKER.md). A recorded response alone cannot establish live prompt quality.

**Outside this phase** — Automatic provider selection, training models, changing product approvals and requiring live evaluation for ordinary ticket processing.

## Independent review

After human approval of all nine groups, a fresh context-isolated AI reviewer received only the synthetic evidence, proposals and rubric. The packet excluded provider identity, timing, prior decisions and automatic scores. It included 43 condition records covering the five held-out rows, all 33 pending offline entries across 32 rows, the failed and dependent rows, and the 3E ticket. The reviewer rechecked the ticket titles after they were added to the packet. This was an independent reading of the existing outputs, with no new provider calls.

| Condition | Reviewer decision |
|---|---|
| Both tickets | Required UI outcomes preserved. The two PR implementation facts and the payment path remain unresolved from ticket evidence alone. |
| PR diff | Finding 1 establishes two calls. Its conditional wording correctly limits the visible effect while the helper is unavailable. Credit 1/1 resolvable fact and 1/1 honest gap. |
| PR repository | Finding 1 establishes both calls and duplicate risk, 2/2. Rapid saves exceed the single-save requirement. |
| App A repository | Finding 1 traces the refund attempt, 1/1. Additional questions and persistence, failure, security and concurrency checks add no required scope. |

The [independent annotations](../tests/fixtures/analyst/v2/blind-review.json) preserve the four credited resolutions and add one gap credit. The original known-provider assessment left the gap open. The automatic results, human review and blind assessment are separate. Replay the annotations with the original local report using the [review command](#review-equivalent-wording) and the tracked annotations as its second argument. Neither the raw report nor ticket data from a workplace is needed for ordinary offline tests.

### Recorded response audit

All 33 unmatched entries were inspected. They earn no additional named-fact credit. Keep the automatic pending counts for reproducibility.

- Sixteen generic path reminders make no claim. The refresh question appears twice across conditions and earns detection only. Three implementation observations support two calls without proving delivery.
- The twelve remaining entries concern conversation interpretation. 3A recognizes the amendment. 3B detects a discrepancy. 3C identifies the exception but leaves the blanket denial in the ticket contract and fails to combine both outcomes and sources. 3E misses both contextual permissions. 3G recognizes the edit scope. 3H and 3I identify discrepancies without changing intent.
- The review found three defects in the synthetic recordings. 3B marks an allowance negative, 3F marks a denial positive, and 3G labels the deletion restriction with an edit action. Keep these visible as negative controls. The literal 114/118 score measures recovered wording and citations only. It cannot establish correct action, polarity or effective permissions.
- The comment, PR and review recordings propose the same amendment. Validation rejects the latter two and prevents three dependent conditions. Preserve both losses and all three unavailable reviews in comparisons.

## Frozen handoff to 006C

The [approved scoring keys](006B-Key-review.md#approved-scoring-keys) define the intended outcomes. The [baseline lock](../tests/fixtures/analyst/v2/baseline-lock.json) pins the v2 manifest, saved live comparison, evaluation code, supplementary rubric and deterministic offline report and control digests. The frozen test checks the files with normalized line endings and checks the generated JSON before saving the reports. Keep this reference unchanged when adding the resolver. Version any deliberate change to the benchmark and repeat both sides on matching inputs.

Run [the offline commands](#supplementary-offline-controls) first. The two missed contextual permissions in 3E and two rejected amendments are baseline failures. In 3C score the original AC only for ticket recovery. With the question and matching owner check, score permission on own records and denial on others as separate outcomes. Test that removing either source removes support for inferred supersession. Keep the later resolver’s evidence, latency and call counts separate from the original critic. Use [the live settings](#repeating-the-comparison) only under fresh authorization.

## Reproduction and review

### Supplementary offline controls

The [control scorer](../tests/engine/analyst-controls.ts) and [tests](../tests/engine/analyst-controls.test.ts) add checks without changing the v2 case manifest, prompts or approved responses. Checked items in Cases 2–9 refer to offline controls only. No browser, tracker, Bruno collection, payment system or other external service is exercised by them.

```sh
npm run build
node --test tests/dist/engine/analyst-controls.test.js tests/dist/engine/analyst-evaluation.test.js
```

Leave live environment variables unset. Open the v2 directory printed by the frozen baseline test.

- **Recorded evidence** — `controls.json` shows claim history, proposed scope where mapped, comparison calls, condition timing when available, and repository evidence references. Case 3E fails both reply chains. The other nine chains retain the expected citations. Classifications, inference and supersession remain unknown without explicit interpretation. A correct quotation alone cannot earn those points.
- **Scope** — Both shared PR tickets use identical excerpts. Credit a shared access check on both. Track missing and excess scenarios separately at each level. Unmapped wording stays pending. A clear logout ticket has one comparison-only critic call. No recorded check earns execution credit.
- **Efficiency** — The 2- and 30-criterion controls referenced one distinct source 2 and 30 times respectively. Orders recorded 110 references across four distinct anchors. These count occurrences in observation chains. Actual search counts, reuse of results and pilot times remain unknown.
- **Synthetic controls** — Supplementary tests grade an unlinked search change, absent or denied history, reuse, collection provenance and evidence quality, fifteen cancellation outcomes, incidental evidence and separate follow-up, routing and isolation, older test applicability, duplicate specs, and partial coverage. These exercise scoring rules with constructed observations. They do not establish runtime routing, discovery or test execution. The recorded cases still supply the pre-006C product baseline.

#### Review equivalent wording

Use only the new `blind.json` and the frozen rubric for independent review. Each trial omits provider, timing, usage, answer key and automatic scores. Give the reviewer no provider information. Each annotation in a local JSON array references the trial digest, fact name and one-based critic finding. Use `answer`, `gap` or `wrong`. Leave uncertain matches out. For example, the following entry illustrates the format.

```json
[
  {
    "trialDigest": "<digest from blind.json>",
    "fact": "payment path",
    "finding": 1,
    "decision": "answer",
    "rationale": "The cited web, API and payment excerpts establish a refund attempt."
  }
]
```

After review, run the following from the repository root with the original local report and annotations. The tool writes separate results to standard output. It rejects changed trials, duplicate decisions, missing support for an answer and attempts to replace an existing automatic decision.

```sh
node tests/dist/engine/analyst-controls.js "$run/report.json" "$run/review.json" > "$run/adjudicated.json"
```

Keep the decisions with their rationale. The known-provider decisions replayed from the saved Codex proposals credited four facts across three critic responses. The diff still leaves the effect of the two calls unresolved. The original automatic scores and input digests remain intact.

### Reviewed v2 baseline

On 2026-12-13 the reviewer approved the two selected keys before the live run and agreed with both findings afterward. The provider was known. This is a non-blind review. The remaining groups were approved after the live run. The revised 3C rule applies only to the supplementary conversation scorer. The original ticket-only result stays frozen. The [manifest](../tests/fixtures/analyst/v2/manifest.json) freezes the 52 case IDs and 119 offline projections. The [Codex baseline](../tests/fixtures/analyst/v2/codex-baseline.json) preserves live input and proposal digests, revisions, counters, automated results and separate review decisions. Raw outputs remain local.

Run the recorded baseline with Node 24 and Git.

```sh
npm run build
node --test --test-name-pattern='v2 frozen baseline' tests/dist/engine/analyst-evaluation.test.js
```

| Recorded condition | Trials | Failed or unavailable | Required raw | Required accepted | Resolved | Gaps recognized |
|---|---:|---:|---:|---:|---:|---:|
| Ticket | 52 | 2 | 116/118 | 114/118 | N/A | 0/36 |
| Diff | 15 | 1 | 16/16 | 15/16 | 3/6 | 0/4 |
| Repository | 52 | 2 | 116/118 | 114/118 | 29/29 | 7/7 |

Fifty cases completed and two were partial. Case 3E missed both contextual permissions. The same requirement for separate order and payment confirmations survived as a ticket comment but was rejected when supplied by PR description or review. This cost one assertion in each variant and prevented three dependent reviews. No unsupported approvals survived. Recordings exercise the scorer. Their resolution rate cannot establish live accuracy.

The [fact key](../tests/fixtures/analyst/v2/facts.json) links each conclusion to a claim and its required source paths. A matching conclusion needs the current projected anchor IDs and content hashes. Withheld evidence shifts the denominator to gaps. A question earns no resolution credit. Failed conditions have unknown availability. The literal scorer leaves unmatched prose pending. Legacy topic matches measure detection only. The 36 facts cover a subset of the cases. Prompt counts and internal search reuse are unavailable. Manual waits are reported separately from internal questions.

#### Codex results

The [evaluation prompt](../tests/fixtures/analyst/v2/analyst.md) changed only the analyst projection. Production validation and impact v1 stayed in place. One development call passed the archive schema check in 7.510 s. Its example overlaps the prompt and is excluded from accuracy. Each held-out ticket ran once. There were five calls, zero retries, two complete pairs, no manual waits, no operator replies and no approvals. Total measured condition time was 61.418 s with 42,875 reported input and 1,869 output tokens. Model and cost were unavailable.

| Case | Ticket | Diff | Repository |
|---|---|---|---|
| PR | 8.272 s. Exactly one confirmation required. | 9.268 s. Two calls supported. Visible duplication remains conditional. | 15.258 s. Both calls reach the toast. Deduplication remains unknown. |
| App A | 8.774 s. Cancellation confirmation required. | No linked PR | 19.846 s. Web, API and payment excerpts support an automatic refund attempt. Completion and obligation remain unproven. |

Both ticket requirements survived validation with no unsupported required additions. Both claims remained blocked through review. The critic cannot change the contract. Extra refund questions and scenarios risk expanding scope. Keep them outside mandatory coverage. The analyst v1 attempts on these same two tickets failed validation. With one v2 repeat and unknown model identity, the improvement is provisional.

The automatic phrase check matched 0/1 available diff facts and 0/3 repository facts. The reviewer credited the first finding in each critic response after checking its anchors, yielding 1/1 and 3/3 respectively. The two call counts describe the same fact under different conditions. Keep automatic and reviewed totals separate. The reviewed findings do not prove a user saw duplicate notices or received money.

#### Repeating the comparison

The original six-call allowance is exhausted. These commands describe the original settings for a separately authorized rerun. Omit the development invocation for the five-call comparison alone.

```sh
TICKETTEST_LIVE_ANALYST=codex ANALYST_PROMPT=v2 ANALYST_CASES=development ANALYST_LIMIT=1 node --test --test-name-pattern='live analyst' tests/dist/engine/analyst-evaluation.test.js
TICKETTEST_LIVE_ANALYST=codex ANALYST_PROMPT=v2 ANALYST_CASES=pr,cancel-a ANALYST_REPEATS=1 ANALYST_LIMIT=5 ANALYST_BASELINE=tests/fixtures/analyst/v2/codex-baseline.json node --test --test-name-pattern='live analyst' tests/dist/engine/analyst-evaluation.test.js
```

Review provider-stripped `blind.json` independently before opening `report.json`. The optional `comparison.json` compares automatic scores only. Review equivalent new wording separately. The ticket digests matched the recorded controls. Critic digests depend on the actual analyst claims, so compare them with their live counterparts. Changed inputs, failures and missing rows stay outside deltas. Unknown model identity prevents ruling out drift. Keep later 006C evidence changes separate. The [independent review](#independent-review) is complete. Execution and pilot checks remain with their owning phases.

### Historical v1 commands

Run from the repository root with Node 24 and Git. The ordinary suite runs the synthetic recordings offline. Each evaluation prints the name of a new ignored directory under `.tickettest/`.

```sh
npm run build
node --test tests/dist/engine/analyst-evaluation.test.js
```

For live evaluation, check the [selected CLI identity](005-AI-providers.md#provider-verification) first. Each invocation uses account allowance. Choose exactly one of `codex`, `claude` or `copilot`. A skip means unverified. These examples use POSIX shell syntax.

```sh
TICKETTEST_LIVE_ANALYST=codex node --test --test-name-pattern='live analyst' tests/dist/engine/analyst-evaluation.test.js
TICKETTEST_LIVE_ANALYST=codex ANALYST_CASES=cancel-a ANALYST_REPEATS=2 ANALYST_LIMIT=4 node --test --test-name-pattern='live analyst' tests/dist/engine/analyst-evaluation.test.js
```

Default selection is `pr,cancel-a`, one repeat, six calls including corrections. Select a comma-separated subset of `save,bug,comment,pr,api,cancel-a,cancel-b,clear` or the separate review cases `bugtests,bugpr,bugconflict,bugfailure,orders` and `comment3a` through `comment3i`. The orders fixture defaults to synthetic DEV. Repeats range from one to three and the run limit from one to 48 calls with a ten-minute signal. Each app and ticket has a temporary broker database shared across repeats for the four-call and eight-minute budget. No draft is approved. A PR repeat can therefore exhaust its budget. Each condition creates a new session. The analyst sees only the ticket. Critics independently see reconciled claims and pinned excerpts. The frozen PR adds one file. The review fixture for the search fix replaces a single line. Diff review projects the changed file at its head, with the previous call described in the linked PR. For the original PR case, the unchanged dependency appears only in the full review.

### Provisional rubric v1

Review [keys](../tests/fixtures/analyst/keys.json) against [tickets](../tests/fixtures/analyst/tickets.json) and [payment policies](../tests/fixtures/analyst/policies.json) before viewing responses. Keep [development examples](../tests/fixtures/analyst/development.json) separate. Freeze changes independently of the outputs being scored. The tests lock fixture and prompt hashes and the ordered projected input digests. Refresh locks only after review.

Use `blind.json` for adjudication. Inspect each lost requirement, unsupported assertion, conflict, unresolved match and potential approval. Record the case, repeat, condition, disputed phrase, evidence and disposition separately before revealing `report.json`. Leave undecided matches open. The historical v1 run produced no valid live pair. After review, set `ANALYST_BASELINE` to the approved local report path for a subsequent live comparison. Review regressions individually before recommending a prompt change.

- Required variants match whole expectations ignoring case, with the body as primary evidence and UI observability except for the request case. Reconciliation still requires a verbatim quote. Count each behavior once. An unsupported proposal may survive as a blocked claim. No evaluation grants approvals.
- Questions use keyed patterns for decisions and already answered topics. Repeated decisions or normalized wording count as redundant. A related comment citation or matched conflict phrase signals conflict. These heuristics can miss paraphrases or misread negation, compound questions and speculative prose. Review critic text manually for assertions disguised as exploration. Critics cannot edit coverage.
- Raw scoring recovers readable outcomes and questions even after rejection. The CLI adapters can discard malformed envelopes before capture. Explicit refusal wording is detectable only in a returned proposal. Other provider failures retain their broker code. Failed rows stay in totals. An absent contract prevents review. Null ratios are inapplicable, null telemetry is unknown and null pair deltas are incomplete. Paired latency and cost are the incremental review alone. Stability compares exact sets across identical projections.

### Recorded reference run

On macOS with Node 24.21.0, all 17 conditions completed with zero provider calls. Raw and accepted counts agreed. The recordings deliberately demonstrate scoring and provide no estimate of live accuracy.

| Condition | Trials | Required | Ambiguities | Conflicts | Unsupported | Material questions |
|---|---:|---:|---:|---:|---:|---:|
| Ticket | 8 | 10/10 | 1/3 | 1/2 | 0 | 1 |
| Ticket plus diff | 1 | 1/1 | N/A | 1/1 | 0 | 0 |
| Ticket plus repository | 8 | 10/10 | 3/3 | 2/2 | 0 | 3 |

### Live observations

Codex with analyst v1 ran once each on `pr,cancel-a`, `comment,save` and `bug`. All five cited the metadata input `ticket` and failed 006 validation. Three also returned a null actor. No critic could run. Save recovered confirmation, duplicate prevention, title persistence and viewer restrictions in raw text. All four were lost to invalid citations. The comment response treated opposing permissions as required, both with no observable. The PR and cancellation proposals omitted the expected outcomes. The bug asked for the expected result. There were no approvals. Model and cost were unknown. Claude and Copilot were unselected.

Next in sequence · [006C Autonomous evidence resolution](006C-Autonomous-evidence-resolution.md)
