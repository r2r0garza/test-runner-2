# 001 · Core engine

Make work resumable after a crash without replaying side effects or losing evidence.

**Requires** [000 Foundation](000-Foundation.md)

Read [the design](02-engine.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/job.ts` — Stage, event, lease, checkpoint and result schemas.
- `packages/core/src/migrations/001.sql` — Journal tables, indexes and uniqueness constraints.
- `packages/core/src/journal.ts` — Transactions, migration checks and lease fencing.
- `packages/core/src/artifacts.ts` — Private digest-addressed storage and retention.
- `packages/core/src/coordinator.ts` — Stage dispatch, cancellation, recovery and invalidation.
- `tests/engine/recovery.test.ts` — Fake clock, crash injection and contention scenarios.

## Decisions and interface

Use one local SQLite database per workspace under .tickettest. jobs reference the current stage and input digest. attempts record the worker, fencing counter and expiry. events are append-only. Link immutable outputs by SHA-256. Keep verdict, authoring status and publication status independent.

Implement register → capture → interpret → discover → author → check → prove → review → promote as handlers accepting a context and returning a validated checkpoint or a typed stop. Store an obligation for each canonical ticket. A handler that isn't installed reports unsupported capability. Never silently advance past it.

## Build in order

- [x] Create migrations and a startup version check. Back up before upgrades and refuse newer schemas. Add unique keys for canonical tickets, obligation paths and stage attempts.
- [x] Write artifacts through a temporary file and verify the digest before committing references. Retain referenced blobs and collect expired orphans.
- [x] Acquire a lease transactionally. Increment its fencing counter on reassignment. Validate the counter and input digest again when committing outputs.
- [x] Map source, contract, helper, config and target input changes to the earliest invalid stage. Preserve manual decisions unless their cited claim changes.
- [x] On restart, reconcile unfinished data operations by operation ID. If the outcome is unknown, suspend for reconciliation. Never replay a write on assumption.

## Automated acceptance checks

- [x] Kill a worker before and after each checkpoint commit. Resume to one committed result per input.
- [x] Race two workers, expire the first lease and reject its late result. Verify distinct tickets can progress.
- [x] Corrupt a referenced blob and simulate full storage. Report incomplete work and preserve the previous good checkpoint.

## Definition of done

A simulated ticket travels through fake handlers, survives interruption and retains a complete event history with no duplicate side effect. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Distributed coordination, real provider calls and running browser code.

Next in sequence · [002 Playwright runtime](002-Playwright-runtime.md)

## Ticket intake integration

Phase 004 adds [migration 002](../packages/core/src/migrations/002.sql) for batch membership and capture history. Use `Coordinator.registerInTransaction` inside a synchronous journal transaction when registering a batch with its captures. Individual registrations continue to use `register`. See [local intake](004-Ticket-providers.md#local-intake).
