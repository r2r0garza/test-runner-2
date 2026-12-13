# 012 · Developer experience

Give a developer a single understandable route from a ticket URL to a reviewed diff, with the same operations available in CI.

**Requires** [010 Verification](010-Verification.md), [011 Maintenance](011-Maintenance.md)

Read [the design](04-delivery.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/cli/src/commands.ts` — Command registration, argument parsing and dependency wiring.
- `packages/cli/src/output.ts` — Stable JSON, terminal output and exit mapping.
- `packages/cli/src/review.ts` — Claim-level review, correction and resume flow.
- `packages/report/src/html.ts` — Offline review report with escaped untrusted text.
- `docs/quickstart.md` — Public, authenticated, offline and existing-suite walkthroughs.
- `tests/engine/cli.test.ts` — Black-box command and output contract tests.

## Decisions and interface

Complete init, doctor, import, refresh, work, review, accept, replay, diagnose and export. Add publish only with 013. Keep domain logic outside commands. Support --json, --non-interactive and a dry run for mutating operations. Machine output is one versioned JSON result on stdout. Progress goes to stderr.

Use exit codes 0 success, 1 failed test, 2 invalid configuration, 3 blocked, 4 infrastructure and 5 unstable. Mixed-batch precedence is 2, 4, 3, 1, 5, 0. Retain per-ticket statuses. Plain Playwright retains its own exit behavior.

## Build in order

- [ ] Carry the [006A app selection](006A-Repository-intelligence.md#one-engine-for-team-orange) through every command, JSON result and resume instruction. Document registering a [per-app file](006A-Repository-intelligence.md#per-app-configuration), selecting its environment and adding a second suite to the same installation. Have doctor identify the app file and field for configuration errors without printing secrets.
- [ ] When [automatic routing](006A-Repository-intelligence.md#follow-up--automatic-application-routing) is enabled, preview the selected apps, matching rules and repository hints for each ticket. Show an explicit `--app` retry when selection is unresolved.
- [ ] Extend the early CLI without breaking replay by path. Resolve target and source explicitly. Show account, permitted actions, model visibility and expected file changes before authoring.
- [ ] Connect work to the next unresolved checkpoint. Reuse approved contracts on unchanged input. Run the [evidence search](01-intake.md#resolve-questions-without-user-input) without prompts even in interactive mode. Show the affected behavior, sources checked, remaining gap and refresh command. Continue independent items.
- [ ] Show claim-to-test links, contract and file diffs, control results, evidence strength and known defects in a local report. Escape all user content and avoid remote scripts.
- [ ] Bind accept to a specific digest. Refuse stale approvals. Keep exports sanitized and show omitted restricted evidence. Provide a separate [workplace diagnostic export](Workplace-diagnostics.md) for sharing outside the project.
- [ ] Document clean-machine setup, provider-free replay and recovery from interrupted sessions. Show the automation choice, assertion bindings and private evidence links. Include replay commands for retained tests. For temporary checks show the recording and how to request fresh verification.

- [ ] Link each AC to its assertion outcomes and exact [video ranges](010-Verification.md#grouped-scenarios-and-captioned-evidence). Show not-tested reasons and remaining prerequisites. Distinguish an actual failed assertion from later checks that never ran.

## Automated acceptance checks

- [ ] Run a synthetic ticket end to end from a path with spaces. Parse stdout as JSON during an error and verify every exit code.
- [ ] A noninteractive process never prompts. Dry run produces no writes or model calls. Cancellation resumes without duplicate work.
- [ ] Render malicious markup as text. Open the exported report offline. Confirm no credential, private trace contents or unrestricted local path appears.

## Definition of done

A fresh teammate can import, review and replay a ticket using the quickstart alone. CI can distinguish every incomplete or failed outcome. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Hosted dashboard, external publishing and a separate UI-only execution path.

Next in sequence · [013 CI and scaling](013-CI-and-scaling.md)
