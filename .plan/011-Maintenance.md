# 011 · Maintenance

Keep approved specs useful across releases. Preserve first-failure evidence and route repairs through the same checks as new work.

**Requires** [008 Helper workshop](008-Helper-workshop.md), [010A Verification pilot](010A-Verification-pilot.md)

Read [the design](03-suite.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/maintenance.ts` — FailureGroup, RepairProposal and KnownDefect.
- `packages/maintenance/src/impact.ts` — Changed-file and requirement impact analysis.
- `packages/maintenance/src/diagnose.ts` — First-failure comparison and optional model job.
- `packages/maintenance/src/known.ts` — Owner, expiry and assertion signature management.
- `packages/maintenance/src/repair.ts` — Single helper locator change, identity check and fresh proof.
- `tests/engine/maintenance.test.ts` — Drift, regression, instability and exception expiry cases.

## Decisions and interface

A failure signature includes stable claim ID, project, first failed checkpoint and normalized error category. Keep raw evidence restricted. A known defect also needs a ticket, owner, review date and explicit scope. Store the declaration in testing/known-defects.json outside executable code.

Repairs are new proposals based on the approved contract. A model can rank hypotheses and suggest a discriminating experiment. Only fresh execution and review can resolve the incident.

## Build in order

- [x] Select callers using the reverse dependency graph and claim bindings. For ticket verification, include all ticket obligations plus regressions with an evidenced path to the change. Record uncertain impact as a gap. Keep broad maintenance sweeps separate. Record why every test was selected.
- [x] Compare first failure with the last comparable success. Group common prerequisites while retaining individual ticket outcomes. Separate data, environment, test drift and possible product defects.
- [x] Build a sanitized failure packet with a replay command, expected and observed results, relevant changes and controlled evidence links. Keep diagnosis optional.
- [x] Allow one bounded repair proposal against frozen expectations. Revalidate element identity and run affected callers through 009 and 010. Route behavior changes to 006.
- [x] Flag unexpected passes, expired exceptions and new failure signatures for triage. Preserve the original failed attempt after any successful rerun.

- [x] For [stale-test candidates](006B-Live-analyst-evaluation.md#case-7-review-decisions), show the old assertion, current behavior and evidence of the requirement change. Propose replacement or retirement only after establishing applicability. Preserve original failure evidence and require review. Never rewrite an expectation solely to match the current build.

## Automated acceptance checks

- [x] A changed selector plus a genuine product regression still exposes the regression after locator repair.
- [x] A shared login failure groups related cases without labeling every feature broken. A repeated first-attempt mismatch is unstable.
- [x] A matching known failure stays visible. A changed signature, expired exception or unexpected pass triggers review. Unknown dependency changes can widen a maintenance sweep. A ticket run preserves full ticket scope and excludes unrelated features.

## Local maintenance

Use [the engine tests](../tests/engine/maintenance.test.ts) as the host example for `@tickettest/maintenance`.

- Pass the full project inventory and reviewed fixture edges to `impact`. Include every ticket claim ID in the fourth argument. Omit it for a maintenance sweep. Selection operates at spec-file granularity. Preserve gaps alongside selected paths.
- Use `anchorAttempts` for the promised assertion in a stored 010 packet. For other checkpoints the host supplies a normalized `MaintenanceAttempt` with a private artifact reference. Supply concise, credential-free observations and change descriptions. Keep traces, raw errors and screenshots in the restricted store.
- Call `diagnose(store, attempts, history)` with first attempts ordered oldest first and prior releases separate. Retain returned group references and their evidence in the host retention policy. Replay arguments assume a reviewed local suite, the installed CLI and the recorded deployment and fixture already configured. Temporary checks require a new verification run. Only request `hypotheses` with an authorized broker.
- Keep reviewed declarations in [testing/known-defects.json](../testing/known-defects.json) as an array of [KnownDefect](../packages/contracts/src/maintenance.ts) records. Run `triage` on each attempt. A match remains failed. The review date is inclusive in UTC.
- For a unique exact role locator in a TypeScript helper, pass the approved job and proof plan to `repair`. The host must confirm the same element for each project. The exclusive record under `.tickettest/repairs` consumes one proposal per original evidence digest even when identity validation fails. All affected callers must fit the reviewed plan. Keep the incident open through review and the existing 010 promotion checks.
- Pass independently established requirement evidence and its applicable deployment to `staleTest`. A replacement or retirement goes to 006 for review. No expectation is edited.

## Definition of done

Each incident has reproducible evidence and a next experiment, with no silent muting, expectation changes or loss of failure history. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Autonomous merging, hidden retries and automatic acceptance of changed screenshots.

Next in sequence · [012 Developer experience](012-Developer-experience.md)
