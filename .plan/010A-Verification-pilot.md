# 010A · Verification pilot

Check whether 010 produces defensible verdicts for real user stories and bugs. Exercise portability, isolation and target permissions before relying on those verdicts for maintenance.

**Requires** [010 Verification](010-Verification.md#local-verification)

Read the [tracker](TRACKER.md) and [suite design](03-suite.md). Phase 010 passed on macOS with reviewed local fixtures. The [platform replay](#platform-replay) passed on macOS, Linux with Docker init and Windows. General isolation and workplace deployments remain unverified.

## Start here

The research handoff is in `../test-runner-2-pilot/` relative to the engine checkout. The supplied Datasette brief contains six cases, A–F. Start with those six. Keep this plan and the sibling directory coordinator-only. The inventory below records file locations only. See the coordinator preflight below for the validation completed since handoff.

### Issue shortlist handoff

| Supplied path | Intended access and use |
|---|---|
| `Author-first-attempt.md` | Sole author brief. Provide a standalone copy or the shared instructions and one unchanged case row. |
| `src/`, `before/`, `after/` | Setup host only. Prepare neutral local targets without exposing history, revision labels or alternate builds to the author. |
| `env/`, `runner/` | Existing Python environments. Treat as machine-specific setup artifacts. Recreate dependencies in isolation from reviewed inputs. |
| `reviewer/`, `Reviewer-only/`, `Reviewer-only.zip` | Restricted to the independent reviewer and setup host. Includes candidate mapping, key, frozen sources, probes and previous results. Only `reviewer/` listed `ledger.json` in the directory inventory. |

- [x] Have the independent reviewer privately reconcile the two folders and archive. Check `SHA256SUMS` against the files it covers, record uncovered files and freeze one authoritative manifest. Preserve discrepancies and originals. Keep issue URLs, comments, fix PRs, commits and the intended failure anchor in the private case map.
- [x] Map A–F to distinct issues where applicable using `Candidates.md`. Record story/bug mix, missing coverage, fixture availability and exclusions. Retain ambiguous and blocked cases. Confirm which cases have a historical pair available. Do not assume the supplied two trees apply to all six cases.
- [x] Verify each target's provenance against the frozen revision before use. Both supplied `.git` files contain absolute pointers outside the sibling directory. Avoid modifying linked worktrees. Prepare isolated, disposable exports without Git metadata. Keep research probes and saved outputs out of the test inputs.
- [x] Keep research read-only. Public repository access grants no permission to test a hosted service. If the handoff is unavailable, continue independent platform checks and record the missing inputs.

## Run in order

### 1. Portability

- [x] Use the same engine revision on Windows and Linux. Record OS, filesystem, Node, npm, Playwright and browser versions. Use Node 24 or later. On a clean checkout run `npm ci`, install the matching Chromium runtime and run `npm run check`, `npm test` and `npm run test:browser`. Compare with the [010 handoff](TRACKER.md#handoff-log). Repeat on macOS if the revision changes.
- [x] On Windows check paths containing spaces, file locks, hard links and cleanup after termination. On Linux check permissions, worker shutdown and headless playback. On both, interrupt a real promotion between replacements, restart recovery and verify that an intervening edit survives. Record this separately from the [constructed journal test](../tests/engine/proof.test.ts).

### 2. Isolation and target readiness

- [x] Check the [runner boundary](../packages/runner/src/isolation.ts) before installing or executing unfamiliar repository code, configs, fixtures or generated tests. Verify the default refusal before import and listing. A refusal confirms the guard only.
- [x] For an available isolated host, use harmless probes in a disposable environment to check access to host files, inherited credentials, network destinations, child processes and writable paths. Verify timeout cleanup and evidence transfer. Record the backend and actual results. If unavailable, keep unfamiliar execution blocked and continue independent checks.
- [x] Use a local disposable application or an explicitly authorized DEV or TEST target. Follow [target onboarding](003-Application-profiles.md#local-onboarding). Verify the app, origin, tenant, role, flags, build, service revisions, seed ownership, control and cleanup receipt. Check that denied permission or a mismatched build stops execution.
- [x] Track workplace readiness separately. Before any workplace pilot follow the [diagnostics prerequisite](Workplace-diagnostics.md) and confirm target-specific authorization. A local run gives no workplace verification credit. No production access, deployment, public issue updates or publication.

### 3. Blind first attempt

- [x] Start a fresh author session without coordinator or reviewer history. Give it only the approved brief, requested disposable data and one neutrally named local target per case. Verify that it cannot read the parent workspace, this plan, source trees, other builds, reviewer copies or archive, Git history, remote issue threads or external search. If that boundary is unavailable, mark the blind attempt blocked.
- [x] Use the brief as the author-facing intake. Record the checks, observed evidence, assumptions, proposed behavior and open questions separately for each case. Record missing fixtures or builds as blocked. An absent proposed feature alone cannot establish a regression.
- [x] Before revealing comparisons or feedback, freeze all six first attempts by digest, including the exact inputs, proposed checks, any executable files, first results, evidence references and blockers. Preserve the original attempt if a later repair is needed. Label any accidental exposure and exclude affected attempts from blind scoring.

### 4. Independent verification and review

- [x] After the freeze, have the independent reviewer reconcile each attempt with the original issue and `Reviewer-key.md`. Keep later full-ticket intake, interpretation, discovery, helper selection, [authoring](009-Spec-generation.md#local-authoring) and [qualification](010-Verification.md#local-verification) distinct from the blind result. Record manual decisions, skipped stages and any change to the checks. Prior research outputs cannot substitute for fresh execution.
- [x] Run the same sealed check against comparable bad and good builds where available. Require the intended assertion to fail. Label simulated or unproven sensitivity separately. Use three fresh primary attempts and one per additional required project with zero retries.
- [x] Review every mandatory behavior against the independent key. Separate direct response evidence from inferred storage behavior. Keep partial, failed and unreached checks visible. Preserve supported incidental failures without changing the ticket verdict or filing issues.
- [x] Exercise a temporary browser check with synthetic data. After cleanup, retrieve the retained recording and locate each assertion by caption and range. Verify sanitized request evidence for API checks. Test a stale approval and replay an approved permanent check from a clean consumer.
- [x] Record environment availability. DEV, TEST and STAGE remain unverified. No workplace target was authorized. For a future transition, revalidate deployment and permissions, use fresh data and preserve the original run.

## Evidence and decision

Keep raw evidence and reviewer keys in private workspace storage. Add a sanitized summary to the [tracker](TRACKER.md) with the tested revision, platform results, target scope, limitations and replay instructions.

Report blind first attempts and subsequent reviewed runs separately. Report selected, executed, blocked and incomplete counts separately. Record false passes, false failures, missing evidence, cleanup failures and manual interventions. Retain excluded cases and explain any substitutions.

**Exit decision** — Proceed to 011 when the platform checks and selected pilot runs have been reviewed, at least one historical bug has been reproduced at the intended assertion, and no unresolved false pass, lost edit, unauthorized execution or evidence exposure remains. An ambiguous ticket may correctly remain incomplete. Document unsupported environments explicitly. If a required check is blocked, keep 010A open with the exact restart step. Leave 010's implementation results intact.

## Initial preflight · 2026-12-13

**At preflight only.** See the [final decision](#local-decision) for current status. No historical assertion has been reproduced. All six cases stopped before author intake. The synthetic checks below are independent controls.

### Coordinator preflight

The independent reviewer reconciled the supplied copies, checked covered files and recorded uncovered files, differences, issue mapping, anchors, exclusions and fixture gaps privately. Verify `review/freeze.sha256` from the review directory before resuming. The private root is `.tickettest/pilot-010a/`. Check `shasum -a 256 -c evidence.sha256` there. Preserve the original logs, including failed runs.

Setup found two source pairs across four frozen revisions. It used the copied object database and its worktree HEAD records, never followed the absolute worktree pointers, checked Git objects and matched tracked file bytes and executable bits for both supplied trees. The four randomly named exports contain only tracked files, verified again against `provenance.json`. Source availability establishes neither build identity nor a runnable fixture. The initial preflight ran no application code. Later local controls used only the verified application exports and fresh fixtures. The supplied environments, research probes and saved results remain excluded.

| Stage | Selected | Executed | Blocked before execution | Incomplete after execution |
|---|---:|---:|---:|---:|
| Blind first attempt A–F | 6 | 0 | 6 | 0 |
| Subsequent review of the same cases | 6 | 0 | 6 awaiting freeze | 0 |

The private `preflight.json` records each case separately. No author session started and no attempt was frozen, exposed, excluded, substituted or repaired. Build, project, behavior totals, sensitivity, false passes, false failures, cleanup, disagreement and verdicts are unassessed. All six lack execution evidence. Full intake through qualification and independent scoring remain pending. No DEV to TEST or STAGE transition, workplace diagnostics, authorization or deployment was exercised.

### Platform replay

**2026-12-14 · Prompt loader fix.** Replay commit `8b47d0c560d2b4372350e53606cec236cf2549b9` with the commands below. A fresh macOS clone and clean Linux Git archive in Docker with init used identical loader and proof test hashes. Both passed type checking, 154 engine tests with 21 skips and all 32 browser tests on the versions listed below. Both also passed the two analyst regression tests with simulated CRLF at prompt read time. Evidence is under `.tickettest/pilot-010a/8b47d0c/` with `replay.sha256`. The clean Windows clone in a path containing spaces passed type checking, 153 engine tests with 22 skips and all 32 browser tests. With the prompt deliberately converted to CRLF, Git confirmed `w/crlf` and both analyst checks passed. Restoring the prompt left no reported changes. The Windows transcript and commands are covered by `windows.sha256` in the same revision directory.

**Original baseline.** The first runs used a clean export of `d0d3b10f6efac062815d691b8f6ffd5fc519638e` plus the [pilot proof tests](../tests/engine/proof.test.ts) with SHA-256 `fe891b659cf77b2ee25cc49a9eed1ecd4a2a8ce2b61860eab752ed1073ddadc6`. The private `drill.patch` reproduces the test changes. No engine code changed. In a path containing spaces run `npm ci`, `npx playwright install chromium`, `npm run check`, `npm test` and `npm run test:browser`. Allow loopback and keep live opt-ins unset. Record the launched browser version. Run `node --test --test-name-pattern="terminated promotion" tests/dist/engine/proof.test.js` after building for the focused drill.

| Host | Node / npm | Playwright / headless Chromium | Type check | Engine pass / skip / fail | Browser pass / fail |
|---|---|---|---|---|---|
| macOS 26.7 arm64, APFS | 24.21.0 / 11.19.0 | 1.58.2 / 145.0.7632.6 | pass | 154 / 21 / 0 | 32 / 0 |
| Ubuntu 24.04.3 arm64, LinuxKit 7.0.14, overlayfs, Docker with init | 24.13.0 / 11.6.2 | 1.58.2 / 145.0.7632.0 | pass | 154 / 21 / 0 | 32 / 0 |
| Windows 11 Pro build 26200, NTFS (C:) | 24.21.0 / 11.19.0 | 1.58.2 / 145.0.7632.6 | pass | 153 / 22 / 0 | 32 / 0 |

The earlier Windows run used `847df76` in an existing checkout. The first engine run passed 151, skipped 22 and failed two analyst checks. Git reported `i/lf w/crlf` for the analyst prompt. After manual conversion to LF both checks and the full browser suite passed. Windows skips the Azure credential process fixture. The runtime tests used temporary consumer paths containing spaces and verified worker termination. The rerun confirms the LF workaround. The loader change was tested locally with simulated CRLF. Verify both supplied logs with `shasum -a 256 -c windows.sha256` in the private root.

The unmodified macOS export matched 010 at 153 passes, 21 skips and 31 browser passes. A sandboxed installer stalled and was stopped after the host install succeeded. macOS used the offline npm cache. Linux used the matching Playwright Noble image as an unprivileged user, primed locked dependencies with scripts disabled and disconnected networking before the offline install and tests. The first Linux run with `sleep` as PID 1 passed 151, skipped 21 and failed three adapter cancellation checks. A separate orphan probe showed a zombie under PID 1. Docker `--init` reaped it. Use a reaping init for this setup. Worker timeout, restricted file permissions and offline headless playback passed with init.

On all three hosts the new drill exited a child inside real promotion after the first hard link, before the second replacement or normal cleanup. The parent edited the first file and reacquired the SQLite lock. Recovery reported the conflict, preserved the edit and untouched second file, then returned no conflicts on repeat. This uses synthetic qualification and is separate from the constructed journal test.

### Isolation and local controls

The CLI and runner refused default, generated and unfamiliar replay before config import or listing. A separate Docker Desktop probe used a non-root user, no mounts, no network, dropped capabilities, a read-only root and writable no-exec scratch. Host canaries and private paths were absent, the synthetic environment credential was absent, only loopback was visible and a documentation-network address was unreachable. Child creation succeeded. Scratch writes succeeded and home writes failed. Copying evidence from tmpfs with `docker cp` failed. A new probe transferred and checked the fixed sentinel through stdout. After a one-second stop timeout the container exited 137 with PID 0 and was removed. These checks cover only the probe. The default runner continues to refuse unfamiliar code. The coordinator session has workspace and search access and cannot act as the blind author.

Reviewed loopback fixtures exercised origin, app, tenant, role, empty flags, build, service revision, control and owned seed cleanup. Identity and write checks used disposable adapters. Injected denial and build or tenant mismatches stopped before execution. An intentional deletion failure fenced reuse until explicit repair and clean release. No unexpected cleanup failure remained on the passing configuration.

Private synthetic evidence includes `synthetic/player.html` and the video and API packets. After consumer removal the player located both assertions across three recordings by caption and time range. Three zero-retry GET checks retained method, route, response summary and status. They establish the HTTP result only. A separate synthetic bearer value was withheld. Stale approval failed and an accepted permanent API check replayed in a clean consumer. The miniature's seeded faults remain simulations.

### 2026-12-14 · Isolated local preparation

The [pilot host](pilot/offline.mjs) uses two disposable Docker containers sharing only a loopback network. Each has a separate filesystem, non-root user, read-only root, limited writable scratch, no host mounts, no published ports, resource limits and a bounded lifetime. Only the coordinator selects local image digests and commands. Transfer inputs over stdin and treat bounded stdout as untrusted evidence. The host removes both containers on completion or failure. This path is scoped to the local pilot. The normal Playwright runner's trust checks are unchanged.

After `npm run build`, run `PILOT_PLAYWRIGHT=$(cat .tickettest/pilot-010a/lab/pw.id) node --test .plan/pilot/offline.test.mjs` on the setup Mac. Both checks passed, including a real Chromium visit, cross-container file separation, absent host paths and credential sentinel, outbound denial and an intentional timeout. The final Docker inventory showed no remaining pilot containers. In the private `lab/` directory verify `shasum -a 256 -c lab.sha256`. Preserve the local image IDs and build logs. The Python runtime installed binary wheels offline after a separate download stage. Playwright used the example lockfile with install scripts disabled.

Setup verified one additional frozen reference revision from the copied object store. Four cases use it only as a reference. All six first targets passed disposable fixture controls. Both additional paired targets served the expected landing page. No comparisons or case verdicts were produced. See private `lab/readiness.json` for the setup results, separate from the initial preflight.

The Codex probe exposed collaboration and resource tools and was excluded. Two synthetic Claude probes reported empty tool and MCP inventories. The first validator also rejected built-in plugin metadata. The repeated probe allowed only built-in metadata and confirmed no callable tools, skills, commands, MCP servers or web calls. This tests the model's interface. The CLI itself uses the host's authenticated account. Automatic approval review blocked external submission of private case inputs before the first session. No case material was submitted at this stage.

### Local decision

**2026-12-14 · 010A complete for the local pilot at `8b47d0c`. Proceed to [011 Maintenance](011-Maintenance.md).** All selected attempts received independent review. C reproduced a historical failure at the intended assertion. No unresolved false product pass, lost edit, unauthorized execution or evidence exposure was identified. Five cases remain incomplete. No general isolation, workplace or deployment claim follows from this decision.

After explicit approval, six new signed-in Claude sessions each received the shared instructions, one unchanged row, synthetic data details, one loopback target and the submission format. Each ran one turn in a fresh empty directory. The event logs showed distinct sessions and no callable tools, MCP servers, skills, commands, web calls or canary disclosures. The authenticated CLI ran on the host. The model submitted code without interactive access to the application. The coordinator ran each submission once in the offline worker. No attempt was exposed, excluded or substituted.

The coordinator sealed the inputs, responses, executable checks, logs, receipts and blockers before comparison. The independent reviewer then scored against the frozen issues, comments and key. Blind coverage counts relevant observations, including negative observations. Only the reviewed column counts satisfied criteria.

| Stage | Selected | Started | Blocked before start | Blocked after start | Other incomplete | Complete |
|---|---:|---:|---:|---:|---:|---:|
| Blind | 6 | 6 | 0 | 1 | 5 | 0 |
| Reviewed | 6 | 6 | 0 | 0 | 5 | 1 |

| Case | Blind evidenced / total | Reviewed passed / total | Independent review and sensitivity |
|---|---:|---:|---|
| A | 2/4 | 3/4 | Replaced dissimilar links with comparable controls. Visual inspection could not confirm activation or distinguish builds. |
| B | 0/8 | 3/8 | Corrected the initial seed. Role and read-only controls worked. The proposed action was absent. API writes and readback cannot establish the UI journey. |
| C | 0/5 | 5/5 | Blind recording failed. The reviewed historical comparison failed at the intended assertion. Independent navigation and row checks corroborated the fix. |
| D | 1/4 | 3/4 | An additional verified historical export lost the filter on two paths. The reference retained it. A direct endpoint check cannot replace the missing UI control or identify a fixing commit. |
| E | 1/6 | 2/6 | Manual submission and a three-second idle window verified. Opt-in behavior and timing remain open. |
| F | 3/4 | 2/4 | Corrected two false-negative filename matches. The listing showed registration metadata without the proposed declaration. No grant inferred. |

Blind totals were 7 evidenced, 8 partial and 16 unreached out of 31. Reviewed totals were 18 passed, 2 directly negative, 5 partial and 6 unreached. The two negatives concern proposals. Neither establishes a regression. The blind D comparison used a missing link as empty data. Its apparent mismatch and the reviewed endpoint success were both excluded as UI evidence. No confirmed false product verdict or issue filing resulted.

**Scope of qualification.** Discovery, fixture selection, interpretation and check design were manual. Only C used the engine for a narrow temporary check. The coordinator sealed the frozen report and comments, reconciled a local scope decision, staged and type-checked the candidate, listed it inside the worker and ran 010 qualification. Earlier validation errors were retained separately. No product-owner approval, automated helper selection or promotion was claimed. The parent passed one assertion, failed the second and left ten unreached. The fixed build passed all 12 assertions on each of three fresh runs. Each run checked independent SQL totals. A separate browser check followed the actual navigation link and verified individual row identities. The five other cases used direct Playwright observations without an engine verdict. All reviewed primary series used three fresh Chromium trials with zero retries. There were no additional required projects.

**Evidence gaps and corrections.** Blind C lost stdout when video capture failed. Its cleanup receipt is missing. The unchanged check later observed HTTP 400 on both builds with a repaired observer. It received no retrospective credit. A's initial comparison lacked a parent video receipt and three extra clips failed decoding. Reusing the initial browser tab with the same check yielded four playable recordings. E's initial matcher counted a preview request as a submission in three trials. Three new trials distinguished the result route and retained the preview evidence. All originals remain private. The final container inventory was empty. No unexpected cleanup failure was observed.

### Private replay

From `.tickettest/pilot-010a/lab/` compare `shasum -a 256 first/SHA256SUMS reviewed.sha256` with the seals below, then run `shasum -a 256 -c first/SHA256SUMS first/?/SHA256SUMS lab.sha256 reviewed.sha256` and `python3 verify-results.py`. Keep the author sessions sealed. Never repeat submission as part of replay.

- Blind seal `480037bfb59e6057a5084c843b7f0ac012af6e223a6f0903d11ecbe2802eba22`
- Reviewed seal `91a5eec5f5b4cb596c0bcb4ce9e33192505d7f7254e05786d8c97d3c0349f977`

Use `../review/blind.json` and `../review/reviewed.json` for criterion decisions and disagreements. Case evidence is under `first/<case>/trial` and `final/<case>`, supplemented by `capture/A`, `manual/E` and `qualified1` for C's packet and offline player. On the setup Mac with the original private exports, frozen inputs and pinned Docker images, build the engine and repeat the boundary tests above. From the lab run `node proof.mjs qualified2` with a new output directory for another C qualification. Preserve the original directories and keep all raw evidence private.
