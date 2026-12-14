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

- [ ] For each scenario, choose the furthest supported seed that leaves every required action possible. Check the actual permissions and state after setup. If Screen 2 is locked by Screen 4, an edit requires an earlier seed. A read may still work.
- [ ] When later checks depend on the edit, carry that same record forward. When states conflict, isolate the records. Parallelize only independent work with compatible leases and permissions. Preserve cleanup receipts.
- [ ] If the helper cannot prepare a valid starting point, try a permitted UI or API setup. Report the specific missing prerequisite when setup is exhausted. Never modify an arbitrary existing record or count seeded state as execution of the AC.

## Build in order

- [ ] Index exports and imports without executing consumer modules. Look for an existing action with compatible semantics. Verify a candidate with a focused call.
- [ ] If none fits, create a helper job with observed locators and expected caller shape. Require a typed API, example, positive check and failure case.
- [ ] Reject unrelated file edits, hidden outcome assertions, arbitrary delays, silent catches and changes to global state outside fixture ownership.
- [ ] Stage patches by base digest under a path lease. If a competing proposal lands first, re-resolve the capability and update callers.
- [ ] Build the reverse dependency graph. Run focused checks and every transitive caller in isolation. Widen to all relevant projects when dynamic imports are unresolved.

## Automated acceptance checks

- [ ] Use both miniature tickets to verify one search action serves two independent specs. A changed action selects both callers.
- [ ] A reader-only helper cannot satisfy an editor action. A name match without compatible behavior is rejected.
- [ ] Concurrent proposals yield one accepted export. A failing dependent blocks the change without modifying the approved copy.

## Definition of done

The catalog can explain a reuse decision, stage a missing capability and identify every caller that must be rechecked. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Cross-application abstraction by default, automatic dependency installation and making helper proposals permanent without review.

Next in sequence · [009 Spec generation](009-Spec-generation.md)
