# 008 · Helper workshop

Reuse a verified capability before creating one. Keep business expectations readable in the ticket spec.

**Requires** [007 Application discovery](007-Application-discovery.md)

Read [the design](03-suite.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/helper.ts` — CapabilityRequest, HelperDescriptor and HelperProposal.
- `packages/helpers/src/catalog.ts` — TypeScript export index and reuse search.
- `packages/helpers/src/author.ts` — Narrow helper job and patch validation.
- `packages/helpers/src/graph.ts` — Import edges, dynamic dependencies and affected tests.
- `packages/helpers/prompts/helper.md` — Typed API, side effects and cleanup requirements.
- `tests/engine/helpers.test.ts` — Duplicate requests, API changes and dependent execution.

## Decisions and interface

A capability request describes the desired user action, typed arguments, preconditions, allowed effects, cleanup and callers. A descriptor records export path, signature, observed behavior, owning app, verification build and content digest. Match by semantics and scope before names.

Keep one-off interactions inline. Extract a shared action after a second genuine caller or earlier for complex setup. Proposals target the consumer's tests/support directory. Keep approved dependency and package changes separate.

## Seed selection

Consume [discovery](007-Application-discovery.md#local-discovery) inventory seeds for the selected suite, app and role. Each entry names the exported helper, starting state, viewable and editable screens, locks and cleanup capability. Confirm these declarations after provisioning.

Prefer the project’s approved seeding helper and fresh, isolated records. Existing DEV and TEST data can be inconsistent. Avoid assuming a record is suitable solely because it exists. Discover supported starting states, required roles, fields still editable, transitions that lock earlier screens and cleanup capabilities. Follow the [application profile](003-Application-profiles.md) lease and write controls. Never execute an arbitrary script found in a repository.

- [x] For each scenario, choose the furthest supported seed that leaves every required action possible. Check the actual permissions and state after setup. If Screen 2 is locked by Screen 4, an edit requires an earlier seed. A read may still work.
- [x] When later checks depend on the edit, carry that same record forward. When states conflict, isolate the records. Parallelize only independent work with compatible leases and permissions. Preserve cleanup receipts.
- [x] If the helper cannot prepare a valid starting point, try a permitted UI or API setup. Report the specific missing prerequisite when setup is exhausted. Never modify an arbitrary existing record or count seeded state as execution of the AC.

## Build in order

- [x] Index exports and imports without executing consumer modules. Look for an existing action with compatible semantics. Verify a candidate with a focused call.
- [x] If none fits, create a helper job with observed locators and expected caller shape. Require a typed API, example, positive check and failure case.
- [x] Reject unrelated file edits, hidden outcome assertions, arbitrary delays, silent catches and changes to global state outside fixture ownership.
- [x] Stage patches by base digest under a path lease. If a competing proposal lands first, re-resolve the capability and update callers.
- [x] Build the reverse dependency graph. Run focused checks and every transitive caller in isolation. Widen to all relevant projects when dynamic imports are unresolved.

## Automated acceptance checks

- [x] Use both miniature tickets to verify one search action serves two independent specs. A changed action selects both callers.
- [x] A reader-only helper cannot satisfy an editor action. A name match without compatible behavior is rejected.
- [x] Concurrent proposals yield one accepted export. A failing dependent blocks the change without modifying the approved copy.
- [x] Reject missing, unused and shadowed bindings even when an unrelated dynamic import widens selection.
- [x] Recover after a worker exits during checking. Converge on one compatible draft across different proposed paths and parameter names.
- [x] Retain a redacted setup diagnostic and cleanup receipt when permission inspection fails.
- [x] Discover controls in Chromium, select and stage a missing helper, run two dependent specs and confirm focused reuse.

## Local workshop

Use `@tickettest/helpers` from the workspace. The [acceptance tests](../tests/engine/helpers.test.ts) show the API. Run `npm test` for engine checks and `npm run test:browser` for Chromium.

1. Supply the complete approved source map with suite-relative paths, all spec entry points and any additional fixture edges. `catalog` reads directly exported named functions and function-valued variables. `resolveCapability` compares reviewed descriptors using stable action labels, ordered argument types, build, app, suite, role, preconditions, effects and cleanup. Supply a focused call against that build. Inspect the returned reasons and follow the reuse, inline or author decision.
2. For authoring, propose a `tests/support/<name>.ts` path per shared action. Pass `author` the ticket's sessions Broker, approved routes and observed locator/operation pairs. Only single-function Playwright actions with typed arguments, navigation, exact role locators, click and fill are supported for new patches. Keep more complex fixture code under project review.
3. Call `stage` with the proposal. The trusted host binds each requested spec to the returned export path and name in memory. Each requested spec must contain a call TypeScript can resolve to the winning function in the supplied source map. Dependency widening never substitutes for this check. It must run each supplied snapshot in fresh isolation across all relevant projects and confirm the positive case, expected failure and every selected spec. Treat proposed examples and checks as data. Never dispatch unreviewed code to trusted-local replay. Unresolved imports widen selection to the entire supplied spec list.
4. Review the returned files before any promotion. The private draft in `.tickettest/helpers/` is keyed by path and base digest. SQLite reserves the scoped action and then its path. The OS releases reservations when a worker exits. A competing new proposal rechecks a compatible winning draft with its own callers even when it requested another filename. Edits to approved files stay bound to their original path and digest. Retire rejected drafts explicitly.
5. Call `withSeed` once per compatible journey using discovery hints and allowed starting states from earliest to latest. The trusted target adapter maps each approved helper name to one record kind, including any permitted UI or API fallback. Inspect the owned record's actual permissions, locks, state and cleanup. Keep dependent steps in the execution callback. Separate conflicting scenarios and use separate target instances and accounts for independent parallel work. A result without `value` reports setup gaps only. Preserve receipts on success and on errors. Setup errors identify the helper, state and failed step. Use non-sensitive fixture diagnostics. The workshop redacts recognized secrets and keeps only the first 240 characters of the first line.

## Definition of done

The catalog can explain a reuse decision, stage a missing capability and identify every caller that must be rechecked. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Cross-application abstraction by default, automatic dependency installation and making helper proposals permanent without review.

Next in sequence · [009 Spec generation](009-Spec-generation.md)
