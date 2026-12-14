# 011 · Maintenance

Keep approved specs useful across releases. Preserve first-failure evidence and route repairs through the same checks as new work.

**Requires** [008 Helper workshop](008-Helper-workshop.md), [010A Verification pilot](010A-Verification-pilot.md)

Read [the design](03-suite.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/maintenance.ts` — FailureGroup, RepairProposal and KnownDefect.
- `packages/maintenance/src/impact.ts` — Changed-file and requirement impact analysis.
- `packages/maintenance/src/diagnose.ts` — First-failure comparison and optional model job.
- `packages/maintenance/src/known.ts` — Owner, expiry and assertion signature management.
- `tests/engine/maintenance.test.ts` — Drift, regression, instability and exception expiry cases.

## Decisions and interface

A failure signature includes stable claim ID, project, first failed checkpoint and normalized error category. Keep raw evidence restricted. A known defect also needs a ticket, owner, review date and explicit scope. Store the declaration in testing/known-defects.json outside executable code.

Repairs are new proposals based on the approved contract. A model can rank hypotheses and suggest a discriminating experiment. Only fresh execution and review can resolve the incident.

## Build in order

- [ ] Select callers using the reverse dependency graph and claim bindings. For ticket verification, include all ticket obligations plus regressions with an evidenced path to the change. Record uncertain impact as a gap. Keep broad maintenance sweeps separate. Record why every test was selected.
- [ ] Compare first failure with the last comparable success. Group common prerequisites while retaining individual ticket outcomes. Separate data, environment, test drift and possible product defects.
- [ ] Build a sanitized failure packet with a replay command, expected and observed results, relevant changes and controlled evidence links. Keep diagnosis optional.
- [ ] Allow one bounded repair proposal against frozen expectations. Revalidate element identity and run affected callers through 009 and 010. Route behavior changes to 006.
- [ ] Flag unexpected passes, expired exceptions and new failure signatures for triage. Preserve the original failed attempt after any successful rerun.

- [ ] For [stale-test candidates](006B-Live-analyst-evaluation.md#case-7-review-decisions), show the old assertion, current behavior and evidence of the requirement change. Propose replacement or retirement only after establishing applicability. Preserve original failure evidence and require review. Never rewrite an expectation solely to match the current build.

## Automated acceptance checks

- [ ] A changed selector plus a genuine product regression still exposes the regression after locator repair.
- [ ] A shared login failure groups related cases without labeling every feature broken. A repeated first-attempt mismatch is unstable.
- [ ] A matching known failure stays visible. A changed signature, expired exception or unexpected pass triggers review. Unknown dependency changes can widen a maintenance sweep. A ticket run preserves full ticket scope and excludes unrelated features.

## Definition of done

Each incident has reproducible evidence and a next experiment, with no silent muting, expectation changes or loss of failure history. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Autonomous merging, hidden retries and automatic acceptance of changed screenshots.

Next in sequence · [012 Developer experience](012-Developer-experience.md)
