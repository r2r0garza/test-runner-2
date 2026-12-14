# 010 · Verification

Determine what a spec actually proves, then promote the reviewed files without losing local edits or hiding known failures.

**Requires** [002 Playwright runtime](002-Playwright-runtime.md), [009 Spec generation](009-Spec-generation.md)

Read [the design](03-suite.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/proof.ts` — ProofPlan, Comparison, EvidencePacket and ReviewDecision.
- `packages/verification/src/qualify.ts` — Controls, clean attempts and required matrix.
- `packages/verification/src/compare.ts` — Baseline, mutation and candidate classification.
- `packages/verification/src/promote.ts` — Freshness checks, staged application and recovery.
- `tests/engine/proof.test.ts` — Controlled fault matrix and interrupted promotion tests.

## Decisions and interface

Keep execution outcome, evidence strength and acceptance decision separate. Compare the identical sealed spec against equivalent inputs. Record build identity, control outcome, intended failure anchor, first-attempt results and cleanup. Distinguish historical reproduction, simulated sensitivity and unproven sensitivity.

Default qualification is three clean primary attempts with independent data and one on each other required project, zero retries. A confirmed, consistently failing reproducer may be accepted into a separately reviewed known-defect lane. Its execution status remains failed.

## Build in order

- [x] Check target, tenant, role, flags, fixture and a nearby control. Stop comparison on invalid controls or contaminated data.
- [x] Run against a known bad build where available. Otherwise use an isolated reversible simulation or contrasting input. Do not mutate a live application.
- [x] Classify bad-to-good as verified only for a comparable known baseline failing at the intended check. Both green leaves history unconfirmed. Both red needs triage. Mixed identical attempts indicate instability.
- [x] Render the source, assertion, evidence and remaining gaps. Require a review decision bound to the exact candidate and current inputs. Recheck source changes and file digests before applying.
- [x] Stage replacements and journal backups for multi-file recovery. Lock affected paths, verify the clean consumer replay, then commit the index. On interruption reconcile by digest. Preserve intervening human edits.

For [Case 5](006B-Live-analyst-evaluation.md#case-5-review-decisions), identify what each observation proves. Record direct or indirect evidence and separately mark the assertion complete, partial or unobservable. An API result can directly establish a response contract while leaving internal storage unverified. Keep the remaining gap visible.

### Ticket verdict and separate regression findings

- [x] For [Case 6](006B-Live-analyst-evaluation.md#case-6-review-decisions), when all required checks pass, an unverified optional refund produces a passing ticket with an observation. A confirmed refund regression remains failed in its own result. Recommend a separate bug with evidence locally. Never silently turn the failed check green or automatically file a tracker item.
- [x] For [incidental defects](006B-Key-review.md#3--a-failure-found-outside-the-changed-path), retain the observed result, original ticket, run and evidence reference. Recommend a separate bug for a supported failure. Do not reproduce it again or investigate its cause. Preserve the original verdict regardless of incidental severity. A blocked required check remains incomplete. Pass the finding to the [optional publication preview](013-CI-and-scaling.md#build-in-order).
- [x] If the payment issue invalidates the cancellation itself or violates an explicit obligation, evaluate that requirement directly. Preserve required evidence, cleanup and infrastructure gates.

## Grouped scenarios and captioned evidence

- [x] Preserve the pilot’s single continuous ticket recording for sequential browser runs. Show the active AC identifier and a short safe caption on screen during the relevant action and assertion. Keep captions legible without covering controls or altering application behavior. Index each assertion to the recording, attempt and start/end offsets. Link repeated ACs to every relevant range.
- [x] Evaluate per-scenario recordings as an alternative for isolated or concurrent sessions. Preserve the same on-screen captions, ticket index and timeline links. Label gaps and session changes accurately. Verify that the reviewer can locate individual assertions after cleanup. Apply the video integrity and privacy checks below to both formats.
- [x] Derive verdicts from executed checks. A video documents a result but cannot substitute for an assertion. Preserve the first failure, its executable check and evidence even when later work is blocked. Distinguish failed assertions, unavailable setup and unreached steps. Record the reason and affected prerequisites for each not-tested behavior.
- [x] Require all mandatory behaviors for an AC to pass before counting it as passed. Show failed and incomplete coverage together when both occur. Continue independent scenarios. On resume, revalidate build, data and dependencies before reusing results.

## Temporary verification evidence

- [x] In 002, record every temporary browser attempt from the tested action through its observable result, including successes, failures and retries. Cover every relevant page. Use authorized synthetic data and prevent exposure of secrets. If safe capture is unavailable, report an evidence gap.
- [x] Finalize recordings before teardown. Validate attachment paths, persist the actual video outside disposable storage and verify playback and integrity before accepting the evidence. Link each video to the ticket, claim, assertion, test digest, build, project and attempt. Preserve expected and actual outcomes separately. Keep recordings private under the workspace retention policy and out of the QA repository and diagnostic exports.
- [x] An absent, empty, corrupt or mismatched recording leaves evidence incomplete. Preserve assertion failures and never convert them to passes. Test worker interruption, storage failure and retrieval after workspace cleanup. No permanent spec or publication is required.
- [x] For mixed UI and API checks retain browser video plus sanitized request evidence. For API-only checks with no browser, retain sanitized request, response and assertion evidence and explicitly mark browser video inapplicable.
- [x] On a new build, run fresh checks. Regenerate temporary checks if needed. Never transfer a prior verdict or promise replay of discarded code.

## Verification across promotions

- [x] Bind each verdict to app, target environment, deployed build and relevant service revisions. Report criteria, atomic behaviors, path-linked regressions and exploratory outcomes separately. Preserve failures alongside incomplete obligations.
- [x] On promotion, recheck the target, role, flags, fixtures and build. Reuse valid contracts, investigations and sealed tests. Refresh only affected evidence and rerun applicable checks with fresh execution data. Never copy a prior environment’s verdict.
- [x] Exercise DEV to TEST with and without optional STAGE. A previous build cannot verify the new change. Confirm an unchanged promotion needs no new analyst call. Require explicit target permissions for every run. No deployment or production action is implied.

## Automated acceptance checks

- [x] The three miniature faults fail at the expected named assertions. A deliberately weakened spec that misses one fault loses sensitivity credit.
- [x] A setup failure, wrong assertion, missing browser, lost cleanup receipt or retry-only success cannot verify a fix.
- [x] Interrupt between two file replacements and recover consistently. A late ticket edit invalidates stale approval. A known-red spec stays red on direct replay.

## Local verification

Use `@tickettest/verification` with a reviewed host. The [proof tests](../tests/engine/proof.test.ts) show the host interface, fault matrix, review decisions and recovery. Run `npm test` for offline controls and `npm run test:browser` for local Chromium, including the private recording player. No commands in this phase deploy software, call an analyst or publish results.

1. Stage with 009. Older manifests without source and assertion locations need restaging. Match the recorded candidate digest independently. Supply a [ProofPlan](../packages/contracts/src/proof.ts) in binding order with the source revision, approved AC keys and expectations, source excerpts, prerequisites and exact failure anchor. Use one role and deployment per plan. Supply the known historical deployment when available. Only the host may select a disposable simulation and restore it during cleanup.
2. Call `qualify(candidate, plan, host, store, findings)`. The host checks explicit permissions before probing the live deployment identity and nearby control for each trial. It owns isolation, dependencies, authorized data, browser sessions, cleanup and safe observations. Provision the issued data namespace and return its identity and cleanup receipt. Never grant arbitrary generated files trusted-local access. Each invocation runs the entire selected matrix afresh. For unchanged contracts reuse sealed sources across promotions. For changed requirements or discarded temporary sources, return to 009.
3. For temporary browser checks include the reviewed [page fixture](../packages/runner/fixtures/record.ts) in the consumer source map and fixture declarations. Use its test and expect exports with Playwright video set to `on`. Use only a capture-safe synthetic environment. Give the runner the third constructor argument `{ authorizedSynthetic: true, retain: bytes => store.put(bytes) }`. Supply a private `Artifacts` store outside the consumer checkout. Keep packet and attachment references together under the host retention policy. Exclude private recordings and player HTML from diagnostics. Withhold authorization if sensitive information might appear on screen.
4. Use `timeline(attempt, stepIndex, session, caption)` with the zero-based executed expectation index. Sequential actions in one test share a continuous page video. Isolated tests and other pages have separate recordings. Use `recordingIndex(packet, store)` to render a private standalone HTML player with captions above the viewport, per-session links, offsets and gaps. Captions use the player clock and leave the application untouched. The raw WebM contains only the page. Offsets approximate the recorder clock from page creation. The host must review caption safety and which pages are relevant.
5. For mixed checks include sanitized request and response details with the clips. The supported standalone request form uses the request fixture and a relative read such as `expect((await request.get('/books')).status()).toBe(200)`. Record the method, route, status and safe response summary with video set to `inapplicable`. Characterize each observation separately. Leave unobservable storage claims open. Pass incidental evidence and optional results as findings. Required obligations belong in the approved contract.
6. Inspect `review(packet)` and the retained evidence. Bind the reviewer decision to the candidate digest, source revision and returned packet reference digest. Call `promote(job, candidate, store, ref, decision, host)` with the original source snapshot. The host reads current permissions, deployment and ticket revision on demand, then replays the clean permanent consumer in isolation with fresh data and controls. Known defects need an owner, issue, review date and exact failure signature. Temporary-only decisions leave the suite untouched.
7. The suite lock and per-ticket index live under `.tickettest/promotion`. The filesystem must support local SQLite locks and same-volume hard links. After interruption call `await recover(root)`. It rolls back uncommitted replacements and keeps committed files. Inspect returned conflicts and the preserved `conflict-*` backups before a new review. A changed ticket, missing evidence or new build requires fresh verification.

## Definition of done

Every accepted ticket has retained execution evidence, an explicit verdict and a review tied to the exact checks. No unfinished ticket counts as covered. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Automatic baseline replacement, auto-closing issues and unattended acceptance of changed behavior.

Next in sequence · [010A Verification pilot](010A-Verification-pilot.md)
