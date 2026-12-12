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

## Automated acceptance checks

- [ ] The three miniature faults fail at the expected named assertions. A deliberately weakened spec that misses one fault loses sensitivity credit.
- [ ] A setup failure, wrong assertion, missing browser, lost cleanup receipt or retry-only success cannot verify a fix.
- [ ] Interrupt between two file replacements and recover consistently. A late ticket edit invalidates stale approval. A known-red spec stays red on direct replay.

## Definition of done

Every accepted ticket has standalone replay evidence, an explicit verdict and a review tied to the exact files. No unfinished ticket counts as covered. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Automatic baseline replacement, auto-closing issues and unattended acceptance of changed behavior.

Next in sequence · [011 Maintenance](011-Maintenance.md)
