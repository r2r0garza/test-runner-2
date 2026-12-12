# Implementation tracker

**Next action** — Start [006 Ticket intelligence](006-Ticket-intelligence.md) with manual or recorded proposals. See [local onboarding](003-Application-profiles.md#local-onboarding) for target setup.

Use the numbered plans for execution order. The [architecture](README.md) explains the design and the [delivery outline](04-delivery.md) groups capabilities into broader releases. The phase numbers below take precedence for scheduling.

## Execution order

| Plan | Requires | Status | Exit evidence |
|---|---|---|---|
| [000 Foundation](000-Foundation.md) | — | Done | The workspace builds, the CLI reports its version and every later package can reuse the same contracts and portable launcher. |
| [001 Core engine](001-Core-engine.md) | 000 | Done | A simulated ticket travels through fake handlers, survives interruption and retains a complete event history with no duplicate side effect. |
| [002 Playwright runtime](002-Playwright-runtime.md) | 000, 001 | Done | The CLI and plain Playwright agree on the miniature. Every attempted project has either complete evidence or an explicit infrastructure error. |
| [003 Application profiles](003-Application-profiles.md) | 002 | Done | Cookie and local storage apps passed Chromium replay on macOS, Windows and Linux. Unconfirmed deletion kept a passing attempt incomplete until explicit cleanup. |
| [004 Ticket providers](004-Ticket-providers.md) | 001, 003 | Done | Offline round trips and live gh and az imports passed. All three Azure DevOps URL forms resolved to one obligation. |
| [005 AI providers](005-AI-providers.md) | 001, 003 | Done | Manual review, fresh-session replay and all three live CLI proposals passed on macOS using existing sign-ins. No API keys or CLI version pins required. |
| [006 Ticket intelligence](006-Ticket-intelligence.md) | 004, 005 | Ready | Each required claim is either approved with evidence and a planned assertion or visibly blocked with a specific question. |
| [007 Application discovery](007-Application-discovery.md) | 003, 005, 006 | Planned | The author receives a reproducible journey with scoped locators and evidence, or a precise missing capability for each planned action. |
| [008 Helper workshop](008-Helper-workshop.md) | 007 | Planned | The catalog can explain a reuse decision, stage a missing capability and identify every caller that must be rechecked. |
| [009 Spec generation](009-Spec-generation.md) | 006, 007, 008 | Planned | Each eligible ticket has a sealed candidate that collects, runs independently and maps all required claims. Blocked obligations are counted separately. |
| [010 Verification](010-Verification.md) | 002, 009 | Planned | Every accepted ticket has standalone replay evidence, an explicit verdict and a review tied to the exact files. No unfinished ticket counts as covered. |
| [011 Maintenance](011-Maintenance.md) | 008, 010 | Planned | Each incident has reproducible evidence and a next experiment, with no silent muting, expectation changes or loss of failure history. |
| [012 Developer experience](012-Developer-experience.md) | 010, 011 | Planned | A fresh teammate can import, review and replay a ticket using the quickstart alone. CI can distinguish every incomplete or failed outcome. |
| [013 CI and scaling](013-CI-and-scaling.md) | 012 | Planned | Both CI templates run the same deterministic suite and aggregate identical verdicts. A failed or cancelled worker cannot manufacture a green build. |
| [014 Hardening](014-Hardening.md) | 013 | Planned | The release record includes reproducible evidence, confirmed support boundaries, unresolved limitations and a tested recovery path. |

Follow numeric order for a single implementer. After 003, 004 and 005 can proceed independently. Both must finish before 006. The prerequisites identify direct inputs. Earlier phases also supply their transitive dependencies.

## Useful stopping points

- **002** — Prove the runner against known good and broken fixtures without credentials.
- **006** — Review a normalized ticket and its approved behavior before browser exploration.
- **010** — Demonstrate the complete ticket-to-spec loop on one app. Use a manual proposal at any model boundary if needed.
- **012** — Hand the local workflow to another developer with a documented review and recovery path.
- **014** — Make a release decision using real compatibility evidence.

## How to resume

1. Find the earliest unfinished phase whose prerequisites are done. Read its linked design and inspect existing changes before editing.
2. Set the row to In progress. Check off tasks and tests in the phase file as evidence becomes available. Add a short handoff below after each session.
3. If blocked, record the specific dependency, work still possible and the exact restart step. Mark unavailable live checks as unverified. A mock result cannot stand in for a live integration.
4. Mark Done only when the phase's acceptance checks and definition of done are satisfied. Record commands, platform, results and evidence location. Update the next action and ready rows.
5. When a shared interface changes, update its owning phase and all affected plans together. Keep design decisions and evidence in files a fresh session can read.

## Handoff log

Append one entry per session. Keep private evidence, real credentials and raw customer ticket content out of this file.

| Date | Phase | Completed and changed files | Checks and evidence | Blockers and next action |
|---|---|---|---|---|
| 2026-12-11 | Planning | 000–014 and tracker drafted | See phase checklists for future implementation checks | Begin 000 |
| 2026-12-11 | 000 | npm workspace, contracts, platform, CLI and engine CI workflow | Clean temporary copy on macOS, Node 24.21.0 and npm 11.19.0. Ran `npm ci --offline --no-audit`, `npm run build`, `npm run check` and `npm test`. Both [foundation tests](../tests/engine/foundation.test.ts) passed. Installed binary reported 0.1.0. | Windows and Linux jobs configured but unverified. Launcher cancellation covers the direct child. Process tree supervision remains in 002. |
| 2026-12-11 | 001 | Job schemas, SQLite migration and journal, artifact store, coordinator and crash harness | Same clean run passed 12/12 overall. All 10 [recovery tests](../tests/engine/recovery.test.ts) passed, including 18 worker kills around commits, one kill during a write, contention, cancellation, invalidation, cache reuse, corruption, ENOSPC, SQLite page limits and migration checks. | Local fake handlers only. Side effects require the operation API and a reliable receipt lookup. Continue with 002. |
| 2026-12-12 | 002 | Run contracts, Playwright runner, reporter, supervision, CLI replay, doctor and [runtime tests](../tests/engine/runtime.test.ts) | macOS, Node 24.21.0, Playwright 1.58.2 and Chromium. `npm run check` passed. `npm test` passed 13 with the browser test deferred. `npm run test:browser` passed 2/2. Plain proof and runtime agreed on all three fault labels and the fixed site. CLI passed each spec separately and together. Negative suites confirmed incomplete verdicts and worker teardown with first failure preserved. | Trusted local only. Linux and Windows unverified. Continue with 003. |
| 2026-12-12 | 001–002 | Windows 11 Pro ARM64 VM, build 26200, Node 24.21.0, npm 11.19.0 | User log shows build and check passed, win64 Chromium installed and both browser tests passed. Engine run had 4 passes, 1 browser skip and 9 EPERM failures during teardown. Reproduced cleanup hook order locally. [Recovery fixture](../tests/engine/recovery.test.ts) now closes all journals before removing the directory. | Windows rerun passed 13 with 0 failures and the expected browser skip. Both browser checks passed separately. |
| 2026-12-12 | 000–002 | Pinned Zod 4.6.7 in contracts, runner and root lockfile for [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) reported by Windows npm audit. | macOS `npm audit` found 0 vulnerabilities. `npm run check` passed, `npm test` passed 13 with 1 expected skip and `npm run test:browser` passed 2/2. | Windows ARM64 evidence predates the dependency update. |
| 2026-12-12 | 002 | Ubuntu 26.04 ARM64 VM, Node 24.21.0, npm 11.19.0 | User logs confirm clean install with 0 vulnerabilities, build and type check. `npm test` passed 13 with 1 expected skip. `npm run test:browser` passed 2/2 without a runtime override. | Playwright 1.58.2 required the [Ubuntu 24.04 ARM64 fallback](002-Playwright-runtime.md#ubuntu-2604-arm64) to install Chromium revision 1208. Ubuntu 26.04 is unofficial for this version. |
| 2026-12-12 | 003 | [Profile contracts](../packages/contracts/src/target.ts), [targets](../packages/targets/src), CLI init, replay and cleanup, standalone fixture and runner session handoff | macOS, Node 24.21.0, Chromium, Playwright 1.58.2. `npm run check` and standalone fixture type check passed. `npm test` passed 19 with 2 expected browser skips, including all 6 [target tests](../tests/engine/targets.test.ts). `npm run test:browser` passed 3/3 including two loopback apps and [cleanup recovery](../tests/engine/runtime.test.ts). | Local fixtures only. Manual headed sign-in and live services remain unverified. Continue with 004. |
| 2026-12-12 | 003 | Windows PowerShell, Node 24.21.0, npm 11.19.0 | User log confirms `npm ci` reported 0 vulnerabilities. Build and type check passed. `npm test` passed 19 with 2 expected skips and 0 failures. `npm run test:browser` passed 3/3, including cookie and local storage profile replay. | Windows checks complete. |
| 2026-12-12 | 003 | Ubuntu 26.04, Node 24.21.0, npm 11.19.0 | User log confirms `npm ci` reported 0 vulnerabilities. Build and type check passed. `npm test` passed 19 with 2 expected skips and 0 failures. `npm run test:browser` passed 3/3, including cookie and local storage profile replay. | Local fixture checks complete on all three platforms. Manual headed sign-in and live services remain unverified. Continue with 004. |
| 2026-12-12 | 004 fixtures | [Tracker contracts](../packages/contracts/src/tracker.ts), [providers](../packages/trackers/src), journal migration 002, CLI doctor/import/refresh and [local intake](004-Ticket-providers.md#local-intake) | macOS, Node 24.21.0. `npm run check` passed. `npm test` passed 28 with 4 skips (two browser and two live). All 9 [tracker fixture tests](../tests/engine/trackers.test.ts) passed, including offline CLI round trip, pagination, identity mismatch, partial access, rate limits and refresh. | Historical captures remain local. Refresh records cursors and starts a new read. Windows and Linux unverified for 004. |
| 2026-12-12 | 004 live | Both CLIs installed. No test account or resource selected. | GitHub and Azure DevOps live checks skipped. No live result claimed. | Set the [live profile paths](004-Ticket-providers.md#verification) for approved resources and rerun the tracker tests. Record results before closing 004. |
| 2026-12-12 | 004 live GitHub | Approved issue read via existing gh identity. | Live mismatch guard and import passed. A separate refresh and offline round trip kept one obligation and the same revision, with zero evidence changes or gaps. | No writes to GitHub. |
| 2026-12-12 | 004 live Azure | Organization identity probe via az and adapter returned HTTP 403 before work item access. Added explicit sign-in guidance and legacy visualstudio.com item URL parsing. | Type check and all 9 offline tracker tests passed. Azure DevOps requested interactive sign-in for the selected identity. | Confirm browser access with the active CLI account, then retry the Azure live check. |
| 2026-12-12 | 004 Azure retry | Browser access confirmed after login. Shell and adapter matched on CLI binary, home, config directory, account, tenant and subscription. Browser and CLI aliases matched. | Both az rest and the adapter still returned 403 before content access. The personal tenant token request returned AADSTS9002332. | Live az acceptance remains open. Use an approved Entra-accessible project. A scoped PAT could verify only the alternate transport. |
| 2026-12-12 | 004 verification | [URL aliases](004-Ticket-providers.md#azure-devops-work-item-links) and Azure CLI identity header, with regression coverage in [tracker tests](../tests/engine/trackers.test.ts). | macOS, Node 24.21.0. Type check and all 10 offline tracker tests passed. Full `npm test` with both live profiles passed 31, skipped two browser tests and had zero failures. | Windows and Linux unverified for 004. |
| 2026-12-12 | 004 live resolved | Azure CLI 2.94.1 and azure-devops 1.0.12. All six supplied read commands succeeded. Adding the SDK's MSA pass-through header resolved the earlier 403 without a PAT or organization changes. | Both live CLI tests passed including wrong-principal checks. Modern, legacy and DefaultCollection links plus both projectless aliases and an offline round trip produced one obligation, identical revisions and zero gaps. | Continue with 005. |
| 2026-12-12 | 005 offline | [Session protocol](../packages/contracts/src/session.ts), [broker and adapters](../packages/sessions/src), portable stdin and tree cancellation, shared redaction and [tests](../tests/engine/sessions.test.ts) | macOS, Node 24.21.0. `npm run check` passed. `npm test` with loopback access passed 42 with 7 skips and zero failures. All 13 offline session checks passed including fresh review replay, durable budgets, malformed streams and child teardown. | Windows and Linux unverified for 005. Trusted local tools only. Continue with 006. |
| 2026-12-12 | 005 live | Ran `TICKETTEST_LIVE_SESSIONS=1 node --test --test-name-pattern="live synthetic" tests/dist/engine/sessions.test.js` with network access. | Codex 0.156.1 and Claude 2.1.308 passed version and tool probes but returned login_required. Copilot was absent. All three live checks skipped as unverified. | No live route enabled by default. Supply approved isolated credentials and install any missing CLI before rerunning [provider verification](005-AI-providers.md#provider-verification). |
| 2026-12-12 | 005 Mac follow-up | User log confirms type check, 42 passes and 7 skips, then all 3 browser tests passed. Local Codex and Claude logins succeeded outside isolation. Copilot CLI 1.0.125 rejected the wildcard deny rule. | Reproduced and replaced it with explicit denial rules. Copilot reached login_required on retry. Type check and all 15 offline session tests passed, including GH-17 manual replay and a killed provider with persistent call accounting. | All three live routes still require isolated credentials. No authenticated live proposal verified. |
| 2026-12-12 | 005 live resolved | [Provider sign-ins and capability checks](005-AI-providers.md#provider-verification). Tested Codex 0.177.3 with ChatGPT, Claude Code 2.1.332 with Claude.ai Pro and Copilot CLI 1.0.125 with GitHub CLI. Versions are observations only. | macOS, Node 24.21.0. `npm run check` passed. `TICKETTEST_LIVE_SESSIONS=1 npm test` passed 49 with zero failures and 4 skips (browser and tracker). All 17 offline session tests and all 3 live proposals passed. | The Copilot route uses gh login with a private Copilot profile. Windows and Linux remain unverified for 005. |
| 2026-12-12 | 005 Windows | User PowerShell log, Node 24.21.0 and npm 11.19.0. Clean install with zero reported vulnerabilities. Build and type check passed. | `npm test` passed 45 with 8 expected skips and zero failures. All 17 offline session checks passed, including child teardown and crash recovery. `npm run test:browser` passed 3/3. | Windows live provider and tracker checks were not run. The Azure credential process fixture explicitly skips Windows. Ubuntu verification remains open for 005. |
| 2026-12-12 | 005 Windows live | User log confirms live Codex 0.177.3 and Claude 2.1.346 passed. Copilot 1.0.125 resolved to an npm PowerShell shim and skipped with missing_provider. | Added package-specific JS entry resolution. macOS type check and 20 offline foundation/session tests passed, including a simulated global npm installation. | Rebuild on Windows and rerun the Copilot live canary. Linux pending. |
| 2026-12-12 | 005 Windows Copilot retry | The npm entry resolved Copilot 1.0.125. The live proposal skipped with login_required. Corrected [GitHub CLI configuration lookup](https://cli.github.com/manual/gh_help_environment) to use the Windows GitHub CLI directory under AppData when no override is set. | macOS type check and all 19 offline session checks passed, including configuration precedence. | Rerun the configuration test and Copilot live canary on Windows. |

## Target handoff

- [Local onboarding](003-Application-profiles.md#local-onboarding) covers private identities, adapter requirements and recovery. The ledger coordinates accounts within one workspace. Use one account per parallel worker. Authenticated CLI replay uses a single worker per invocation.
- Use only reviewed suites and disposable deployments for writes. Allowed origins govern engine probes. App code owns browser navigation, identity proof, bounded waits and atomic ownership checks. Forced termination may leave private temporary files. Stop the worker before recovering its expired lease.

## Runtime handoff

- See [local replay](002-Playwright-runtime.md#local-replay) for commands. No verified isolation backend is installed. Generated and unfamiliar bundles stop before config import or listing. Process group cancellation does not contain deliberately detached processes.
- Digest checks cover suite sources and lockfile before listing, before execution and after execution. Installed dependencies, Git, journal and standard output directories are excluded. Use a suite-local installation. Inputs remain writable on the trusted host.
- Browser identity is the configured browser or channel with the Playwright version. Actual browser binary identity remains unverified. Profile replay reads the configured build header. Direct runner callers supply build labels. Only attachment hashes, sizes and metadata survive cleanup.

## Engine handoff

- Construct `Journal(root)` and `Coordinator(journal, handlers, options)` from `@tickettest/core`. Close the journal when finished. The [recovery suite](../tests/engine/recovery.test.ts) demonstrates the API.
- Call `register(ticket, path, owner, inputs)` again to refresh a ticket. The earliest affected stages are capture for source, interpret for contract, claims or manual decisions, author for helpers, check for runner config and prove for target evidence. Handlers should only consume inputs available by their stage. Include a fresh run identifier in the target digest for an explicitly requested rerun.
- Call `step(id, actor)` once per stage until `journal.job(id).state` is complete or a typed stop occurs. Call `resume(id, actor)` after addressing a stop. A crashed worker's lease expires automatically. Set the lease duration to cover the handler's time budget.
- Perform writes through `context.once(stableName, perform)`. Use the supplied operation ID for the external write. Return a nonempty receipt. On restart, `options.reconcile` looks up the ID and returns the confirmed receipt or undefined to suspend. Never initiate a second write from reconciliation.
- The journal retains historical checkpoints. `journal.collect(retentionMs)` removes expired unreferenced blobs and temporary files. Restore missing or damaged evidence from a trusted copy before resuming. A completely full database may prevent recording a stop until space is available.

## Release checklist

- [ ] Every completed ticket has a real standalone Playwright spec and a claim-to-assertion map.
- [ ] A clean consumer checkout runs approved tests without the engine, tracker or model credentials.
- [ ] Every required project and test is accounted for. Known failures, missing evidence and unresolved tickets stay visible.
- [ ] Cross-platform, identity, cleanup, isolation and recovery drills have recorded results.
- [ ] The compatibility report lists independently verified provider and OS combinations.
- [ ] External publication remains disabled unless explicitly configured and authorized.
