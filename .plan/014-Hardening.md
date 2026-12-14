# 014 · Hardening

Qualify a release against held-out tickets and failure drills. Publish exactly which environments and integrations have passed.

**Requires** [013 CI and scaling](013-CI-and-scaling.md)

Read [the design](04-delivery.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `tests/qualification/cases.json` — Sanitized scenario manifest with held-out case IDs.
- `tests/qualification/run.ts` — Portable benchmark driver and fault orchestration.
- `tests/qualification/score.ts` — Evidence-sensitive metrics with explicit denominators.
- `.github/workflows/qualification.yml` — OS, browser and provider compatibility jobs.
- `docs/compatibility.md` — Verified versions, unsupported combinations and last evidence.
- `docs/recovery.md` — Upgrade, restore, incident handling and rollback drills.
- `docs/release-checklist.md` — Release decision, exceptions and links to run manifests.

## Decisions and interface

Use a read-only site, authenticated CRUD app, multi-role workflow and localized storefront. Include both trackers, duplicate tickets, conflicting comments and known faults. Keep expected classifications and injected fault locations outside authoring inputs. Record tool versions, build identities, dataset revision and resource limits for each run.

Require fresh executed assertions and retained evidence for every completed ticket. Check temporary browser videos after cleanup and test permanent specs from a clean checkout. Publish blocked counts and age separately. Compare performance with the measured pilot before assigning latency or cost budgets. Do not claim support for an unexecuted matrix cell.

## Build in order

- [x] Exercise Windows, macOS and Linux with the declared Node version, target browsers, Unicode paths, restricted networks and missing CLIs. Verify both CLI sign-in routes and manual fallback separately.
- [x] Run crash, storage exhaustion, expired identity, prompt injection, stale approval and cleanup drills. Plant synthetic secrets and check each export boundary.
- [ ] Measure correct fault detection, claim coverage, selection misses, false alarms, instability, reviewer effort, authoring cost and p50/p95 elapsed time. Include blocked and rejected work in the report.
- [x] Rehearse migration on a copied journal, rollback to the previous release and restoration from version-controlled specs alone. Verify deterministic replay with all provider access disabled.
- [ ] Have another team onboard a new app using documented extension points. Record every core change required. Resolve release blockers and document remaining limits.

## Automated acceptance checks

- [x] The miniature detects all three named faults at the intended checkpoints. No missing required job, wrong failure or skipped case counts as proof.
- [x] A completed ticket missing required execution evidence fails qualification. A temporary browser check with playable video and valid assertion evidence can qualify without a permanent spec. A replay attempt with model access disabled makes zero model calls.
- [x] Reject release on secret leakage, uncontrolled writes, lost approved files or false green outcomes. Mark unavailable integrations unverified in the support report.

## Local evidence · 2026-12-14

See the [release record](../docs/release-checklist.md), [compatibility table](../docs/compatibility.md) and [recovery drill](../docs/recovery.md). All three macOS browser runs passed the automated checks. Replaying the retained Chromium reports with each job removed or skipped, a reused fixed run, missing playback or empty impact selection failed qualification. The prior-build rollback used 012 at `39e3392` because there is no tagged release.

The [live VM checks](../docs/compatibility.md#integrations) passed on Windows and Ubuntu at `28e202f`. Linux WebKit passed in Ubuntu 24.04.3 and remains blocked on the 26.04 VM. The [hosted matrix](../docs/compatibility.md#hosted-qualification) passed on the fix branch. Keep this phase open for integration, measured reviewer effort and authoring spend, and independent onboarding. The synthetic controls do not establish blind authoring performance.

## Definition of done

The release record includes reproducible evidence, confirmed support boundaries, unresolved limitations and a tested recovery path. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Claiming universal compatibility, optimizing for generated test count and publishing a release without authorization.

Return to the [release checklist](TRACKER.md#release-checklist).
