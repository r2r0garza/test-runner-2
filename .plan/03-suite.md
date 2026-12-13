# 03 · Building a suite that survives the next release

## Plug in an app progressively

One universal login, data model or locator strategy would make the first demo easy and the second app painful. Start with the least configuration the journey needs. Keep the core ignorant of checkout, approvals, search and any particular design system.

| App | Minimum input | What the engine learns or imports |
|---|---|---|
| Public content site | Base URL and permitted origins | Navigation landmarks, links, public forms, locale |
| Authenticated SaaS | Role fixtures or guided login | Session expiry check, tenant identity, reusable journeys |
| Stateful workflow | Isolated tenant, provisioning and cleanup | Builders, operation IDs, preconditions, eventual consistency |
| Existing test repo | Playwright config, representative specs, documented setup | Conventions, fixtures, aliases, supported browser projects |
| Third-party or visual surface | Approved sandbox, stable observable or reviewed baseline | Explicit boundary of what the test proves |

Example version 1 profile for a writable preview, kept separate from the test code:

```json
{
  "version": 1,
  "app": "library",
  "targets": {
    "preview": {
      "baseURL": "https://preview.example.test",
      "allowedOrigins": ["https://preview.example.test"],
      "mode": "isolated-writes",
      "disposable": true,
      "tenant": "library-test",
      "fixtureModule": "./tests/support/library-fixtures.ts",
      "maxWorkers": 2
    }
  },
  "roles": ["reader", "editor"],
  "projects": ["chromium-desktop", "webkit-mobile"],
  "publish": "local-only"
}
```

