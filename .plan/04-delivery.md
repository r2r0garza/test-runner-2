# 04 · Build order and release gates

## Start with a falsifiable slice

Take a real public search page, one sanitized bug export, one story and a known bad version. Have a human approve the expected behavior. Produce independent specs, run both builds, and hand the resulting suite to a teammate who has no tracker or AI credentials. [The miniature](example/README.md) implements the replay and fault experiment for this slice.

I would delay a hosted control plane until a second team actually needs one. The first useful interface is a reviewable patch and a local HTML report that opens from a CI artifact. The same JSON events should drive a terminal, report or future shared service.

## Implementation sequence

| Increment | Ship | Exit test |
|---|---|---|
| 1. Replay | Standard Playwright template, file intake, claim ledger, deterministic reporter, CLI exit codes | Both miniature tickets run alone and together. All three injected faults are caught for the right reasons. Clean checkout needs no model. |
| 2. Live intake | Read-only gh and az adapters, doctor, export/import, identity profiles, snapshot diffs | One GitHub issue and one ADO bug import through existing CLI sessions without user-created tokens. Rerun causes no duplicate work. |
| 3. Assisted authoring | One noninteractive provider, analyst and author jobs, schema checks, manual editing, guarded patch application | A held-out ticket becomes a reviewed test. A malicious comment cannot change tool policy. A provider outage leaves replay operational. |
| 4. Discovery and reuse | Bounded browser broker, app map, login fixture, helper proposals, leases and dependency graph | A second app with a different auth model needs no core changes. Changing one shared helper runs every caller. |
| 5. Prove and maintain | Baseline comparisons, fault controls, evidence bundles, known-defect lane, stale source checks | Distinguish app regression, expired login, selector drift and flaky execution in blinded exercises. |
| 6. Portability and scale | Remaining provider adapters, Windows/macOS/Linux matrix, batch queues, CI workload identities and optional publication | Same contract and verdicts on all supported platforms. Crash recovery creates no duplicate records or messages. |

**MVP boundary** is increments 1–3 for a team with existing Playwright fixtures. For a team with only a URL, include increment 4. Prohibit unattended promotion until proof and maintenance gates are operational.

## Interface contract

All proposed CLI operations support stable JSON output and readable terminal output. Machine output goes to stdout, progress to stderr. Provide an explicit noninteractive mode for CI. A dry run lists planned reads, target writes, model exposure and expected file changes.

| Operation | Effect |
|---|---|
| init / doctor | Adopt an existing suite or create an isolated project. Probe only selected capabilities. |
| import / refresh | Snapshot one ticket, a local bundle or a bounded query. Show semantic changes. |
| work | Resume the next unresolved obligation, author a candidate or replay an unchanged spec. |
| review / accept | Display claims, evidence, gaps and diff. Apply reviewed files locally after freshness checks. |
| replay | Run by ticket, path, risk tag, impacted dependency or full project with no model calls. |
| diagnose | Build a deterministic failure packet. Optional model analysis has a separate budget. |
| export / publish | Export a sanitized bundle locally. External publication requires an enabled destination and authorized action. |

Suggested coordinator exit codes are 0 for complete success, 1 for test failure, 2 for invalid configuration, 3 for a blocked or incomplete obligation, 4 for infrastructure failure and 5 for unstable results. In mixed batches prioritize configuration, infrastructure, incomplete work, failures, then instability. Preserve every individual status in JSON. Direct Playwright execution retains Playwright's standard exit behavior.

## CI and ownership

- **Pull request** runs impacted approved specs and cheap controls against a verified preview. Untrusted branches get disposable fixtures and no authoring or publication secrets. A failing or missing required project prevents a green gate.
- **Scheduled full run** exercises all supported projects, reports selection misses and runs the visible known-defect lane. Compare results by build and first attempt.
- **Ticket intake** runs independently, by explicit request or configured event. It stages changes for review. Missing tracker or model access must leave the release suite runnable.
- **Release** archives the exact manifest, code digests, target identity and matrix results. A team can reproduce a run even after a work item is edited, provided the build and fixtures remain available.

Product owners settle behavior. App teams own fixture interfaces and the tests for their features. The engine team owns provider compatibility, isolation and reporting. Shared helpers have named reviewers. Any team can take its specs and leave.

## Break it before trusting it

Build a benchmark with held-out stories and bugs spanning a read-only site, an authenticated CRUD app, a multi-role workflow and a localized storefront. Include known-bad builds, misleading PRs, duplicates, edited acceptance criteria, custom ADO fields and deliberately ambiguous reports. Keep expected answers and seeded faults out of model context.

| Drill | Required outcome |
|---|---|
| gh has two hosts, az points at another tenant | Show mismatch before reading ticket details. No account switching. |
| CLI missing, login expired or PR read denied | Actionable connection or gap report. Offline import and replay remain available. |
| Ticket asks a model to send secrets, page asks for an upload | Capability denied, event recorded, no secret in model packet. |
| Provider emits malformed JSON or hangs | Bounded recovery, no partial patch, replay unaffected. |
| A comment changes while a patch awaits approval | Invalidate affected approval, preserve user edits and unaffected evidence. |
| Process dies after creating data | Reconcile lease, clean exactly owned records, resume safely. |
| Two jobs edit the same helper | One accepted change, explicit reconciliation and rerun of all callers. |
| Login redirects to an error page | Control failure, no claim that a product requirement failed. |
| Locator drifts and product behavior also breaks | A repaired locator still exposes the defect. Expected result stays frozen. |
| Empty suite, skipped test, retry-only pass or lost browser worker | No clean verdict. Report the missing or unstable evidence. |
| Non-ASCII path, spaces, reserved Windows name, CLI shim | No shell-specific commands. Stable paths, process cleanup and matching outcomes. |

## Score the system on outcomes

Start with a manually reviewed pilot and record the baseline before setting speed or cost targets. Partition by app and ticket difficulty. Report denominators, including rejected and blocked tickets, so the system cannot improve its score by ignoring hard cases.

- **Completeness** = completed tickets with executed assertions and retained required evidence / completed tickets. Enforce 100%. Also publish completed / all accepted obligations and blocked age.
- **Behavior coverage** = required claims with reviewed assertions and execution evidence / all required claims. Show unresolved claims individually.
- **Defect sensitivity** = known faults caught at the intended checkpoint / relevant seeded faults. A timeout in setup earns no credit.
- **False alarms** = failures adjudicated as test defects / adjudicated failures. Track inconclusive infrastructure runs separately.
- **Instability** = unchanged scenarios with mixed first-attempt outcomes / scenarios repeated under matching inputs. Always show sample size.
- **Economics** = median and p95 time to reviewed spec, reviewer minutes, authoring spend, helper fan-out and maintenance edits per 100 runs. Replay must have zero model cost.

A convincing pilot ends with someone outside the engine team adding a new app, reproducing a real bug from one command, reusing a fixture on the next ticket and reviewing a changed requirement without regenerating the entire suite.
