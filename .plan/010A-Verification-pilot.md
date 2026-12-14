# 010A · Verification pilot

Check whether 010 produces defensible verdicts for real user stories and bugs. Exercise portability, isolation and target permissions before relying on those verdicts for maintenance.

**Requires** [010 Verification](010-Verification.md#local-verification)

Read the [tracker](TRACKER.md) and [suite design](03-suite.md). Phase 010 passed on macOS with reviewed local fixtures. Windows, Linux, general isolation and workplace deployments remain unverified for this phase.

## Start here

The research handoff is in `../test-runner-2-pilot/` relative to the engine checkout. The supplied Datasette brief contains six cases, A–F. Start with those six. Keep this plan and the sibling directory coordinator-only. The inventory below records file locations only. No reviewer material, build identity or research result has been validated.

### Issue shortlist handoff

| Supplied path | Intended access and use |
|---|---|
| `Author-first-attempt.md` | Sole author brief. Provide a standalone copy or the shared instructions and one unchanged case row. |
| `src/`, `before/`, `after/` | Setup host only. Prepare neutral local targets without exposing history, revision labels or alternate builds to the author. |
| `env/`, `runner/` | Existing Python environments. Treat as machine-specific setup artifacts. Recreate dependencies in isolation from reviewed inputs. |
| `reviewer/`, `Reviewer-only/`, `Reviewer-only.zip` | Restricted to the independent reviewer and setup host. Includes candidate mapping, key, frozen sources, probes and previous results. Only `reviewer/` listed `ledger.json` in the directory inventory. |

- [ ] Have the independent reviewer privately reconcile the two folders and archive. Check `SHA256SUMS` against the files it covers, record uncovered files and freeze one authoritative manifest. Preserve discrepancies and originals. Keep issue URLs, comments, fix PRs, commits and the intended failure anchor in the private case map.
- [ ] Map A–F to distinct issues where applicable using `Candidates.md`. Record story/bug mix, missing coverage, fixture availability and exclusions. Retain ambiguous and blocked cases. Confirm which cases have a historical pair available. Do not assume the supplied two trees apply to all six cases.
- [ ] Verify each target's provenance against the frozen revision before use. Both supplied `.git` files contain absolute pointers outside the sibling directory. Avoid modifying linked worktrees. Prepare isolated, disposable exports without Git metadata. Keep research probes and saved outputs out of the test inputs.
- [ ] Keep research read-only. Public repository access grants no permission to test a hosted service. If the handoff is unavailable, continue independent platform checks and record the missing inputs.

## Run in order

### 1. Portability

- [ ] Use the same engine revision on Windows and Linux. Record OS, filesystem, Node, npm, Playwright and browser versions. Use Node 24 or later. On a clean checkout run `npm ci`, install the matching Chromium runtime and run `npm run check`, `npm test` and `npm run test:browser`. Compare with the [010 handoff](TRACKER.md#handoff-log). Repeat on macOS if the revision changes.
- [ ] On Windows check paths containing spaces, file locks, hard links and cleanup after termination. On Linux check permissions, worker shutdown and headless playback. On both, interrupt a real promotion between replacements, restart recovery and verify that an intervening edit survives. Record this separately from the [constructed journal test](../tests/engine/proof.test.ts).

### 2. Isolation and target readiness

- [ ] Check the [runner boundary](../packages/runner/src/isolation.ts) before installing or executing unfamiliar repository code, configs, fixtures or generated tests. Verify the default refusal before import and listing. A refusal confirms the guard only.
- [ ] For an available isolated host, use harmless probes in a disposable environment to check access to host files, inherited credentials, network destinations, child processes and writable paths. Verify timeout cleanup and evidence transfer. Record the backend and actual results. If unavailable, keep unfamiliar execution blocked and continue independent checks.
- [ ] Use a local disposable application or an explicitly authorized DEV or TEST target. Follow [target onboarding](003-Application-profiles.md#local-onboarding). Verify the app, origin, tenant, role, flags, build, service revisions, seed ownership, control and cleanup receipt. Check that denied permission or a mismatched build stops execution.
- [ ] Track workplace readiness separately. Before any workplace pilot follow the [diagnostics prerequisite](Workplace-diagnostics.md) and confirm target-specific authorization. A local run gives no workplace verification credit. No production access, deployment, public issue updates or publication.

### 3. Blind first attempt

- [ ] Start a fresh author session without coordinator or reviewer history. Give it only the approved brief, requested disposable data and one neutrally named local target per case. Verify that it cannot read the parent workspace, this plan, source trees, other builds, reviewer copies or archive, Git history, remote issue threads or external search. If that boundary is unavailable, mark the blind attempt blocked.
- [ ] Use the brief as the author-facing intake. Record the checks, observed evidence, assumptions, proposed behavior and open questions separately for each case. Record missing fixtures or builds as blocked. An absent proposed feature alone cannot establish a regression.
- [ ] Before revealing comparisons or feedback, freeze all six first attempts by digest, including the exact inputs, proposed checks, any executable files, first results, evidence references and blockers. Preserve the original attempt if a later repair is needed. Label any accidental exposure and exclude affected attempts from blind scoring.

### 4. Independent verification and review

- [ ] After the freeze, have the independent reviewer reconcile each attempt with the original issue and `Reviewer-key.md`. Keep later full-ticket intake, interpretation, discovery, helper selection, [authoring](009-Spec-generation.md#local-authoring) and [qualification](010-Verification.md#local-verification) distinct from the blind result. Record manual decisions, skipped stages and any change to the checks. Prior research outputs cannot substitute for fresh execution.
- [ ] Run the same sealed check against comparable bad and good builds where available. Require the intended assertion to fail. Label simulated or unproven sensitivity separately. Use three fresh primary attempts and one per additional required project with zero retries.
- [ ] Review every mandatory behavior against the independent key. Separate direct response evidence from inferred storage behavior. Keep partial, failed and unreached checks visible. Preserve supported incidental failures without changing the ticket verdict or filing issues.
- [ ] Exercise a temporary browser check with synthetic data. After cleanup, retrieve the retained recording and locate each assertion by caption and range. Verify sanitized request evidence for API checks. Test a stale approval and replay an approved permanent check from a clean consumer.
- [ ] Where authorized targets exist, repeat on TEST after DEV and optionally STAGE. Revalidate deployment and permissions, use fresh data and preserve the original run. Record unavailable transitions as unverified.

## Evidence and decision

Keep raw evidence and reviewer keys in private workspace storage. Add a sanitized summary to the [tracker](TRACKER.md) with the tested revision, platform results, target scope, limitations and replay instructions.

| Case / private issue reference | Build and project | Required behaviors passed / total | First failure or blocker | Sensitivity | Evidence reference | Reviewer verdict and disagreement |
|---|---|---|---|---|---|---|
| | | | | | | |

Report blind first attempts and subsequent reviewed runs separately. Report selected, executed, blocked and incomplete counts separately. Record false passes, false failures, missing evidence, cleanup failures and manual interventions. Retain excluded cases and explain any substitutions.

**Exit decision** — Proceed to 011 when the platform checks and selected pilot runs have been reviewed, at least one historical bug has been reproduced at the intended assertion, and no unresolved false pass, lost edit, unauthorized execution or evidence exposure remains. An ambiguous ticket may correctly remain incomplete. Document unsupported environments explicitly. If a required check is blocked, keep 010A open with the exact restart step. Leave 010's implementation results intact.

Next in sequence · [011 Maintenance](011-Maintenance.md)
