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

- [ ] Check target, tenant, role, flags, fixture and a nearby control. Stop comparison on invalid controls or contaminated data.
- [ ] Run against a known bad build where available. Otherwise use an isolated reversible simulation or contrasting input. Do not mutate a live application.
- [ ] Classify bad-to-good as verified only for a comparable known baseline failing at the intended check. Both green leaves history unconfirmed. Both red needs triage. Mixed identical attempts indicate instability.
- [ ] Render the source, assertion, evidence and remaining gaps. Require a review decision bound to the exact candidate and current inputs. Recheck source changes and file digests before applying.
- [ ] Stage replacements and journal backups for multi-file recovery. Lock affected paths, verify the clean consumer replay, then commit the index. On interruption reconcile by digest. Preserve intervening human edits.

For [Case 5](006B-Live-analyst-evaluation.md#case-5-review-decisions), identify what each observation proves. Record direct or indirect evidence and separately mark the assertion complete, partial or unobservable. An API result can directly establish a response contract while leaving internal storage unverified. Keep the remaining gap visible.

### Ticket verdict and separate regression findings

- [ ] For [Case 6](006B-Live-analyst-evaluation.md#case-6-review-decisions), when all required checks pass, an unverified optional refund produces a passing ticket with an observation. A confirmed refund regression remains failed in its own result. Recommend a separate bug with evidence locally. Never silently turn the failed check green or automatically file a tracker item.
- [ ] For [incidental defects](006B-Key-review.md#3--a-failure-found-outside-the-changed-path), retain the observed result, original ticket, run and evidence reference. Recommend a separate bug for a supported failure. Do not reproduce it again or investigate its cause. Preserve the original verdict regardless of incidental severity. A blocked required check remains incomplete. Pass the finding to the [optional publication preview](013-CI-and-scaling.md#build-in-order).
- [ ] If the payment issue invalidates the cancellation itself or violates an explicit obligation, evaluate that requirement directly. Preserve required evidence, cleanup and infrastructure gates.

## Grouped scenarios and captioned evidence

- [ ] Preserve the pilot’s single continuous ticket recording for sequential browser runs. Show the active AC identifier and a short safe caption on screen during the relevant action and assertion. Keep captions legible without covering controls or altering application behavior. Index each assertion to the recording, attempt and start/end offsets. Link repeated ACs to every relevant range.
- [ ] Evaluate per-scenario recordings as an alternative for isolated or concurrent sessions. Preserve the same on-screen captions, ticket index and timeline links. Label gaps and session changes accurately. Verify that the reviewer can locate individual assertions after cleanup. Apply the video integrity and privacy checks below to both formats.
- [ ] Derive verdicts from executed checks. A video documents a result but cannot substitute for an assertion. Preserve the first failure, its executable check and evidence even when later work is blocked. Distinguish failed assertions, unavailable setup and unreached steps. Record the reason and affected prerequisites for each not-tested behavior.
- [ ] Require all mandatory behaviors for an AC to pass before counting it as passed. Show failed and incomplete coverage together when both occur. Continue independent scenarios. On resume, revalidate build, data and dependencies before reusing results.

## Temporary verification evidence

- [ ] In 002, record every temporary browser attempt from the tested action through its observable result, including successes, failures and retries. Cover every relevant page. Use authorized synthetic data and prevent exposure of secrets. If safe capture is unavailable, report an evidence gap.
- [ ] Finalize recordings before teardown. Validate attachment paths, persist the actual video outside disposable storage and verify playback and integrity before accepting the evidence. Link each video to the ticket, claim, assertion, test digest, build, project and attempt. Preserve expected and actual outcomes separately. Keep recordings private under the workspace retention policy and out of the QA repository and diagnostic exports.
- [ ] An absent, empty, corrupt or mismatched recording leaves evidence incomplete. Preserve assertion failures and never convert them to passes. Test worker interruption, storage failure and retrieval after workspace cleanup. No permanent spec or publication is required.
- [ ] For mixed UI and API checks retain browser video plus sanitized request evidence. For API-only checks with no browser, retain sanitized request, response and assertion evidence and explicitly mark browser video inapplicable.
- [ ] On a new build, run fresh checks. Regenerate temporary checks if needed. Never transfer a prior verdict or promise replay of discarded code.

## Verification across promotions

- [ ] Bind each verdict to app, target environment, deployed build and relevant service revisions. Report criteria, atomic behaviors, path-linked regressions and exploratory outcomes separately. Preserve failures alongside incomplete obligations.
- [ ] On promotion, recheck the target, role, flags, fixtures and build. Reuse valid contracts, investigations and sealed tests. Refresh only affected evidence and rerun applicable checks with fresh execution data. Never copy a prior environment’s verdict.
- [ ] Exercise DEV to TEST with and without optional STAGE. A previous build cannot verify the new change. Confirm an unchanged promotion needs no new analyst call. Require explicit target permissions for every run. No deployment or production action is implied.

## Automated acceptance checks

- [ ] The three miniature faults fail at the expected named assertions. A deliberately weakened spec that misses one fault loses sensitivity credit.
- [ ] A setup failure, wrong assertion, missing browser, lost cleanup receipt or retry-only success cannot verify a fix.
- [ ] Interrupt between two file replacements and recover consistently. A late ticket edit invalidates stale approval. A known-red spec stays red on direct replay.

## Definition of done

Every accepted ticket has retained execution evidence, an explicit verdict and a review tied to the exact checks. No unfinished ticket counts as covered. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Automatic baseline replacement, auto-closing issues and unattended acceptance of changed behavior.

Next in sequence · [011 Maintenance](011-Maintenance.md)
