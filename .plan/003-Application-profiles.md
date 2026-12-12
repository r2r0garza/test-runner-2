# 003 · Application profiles

Connect a new application by configuration first. Add app-owned fixtures when a journey needs authentication, controlled data or cleanup.

**Requires** [002 Playwright runtime](002-Playwright-runtime.md)

Read [the design](03-suite.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/target.ts` — Target profile, constraints, role, lease and cleanup schemas.
- `packages/targets/src/profile.ts` — Profile loading, capability matching and build verification.
- `packages/targets/src/fixtures.ts` — Provisioning, role checks and cleanup receipts.
- `packages/cli/templates/testing/project.json` — Public-site starter profile with local publication only.
- `packages/cli/templates/tests/support/session.ts` — Standalone Playwright fixture for a role-bound session.
- `tests/engine/targets.test.ts` — Public, authenticated and writable target fixtures.

## Decisions and interface

Implement Target.verify(), provision(plan, lease) and release(lease) from the architecture. Version public configuration separately from private local identity references. Bind a lease to a verified target, tenant, role, run, worker, attempt and expiry. Only opaque handles enter the journal.

Support three onboarding levels. A URL enables public reading. An app-supplied session fixture or guided headed login enables role-specific tests. A data adapter with verified deletion enables isolated writes. Existing project fixtures remain usable without adopting the template.

## Build in order

- [ ] Implement minimal init. Detect an existing config, preview changes and refuse unrequested overwrites. Resolve project aliases and allowed origins.
- [ ] Probe the build and a cheap positive control. Record unknown build identity explicitly. Match required projects, roles and capabilities before provisioning.
- [ ] Validate session identity and tenant after login. Keep auth state private and short lived. Expired sessions request reauthentication without exposing the credential.
- [ ] Namespace created records by lease. Record ownership before writes, reconcile uncertain outcomes, and clean in reverse creation order even on cancellation.
- [ ] Restrict writes to declared disposable targets. Stop scheduling work on a contaminated account until cleanup is confirmed.

## Automated acceptance checks

- [ ] The public fixture needs only a URL. An authenticated fixture rejects the wrong tenant and an expired session.
- [ ] Two parallel workers create distinct records. Repeating cleanup cannot delete a pre-existing record.
- [ ] A missing build ID prevents a verified build comparison. An unsupported role blocks before app mutation.

## Definition of done

Two applications with different session models use the same runner and their own portable fixtures. Teardown failures remain visible. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Universal login scripts, production writes and application-specific knowledge in the core.

Next in sequence · [004 Ticket providers](004-Ticket-providers.md)
