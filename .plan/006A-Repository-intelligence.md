# 006A · Repository intelligence and cross-repository impact analysis

Use relevant source code to uncover dependencies, regression risks and better questions while preserving the ticket-only interpretation.

**Requires** [006 Ticket intelligence](006-Ticket-intelligence.md)

Read [the intake design](01-intake.md), [session boundaries](005-AI-providers.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/workspace.ts` and `packages/cli/src/workspace.ts` — Versioned team index, per-app files and app selection. Share target validation with `packages/targets/src/profile.ts`.
- `tests/engine/workspace.test.ts` — One installed CLI serving three independent suites, including a monorepo and a source-free run.
- `packages/contracts/src/repository.ts` — Repository access policy, revision references, evidence anchors, impact findings and gaps.
- `packages/intelligence/src/repositories.ts` — Read-only inventory, revision comparison and excerpt selection across configured repositories.
- `packages/intelligence/src/impact.ts` — Claim-linked findings, questions, cache checks and review handoff.
- `tests/engine/repositories.test.ts` — Local multi-repository fixtures with a misleading change, missing access and a stale revision.

## One engine for Team Orange

Install the engine once. [Team Orange’s index](team-orange/testing/team.json) lists the team ID and enabled apps. Each entry resolves to `testing/apps/<app-id>.json`. Add a suite and its app file, then register its ID in the index. Ignore unlisted files.

| App configuration | Source layout | Example ADO tag | Repository hint |
|---|---|---|---|
| [app-a.json](team-orange/testing/apps/app-a.json) | Web and API | `app-a-frontend` | `a-web` |
| [app-b.json](team-orange/testing/apps/app-b.json) | Web, API, worker and contracts | `app-b-payments` | `b-api` |
| [app-c.json](team-orange/testing/apps/app-c.json) | One monorepo with three allowed subtrees | `app-c` | Entire approved scope |

### Per-app configuration

The examples describe the proposed format. Each app file owns its suite path, [003 target profile](003-Application-profiles.md), repository inventory and optional tracker routing rules. The team index contains no copies of those settings.

- Resolve `suite` from the team workspace root. Validate that the app ID matches the filename and index entry. Reject path escapes, duplicate IDs, case collisions and overlapping suite roots.
- Reuse the 003 fields for targets, roles, Playwright projects, aliases and publication. Pass those fields through the same validation as a standalone profile. Resolve fixtures and private identities relative to the suite. In team mode the app file supplies the profile directly. Do not require a second `testing/project.json`. Preserve standalone loading for existing suites and reject conflicting profiles during onboarding.
- The examples define `dev`, `test`, `stage` and `prod`. Use the environments the app actually has. Require an exact target selection for team replay, with no fallback to another environment. Production requires explicit selection. A configured URL grants no permission for writes. Preserve the disposable-target and isolation checks from 003.
- Map stable repository IDs to GitHub owner/repository names, roles and optional allowed paths. Keep repository and routing sections optional for black-box testing. Validate routing references during onboarding even while automatic selection is deferred.
- Keep credentials, tokens, storage state, private checkout paths and machine-specific identity bindings outside shared app files. Reference tracker connections by ID. Resolve each GitHub connection against the authorized repository-specific 004 profile for the incoming issue. Listing a repository grants no access.

Resolve repository IDs through private local bindings. For App C, pin one commit and allow specific subtrees such as `apps/web`, `services/api` and `packages/shared`. A monorepo can contain several components without requiring a separate app or checkout per component. Never include unrelated directories by default.

Proposed commands from the team workspace

```sh
tickettest doctor --app app-a
tickettest replay --app app-a --against test
tickettest replay --app app-b --against stage
tickettest replay --app app-c --against dev
```

For the initial release, select the app explicitly before resolving a ticket, target, identity, source path or session. `--app` selects the suite, `--against` selects that app's deployment and `--project` selects a Playwright project. Require explicit selection in a multi-app workspace. Reject unknown IDs, conflicting paths and mismatched profile IDs before any external call or write. Preserve existing single-suite and direct-path commands.

Use the selected suite root for the journal, broker inbox and budgets, identities, contracts, decisions, specs and reports. Check resolved paths for symlink aliases. Scope shared caches and resume handles by team and app. A ticket affecting two apps has two independent obligations. Sharing a repository never grants access to another app's data. If apps use the same writable account, coordinate leases across suites or prevent overlapping writes.

## Decisions and interface

Repository access is optional. Start with explicitly configured local Git checkouts. Give each repository a stable project-scoped ID, role, private local path, allowed file scope and separate permission to share excerpts with a provider. A PR link or import cannot expand those permissions. Keep machine-specific paths out of shared artifacts.

Preserve the initial 006 analysis before reading source. A finding records affected claim IDs, classification, rationale and evidence anchors with repository ID, commit, relative path, line range and excerpt digest. Distinguish observed implementation behavior from inferred regression risks. Keep confirmed requirements and their approvals in 006.

For example, a cancellation ticket may lead from a storefront action to an orders endpoint and a payment refund. If the ticket promises only cancellation, ask whether paid orders require an immediate refund. A refund call in the implementation is insufficient evidence to require one.

## Build in order

- [ ] Load the team index and per-app files, then resolve one immutable app context per obligation. Reuse the existing profile loader and route current CLI operations through the selected suite root. Keep repository bindings optional for replay and black-box workflows.
- [ ] Resolve configured repositories and pin the base and proposed commits when available. Distinguish the current checkout from the PR head and deployed build. Report missing revisions, denied access and uncommitted differences explicitly.
- [ ] Start from ticket terminology and changed paths. Search surrounding code, callers, routes, API schemas, flags, tests, fixtures, documentation and relevant history. Follow evidenced service boundaries across repositories. Bound files, bytes and traversal depth and report truncation.
- [ ] Read committed files as data. Reject path escapes, symlink traversal and unapproved submodules. Exclude secrets, generated output and binaries. Never run application code, hooks or install scripts. Redact excerpts before dispatch through the 005 broker.
- [ ] Compare findings with the ticket-only analysis. Link conflicting evidence to a focused question, label inferred tests as exploration and send any proposed requirement change through 006 review. Continue unaffected claims. Give 007 relevant route and fixture hints with provenance.
- [ ] Cache the local inventory by repository, commit and access policy. Bind impact results to the analysis, selected revisions, evidence and extraction version. Recheck access before reuse. Invalidate affected results on changes and remove inaccessible excerpts from future sessions.

## Automated acceptance checks

- [ ] Load the three sample files without duplicate suite profiles. Switch App A between dev, test, stage and prod. Confirm each selection resolves the declared URL without contacting a real service. Reject missing targets, mismatched app IDs, invalid origins, unknown repository hints and inline credentials before dispatch.
- [ ] Use one CLI installation and a single Team Orange catalog to run A, B and C in succession. Verify exactly two, four and one repositories respectively. Trace App C across approved subtrees at one revision and exclude a sibling app.
- [ ] Give A and B the same ticket, role, target alias and spec name. Verify distinct targets, sessions, approvals and results. A stale resume handle from A must fail in B. Missing or ambiguous selection performs no writes. Existing single-app replay still passes without a catalog.
- [ ] A frontend-only PR leads to an unchanged backend rule and a payment dependency in a third repository. Each hop has a verifiable anchor. A misleading implementation cannot change the approved digest or silently resolve a blocked claim.
- [ ] With no repositories configured, the 006 workflow produces the same contract. An inaccessible dependency produces a scoped gap and preserves unrelated findings.
- [ ] A second identical run reuses the inventory. A changed service commit refreshes its dependents. Revoking access prevents reuse even at the same commit.
- [ ] Planted credentials, hostile instructions, symlinks and repository hooks cannot leak private content, expand access or execute code. A local-only repository contributes no model excerpts.

## Definition of done

One engine installation serves all three Team Orange suites independently. A reviewer can trace a cross-service risk back to pinned source, see what remains unknown and answer a targeted question through 006. Ticket-only work still runs without source access. Record fixture results, supported repository layouts and limitations in the [tracker](TRACKER.md).

**Outside this phase** — Remote cloning, changing application code, executing repositories, approving product requirements and browser exploration.

## Follow-up · Automatic application routing

Add optional routing after explicit multi-app selection works. This follow-up does not block 006B. With routing enabled, `tickettest work <ticket-url>` can select the suite from tracker metadata. Commands without a ticket still use the existing app selection rules.

Build a lookup from the enabled app files. The enclosing app owns each rule. In [App A](team-orange/testing/apps/app-a.json), `routing.ado.tags` maps `app-a-frontend` to the optional repository hint `a-web`. A null hint selects the app without prioritizing a component. Use the same format for GitHub labels. The `areas` list contains exact ADO Area Paths. GitHub `defaults` lists repository IDs whose issues fall back to this app when no label matches.

Bind each tracker profile to its verified host and project or repository scope. Validate rules across all enabled app files within each verified tracker scope before use. Reject unknown apps, hints outside the app’s repository list and conflicting mappings for the same normalized key. Compare trimmed tag and label names case-insensitively using exact matches. Ignore free text, PR mentions and partial matches.

### Selection order

1. An explicit `--app` selects only that app. Preserve explicit selection even if tags disagree.
2. Otherwise use the authorized team tracker profile to read routing metadata, or a validated offline snapshot. Match ADO tags or GitHub labels. Combine hints for the same app. Distinct matching tags for different apps create one independent obligation per matched app.
3. Only when no tag or label matches, use an exact ADO Area Path mapping or the configured GitHub repository default. Missing access to routing metadata is a visible gap. Never guess from an incomplete read.
4. If no route applies or the tracker profile is ambiguous, ask for explicit selection interactively. In CI return a blocked result with the missing selection and retry instructions.

Perform the read-only lookup before opening any app journal, loading application credentials, inspecting code or contacting a model. Validate all selected contexts before registration. Apply each suite’s own access policy. Hints prioritize relevant code while keeping other authorized dependencies in scope. A tag cannot grant permissions, choose credentials or authorize execution.

Record the selected app IDs, matching rules and hints in the preview and JSON result. Deduplicate by team, app and canonical ticket. Reevaluate routing on refresh even when the behavior digest is unchanged. Surface changed destinations for review and preserve existing obligations, approvals and spec bytes in their original suites. Resume stays bound to the original app.

### Follow-up acceptance checks

- [ ] Route `app-a-frontend` to A and prioritize `a-web` while still tracing `a-api`. A second A tag adds a hint without duplicating work. Adding `app-b-payments` creates an isolated B obligation. Explicit `--app app-c` selects C alone.
- [ ] A GitHub label beats its repository default. An ADO tag beats Area Path. Unmatched tags fall back correctly. The same label in an unrelated profile has no effect.
- [ ] Exercise ambiguous, inaccessible and unmapped tickets in interactive and CI modes. Confirm no suite writes, model calls or target access before resolution. Reject conflicting normalized keys across app files, duplicate area or repository defaults in one scope and out-of-scope hints.
- [ ] Repeat import without duplicate obligations. Retag A to B and verify the proposed route change is visible without moving A’s decisions or rewriting its spec.

Next in sequence · [006B Live analyst evaluation](006B-Live-analyst-evaluation.md)
