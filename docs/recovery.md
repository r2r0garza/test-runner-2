# Upgrade and recovery

## Before upgrading

1. Pause intake, workers and publication. Record the old commit, lockfile, configuration, build and pending operation IDs. Stop writers before copying SQLite files.
2. Preserve a restricted copy of the whole workspace, including `.tickettest`, blobs, approved tests, fixtures, uncommitted edits and any SQLite sidecars. Check hashes and keep this copy immutable. A journal backup alone cannot restore evidence.
3. Install from the candidate lockfile with `npm ci` in a separate checkout. Run `npm run build`. Open a **working copy** with `new Journal(root)` from `@tickettest/core`. Opening an older database creates a versioned backup beside it and applies migrations in a transaction. Close it before inspecting the result.
4. Verify `PRAGMA integrity_check`, schema version, obligations, decisions, checkpoints and referenced blobs. Compare the approved file hashes. Run the checks below before switching workers. Reject a newer schema or missing evidence.

## Incident response

Keep publication off. Preserve the first failure and quarantine affected identities and outputs. If secrets escaped, restrict access to exports, revoke the affected credentials through the owner and complete an exposure review before resuming. Keep raw reports, traces and videos private.

- After a crash, stop the old worker and let its lease expire. Reconcile each operation by stable ID against the target. Resume only with a confirmed receipt. Never repeat an ambiguous write or delete records without ownership proof.
- On storage exhaustion, restore free space first. Verify the previous checkpoint and blob hashes. Restore damaged blobs from the matching backup. Collect only expired orphans.
- For stale approval or changed files, preserve both versions, refresh the ticket and review the affected claims again. For expired identity, reauthenticate outside the engine and recheck the principal, tenant, role and build before permitting writes.
- For lost tests, skipped jobs, failed cleanup or missing video, withhold release. Reproduce from a clean copy. Keep the original evidence and attach the new run separately.

## Rollback and practice

Stop the candidate. Restore the pre-upgrade workspace into a new directory, install the previous revision with its own lockfile, verify hashes and reopen the restored journal using the old engine. Check integrity and operation receipts again before resuming one writer. Retain the failed copy for investigation.

Run `npm run build` and `node --test tests/dist/engine/qualification.test.js tests/dist/engine/recovery.test.js`. The [migration drill](../tests/engine/qualification.test.ts) seeds schema 1, upgrades a copy to 2 and reopens the automatic backup read-only. The [recovery suite](../tests/engine/recovery.test.ts) interrupts checkpoints and forces SQLite capacity failures.

On 2026-12-14 the local rollback exercise rebuilt the core from `39e3392` with its offline lockfile, created a synthetic obligation, changed the owner on an upgrade copy with the current core and reopened a separate restored copy with the earlier core. Both builds use schema 2. The original and restored journal SHA-256 was `2fe956f57e8d6be0ead19fc02ea560d0b5be6cf7bb0668833f5714d55f734138`. See [local checksums](../.tickettest/qualification/rollback-BA7ZEy/rollback.sha256). No tagged previous release was available.

## Specs-only restore

From a clean checkout enter `.plan/example`, run `npm ci`, `node node_modules/@playwright/test/cli.js install chromium` and `npm test`. Only the committed suite, its fixtures, config and dependencies are required. The [benchmark](../tests/qualification/run.ts) restores the same files directly from Git into a fresh Unicode path, selects the browser, installs offline and runs plain Playwright before engine replay. This recovers executable tests. Journal history, approvals and temporary media require the backup.
