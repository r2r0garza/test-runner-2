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

- [x] Implement minimal init. Detect an existing config, preview changes and refuse unrequested overwrites. Resolve project aliases and allowed origins.
- [x] Probe the build and a cheap positive control. Record unknown build identity explicitly. Match required projects, roles and capabilities before provisioning.
- [x] Validate session identity and tenant after login. Keep auth state private and short lived. Expired sessions request reauthentication without exposing the credential.
- [x] Namespace created records by lease. Record ownership before writes, reconcile uncertain outcomes, and clean in reverse creation order even on cancellation.
- [x] Restrict writes to declared disposable targets. Stop scheduling work on a contaminated account until cleanup is confirmed.

## Automated acceptance checks

- [x] The public fixture needs only a URL. An authenticated fixture rejects the wrong tenant and an expired session.
- [x] Two parallel workers create distinct records. Repeating cleanup cannot delete a pre-existing record.
- [x] A missing build ID prevents a verified build comparison. An unsupported role blocks before app mutation.

## Definition of done

Two applications with different session models use the same runner and their own portable fixtures. Teardown failures remain visible. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Universal login scripts, production writes and application-specific knowledge in the core.

Next in sequence · [004 Ticket providers](004-Ticket-providers.md)

## Planned team configuration

[006A per-app configuration](006A-Repository-intelligence.md#per-app-configuration) will reuse this target schema from a team app file. The commands below use the current standalone suite profile.

## Local onboarding

Run after building the workspace. Replace `tickettest` with `node packages/cli/tickettest.mjs` when using the checkout.

```sh
tickettest init ./suite --target https://preview.example.test --name library --dry-run
tickettest init ./suite --target https://preview.example.test --name library
tickettest doctor ./suite
tickettest replay ./suite --trusted-local --against preview tests/catalog.spec.ts
```

Init writes [the public profile](../packages/cli/templates/testing/project.json). Add `--session` to also copy [the optional Playwright fixture](../packages/cli/templates/tests/support/session.ts). Existing files block the entire selection unless you request `--force`. Plain replay without `--against` still uses the suite's own config. Review trusted code and confirm its base URL before replay. Origin checks cover engine probes. Trusted app code and browser traffic are outside that boundary.

The base GET must succeed without redirection. Use a public landing URL and optionally set `control` to another inexpensive path that must return success. The default `buildHeader` is `x-build-id`. Use only a public deployment identifier. Missing evidence yields `build: null` and an unknown comparison. Set `projects` to exact Playwright names and optionally `aliases` to a map like `{"desktop":"chromium-desktop"}`. Listing verifies the selection before login.

### Role sessions

[Discovery](007-Application-discovery.md#local-discovery) reads the active lease through `activeSession` and calls `verifySession` with current browser storage before actions. The adapter must support repeated identity checks throughout a lease. Keep the returned storage state inside the trusted runner.

Set top-level `roles` to e.g. `["reader"]`. Set the target's `mode` to `authenticated`, `tenant` to the expected tenant and `fixtureModule` to a workspace-relative Node-loadable module such as `./tests/support/app.mjs`. Keep `testing/identities.local.json`, `.tickettest/` and session files private and ignored by version control. The independently versioned local file looks like this.

```json
{
  "version": 1,
  "targets": {
    "preview": {
      "reader": { "account": "fixture-reader", "secretRef": "READER_LOGIN" }
    }
  }
}
```

The module default export implements [FixtureFactory](../packages/targets/src/fixtures.ts). It receives the URL, origins, role, tenant and identity reference. Resolve any secret privately inside the app. Return `login()` to obtain Playwright storage state and `identify(state)` to query the app for the actual account, role, tenant and expiry in epoch milliseconds. The optional `guidedLogin(url, signedIn)` helper opens headed Chromium and waits for an app-defined signed-in landmark. Close app-owned resources and bound network waits inside the adapter. Never log session state.

Add `--role reader` to replay. Each authenticated invocation uses one Playwright worker. The temporary file at `TICKETTEST_SESSION` contains `state`, `expires`, `role`, `tenant`, `lease` and `records`. Import `test` from the template or consume this file from your own fixture. Plain Playwright can use the same format supplied by your private setup. The CLI removes the file at teardown. The browser test exercises both cookie and local storage sessions.

### Isolated data

Only on a disposable deployment, set `mode` to `isolated-writes` and `disposable` to `true`. Supply a `data` adapter. Repeat `--record kind` for distinct requested fixtures. Create conditionally using the supplied lease and operation ID as the namespace and ownership tag. Implement authoritative lookup returning `owned`, `foreign`, `absent` or `unknown`. Use `unknown` while a write could still commit. Enforce ownership atomically inside `deleteOwned`. The CLI retains opaque operation handles in `.tickettest/targets.sqlite` for reconciliation and verifies deletion independently.

A teardown failure makes replay incomplete even when assertions passed. Stop the original worker before recovering a failed or expired lease. Use the same workspace, target, tenant, role and account.

```sh
tickettest cleanup ./suite --trusted-local --against preview --role reader
```

The cleanup command signs in again and reconciles recorded operations in reverse order. Unresolved operations keep the account blocked. Preserve the ledger until cleanup is confirmed.