Tracker and AI provider routing belong to phases 004 and 005. Profile loading checks the module path. Replay checks project names against Playwright before provisioning. See [local onboarding](003-Application-profiles.md#local-onboarding). A private local profile binds account IDs and secret references. No passwords in the shared profile. For replay, the normal Playwright config and fixtures resolve target and role inputs without loading the coordinator.

### Discovery should get cheaper on every ticket

1. Inventory existing tests, exported fixtures and role definitions. Prefer an existing app-supported setup path. Verify candidates against the actual target in isolation.
2. Give the scout a goal and a narrow action list. Capture the accessible structure, route pattern, element role, accessible name, frame and state before and after each useful action. Record build, role, viewport and language. Preserve uncertainty about unseen states.
3. Keep an app map of verified paths and their provenance. Revalidate on use. A candidate selector matching two elements is a request for context, never permission to click the first.
4. When browser discovery stalls, accept a user-recorded journey with secrets removed. Convert it into a readable draft with explicit assertions. A recording documents actions. It cannot decide what the user should have seen.

## Tests and durable evidence

Use [automation selection](009-Spec-generation.md#automation-selection) to choose existing, extended, new or temporary checks. Link the ticket to the exact assertions and retained evidence. Permanent files may serve several tickets. Include stable claim IDs in titles or annotations. Store the sanitized intent next to the suite. Generate the reverse index from calls and metadata. Keep sensitive ticket content in access-controlled storage.

- A story with AC1–AC4 can have several tests for AC2. The review must show each required assertion, including negative cases and role boundaries. A linked file alone is insufficient.
- An already covered ticket can select and rerun an existing test directly. Avoid duplicate wrappers and imports of specs for side effects.
- A bug gets the shortest reliable reproducer plus the expected correct behavior. Preserve a reported failing build if available. A story gets its required journey and any evidenced shared-path checks.
- If a ticket is blocked, preserve the contract and missing prerequisite. Never fabricate a passing placeholder. Completion requires real execution and retained assertion evidence for every required behavior. A genuinely unobservable issue remains open for a decision.

Example coverage ledger for the miniature:

| Ticket / claim | Preconditions | Key assertion | Falsification | Disposition |
|---|---|---|---|---|
| Books 42 / AC1 | Only Atlas is visible | Clear changes heading and reload restores three titles and empty field | Clear retains query | Pass on fixed site |
| Library 17 / BUG1 | Punctuation title and near match seeded | Literal heading, decoded URL and exact result after reopening | Raw query concatenation or wrong result on revisit | Pass on fixed site |

The proof covers the named faults. The bookmark mutation keeps the initial result and query string correct but serves the wrong book on a repeat visit. This distinguishes submit coverage from bookmark coverage.

## The helper workshop

Start inline. Extract when two journeys share a meaningful action, or earlier when setup requires careful lifecycle management. Prefer a small typed function to a hierarchy of page objects. Keep assertions about the ticket in the spec. Helpers may assert their own prerequisites.

For example, the first search test needs three lines. The second needs the same three. The author asks for a search capability with a Page and literal string, expected navigation, allowed side effects and a list of callers. The coordinator searches names, signatures and behavior examples. It finds [this action](example/support/library.ts) or starts a helper session.

A helper proposal must include the smallest typed API, observed selectors, preconditions, side effects, cleanup, one successful call and a failure case. Run its focused checks and every dependent spec before acceptance. If two authors propose it concurrently, reconcile the first accepted version and regenerate the second caller. Keep helpers inside the app until reuse across applications is demonstrated.

For [ticket verification](01-intake.md#full-ticket-verification-and-targeted-regression), include every ticket behavior and only path-linked regressions. Apply the broader selection rules below to suite maintenance and CI.

Keep a generated dependency graph from imports plus explicitly declared dynamic fixtures. Unknown dynamic dependencies widen selection to the whole suite. Changing a helper triggers all transitive callers. Changing a contract triggers its ticket. Changing global config, auth, data lifecycle or an unmapped route triggers the full relevant project. Run a periodic full suite to detect selection misses.

## Execution rules

- Use fresh browser contexts and worker-scoped disposable accounts where safe. Namespace mutable records by run, ticket, worker and attempt. Verify the role and tenant before actions. Use setup APIs for preconditions unless setup itself is under test.
- Teardown is idempotent and scoped to the issued lease. Track cleanup failures independently and stop reusing contaminated accounts. A janitor can reclaim expired test records by explicit ownership.
- Prefer role, label and scoped text locators, then app-owned test IDs. Use frame locators for embedded UI. Request an observability improvement for inaccessible controls. Avoid sleep calls, arbitrary indexes, silent fallbacks, broad catch blocks and network-idle guesses.
- Assert observable business outcomes with bounded retries on the condition. For durable changes, reopen or reload. For eventual consistency, poll the specific projection with a documented deadline. For absence, establish the page has finished loading and a positive control is present first.
- Pin locale, timezone, seed, viewport, browser and feature flags where relevant. For visual claims use reviewed project-specific baselines, stable rendering and narrow masking. Never refresh snapshots automatically after a failure.
- Keep real end-to-end behavior distinct from mocked integration tests. Label substituted dependencies in the report. A stubbed payment response cannot prove the payment provider worked.

## How a candidate earns trust

1. **Static checks.** Validate imports and file ownership, type-check, lint, collect exact IDs and reject focused, empty, skipped, expected-failure or assertion-free candidates. Verify every required claim maps to a meaningful check. Human review handles semantics that static analysis can't establish.
2. **Control.** Verify build, role, flags, fixture and a cheap nearby action. A failed login provides no evidence about checkout.
3. **Sensitivity.** Run unchanged code against known bad and candidate builds with equivalent data. Verify the bad build fails at the promised assertion. If unavailable, introduce a reversible, controlled fault in an isolated fixture or use a contrasting input. Label simulated evidence separately. If neither is possible, explicitly mark sensitivity unproven.
4. **Repeatability.** Suggested promotion default is three clean first attempts on fresh data in the primary project and one on each additional required project. Randomize order and test worker isolation. Run with zero retries for qualification. A later diagnostic pass cannot erase the initial failure.
5. **Review.** Show the source excerpt, exact test, contrasting evidence and any remaining gaps. Require review for changed expectations, shared helpers, baseline changes, incomplete proof and new write capabilities. Replay the accepted files from a clean checkout without model or tracker access.

| Observation | Report and next action |
|---|---|
| Baseline fails at expected assertion, candidate passes | Fix verified for the exercised matrix |
| Both pass | Current behavior covered, historical reproduction unconfirmed |
| Both fail at the same promised outcome with controls passing | Defect candidate. Keep the red spec and request triage |
| Baseline passes, candidate fails | Regression candidate. Preserve first-failure evidence |
| Mixed results on identical inputs | Unstable. Investigate isolation, timing and app behavior |
| Control, environment or cleanup fails | Inconclusive or contaminated. Repair the prerequisite and rerun |

### Failure is a useful deliverable

A run packet contains a replay command when the test is retained, a [private evidence reference](010-Verification.md#temporary-verification-evidence) for temporary runs, spec and build digests, fixture seed, project, claim ID, expected and observed result, first failing step, last good run, redacted screenshot and restricted trace link. Group related failures by first broken prerequisite while retaining all affected ticket IDs.

For confirmed open defects, store an owner, exact failing assertion signature, review date and issue link outside the spec. Run these specs unchanged in a separate lane. Unexpected success requests removal from that lane. A different failure or expired exception demands triage. The dashboard must show genuine failures, skipped work and incomplete evidence separately.

A model may suggest a locator repair after comparing the last successful and current observations. Recheck identity and rerun controls and dependent specs. Never weaken an assertion, change roles, increase timeouts, add retries, update a baseline or edit an expectation simply to obtain a pass. Require a reviewed behavior change for a changed promise.
