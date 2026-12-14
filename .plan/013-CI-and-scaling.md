# 013 · CI and scaling

Run deterministic suites in CI, scale within available test data and isolate optional tracker publication from ordinary test runs.

**Requires** [012 Developer experience](012-Developer-experience.md)

Read [the design](04-delivery.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/ci/src/manifest.ts` — Pinned selection, matrix and deterministic shard assignment.
- `packages/ci/src/queue.ts` — Concurrency limits, cancellation and lease ownership.
- `packages/ci/src/merge.ts` — Exact inventory reconciliation and verdict aggregation.
- `packages/ci/src/publish.ts` — Explicit destination, sanitized preview and delivery receipts.
- `examples/ci/github-actions.yml` — GitHub reusable workflow example.
- `examples/ci/azure-pipelines.yml` — Azure Pipelines template using the same Node entry points.
- `tests/engine/ci.test.ts` — Shard and publication recovery simulations.

## Decisions and interface

Bind each manifest, shard and report to the selected team and app. Reject results from another app even when test IDs match. Freeze a manifest per build with suite digest, expected test IDs, project, assignment, role slots and seed. One coordinator owns journal writes. Remote jobs exchange immutable manifests and reports. Never share the SQLite file over a network drive. Use a single-writer CI concurrency group for a shared target or an external lease provider before allowing overlapping jobs.

Keep replay, authoring and publication in separate trust contexts. Read-only replay must work during tracker or provider outages. A publish operation requires an enabled destination, explicit authorization and a delivery key derived from destination, ticket and evidence digest.

## Build in order

- [x] Create pull-request, scheduled full-suite and release examples. Verify preview identity before tests. Use fixed Node entry points and avoid OS-specific shell syntax.
- [x] Shard by historical duration with stable ID tie-breaking. Limit concurrency by account availability, target capacity and project policy. Reserve unique data namespaces.
- [x] Upload per-shard reports and restricted evidence references. Reject missing, duplicated, stale or conflicting attempts. Reconcile cancelled leases before reassigning work.
- [x] Compare full-run failures to impacted selection. Track misses and expand uncertain mappings. Keep the known-defect lane visible outside the clean gate.
- [x] Add preview-first publish using a separate scoped connection. Record delivery intent before sending. After a lost response, reconcile by marker or stop for a decision before resending.

- [x] Include [incidental findings](010-Verification.md#ticket-verdict-and-separate-regression-findings) in the ADO comment preview on the originating ticket. Separate the ticket verdict from recommended next actions. Link the captured evidence by an authorized artifact reference and include the original run ID. Avoid local paths and sensitive data. Test that publication creates no new bug and retries do not duplicate the comment.

## Automated acceptance checks

- [x] Shuffle shard completion order and compare with an unsharded result. Drop, duplicate and corrupt reports. No incomplete manifest passes.
- [x] Simulate fewer accounts than workers and a cancelled shard. Verify no account overlaps or orphaned fixture records.
- [x] Use mock endpoints to prove default runs send nothing. A timeout after delivery cannot cause a duplicate. Untrusted PR jobs receive no publication or authoring credentials.

## Definition of done

Both CI templates run the same deterministic suite and aggregate identical verdicts. A failed or cancelled worker cannot manufacture a green build. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — A hosted scheduling service, shared network SQLite and automatic issue closure.

Next in sequence · [014 Hardening](014-Hardening.md)

## Local verification and integration limits

See the [CI setup and host contract](../examples/ci/README.md) and [recovery simulations](../tests/engine/ci.test.ts). The browser check runs each template's full replay command locally and compares both first attempts. The templates use a single coordinator with local Playwright workers. The miniature has one unnamed project, two read-only specs and no duration history. The simulations supply duration, failure, cancellation, account and comment fixtures. A separate trusted host must supply a durable proof store, artifact access checks and the scoped ADO comment connection. Hosted workflow behavior, remote fixture cleanup and live publication remain unverified.
