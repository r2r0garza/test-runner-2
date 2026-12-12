# 004 · Ticket providers

Resolve an ADO work item, GitHub issue or local export into a reproducible evidence snapshot using the developer’s existing identity.

**Requires** [001 Core engine](001-Core-engine.md), [003 Application profiles](003-Application-profiles.md)

Read [the design](01-intake.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/tracker.ts` — Tracker, TicketRef, Snapshot, Evidence and Gap schemas.
- `packages/trackers/src/identity.ts` — Explicit profile, CLI account and workload identity selection.
- `packages/trackers/src/ado.ts` — Azure DevOps work items, revisions, relations, comments and PRs.
- `packages/trackers/src/github.ts` — Issues, timeline, comments, labels, linked PRs and reviews.
- `packages/trackers/src/file.ts` — Sanitized offline import and export.
- `tests/engine/trackers.test.ts` — Recorded transport fixtures and identity mismatch tests.

## Decisions and interface

Implement probe(profile), resolve(input) and capture(ref, previous?). Use stable provider and resource IDs with host and collection or repository scope. Preserve display aliases separately. A snapshot contains normalized fields, provider-specific data, evidence anchors, revision digest, capture time and explicit gaps.

Local defaults are gh for GitHub and az for Azure DevOps. Use the account checks and credential handling in the intake design. Support explicit workload identities and scoped tokens. Never switch accounts silently. Keep tracker, application and model authentication separate.

## Build in order

- [ ] Implement file import first. Validate source and digest. Register one obligation per resolved ID and freeze batch membership before authoring.
- [ ] Add doctor probes for selected host, tenant, principal and resource. Offer gh auth login or az login when applicable. Keep interactive sign-in out of CI.
- [ ] Implement paginated fetches, process-specific AC mappings and bounded PR enrichment. Preserve conflicting comments, author IDs, state, tags, linked builds and missing permissions.
- [ ] Normalize markup and timestamps, sanitize before storage and fingerprint meaningful content. Keep cursors for throttled requests and record truncation.
- [ ] Add import and refresh commands. Diff edited comments, deleted evidence and changed PR heads. Route access loss separately from intentional deletion.

## Automated acceptance checks

- [ ] Replay recorded responses for both trackers with multiple pages, partial PR access, 429 recovery and custom fields. Round-trip the sanitized export offline.
- [ ] Same issue number across hosts creates distinct paths. A moved repository retains its identity. An unchanged refresh creates no new obligation.
- [ ] With opted-in test accounts, import one issue using gh and one item using az without a manually supplied token. Verify a wrong account stops before reading content.

## Definition of done

File, gh and az intake produce comparable snapshots with traceable evidence. Log live integration results separately from fixture results. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — External publication, tracker state changes and deciding which requirement is correct.

Next in sequence · [005 AI providers](005-AI-providers.md)
