# 007 · Application discovery

Find repeatable user actions for an approved claim, recording only observations another test author can verify.

**Requires** [003 Application profiles](003-Application-profiles.md), [005 AI providers](005-AI-providers.md), [006 Ticket intelligence](006-Ticket-intelligence.md)

Schedule after [006C Autonomous evidence resolution](006C-Autonomous-evidence-resolution.md). Use its cited verification hints and remaining observable gaps alongside [006A repository findings](006A-Repository-intelligence.md). Only approved claims can drive discovery. Record observations without changing expected behavior or prompting for clarification. Discovery must also work with the approved contract alone when no source access is available.

Read [the design](03-suite.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/discovery.ts` — Observation, LocatorCandidate, ScoutAction and AppMapEntry.
- `packages/discovery/src/inventory.ts` — Existing project fixtures, routes and conventions.
- `packages/discovery/src/broker.ts` — Typed actions and browser boundary enforcement.
- `packages/discovery/src/map.ts` — Scoped lookup, freshness and invalidation.
- `packages/discovery/prompts/scout.md` — Bounded exploration and stopping rules.
- `tests/engine/discovery.test.ts` — Local multi-role site, frames, redirects and ambiguous controls.

## Decisions and interface

Discovery consumes the approved contract, verified target and known fixture capabilities. Each observation records app, route pattern, build, role, locale, viewport, frame, precondition, locator and evidence digest. Separate observed facts from suggested actions. Sanitize variable data before indexing.

Prefer deterministic inventory and cached journeys. A scout can request one typed action at a time against broker-issued element IDs. Never accept arbitrary JavaScript or unvalidated navigation from the model.

## API discovery

Search only approved paths for the selected suite and app. Include the QA repository when authorized. A separate permitted collection root, existing request fixtures, API specifications, route definitions and authorized network observations can provide equivalent hints. No fixed folder name or collection ownership is required. Distinguish absent, inaccessible and unsupported sources. Continue with available evidence without prompting the operator.

Treat Bruno as an optional static input. Extract permitted method, route template, parameter names and source anchors. Never execute collection scripts, resolve private environment values or copy credentials into model inputs. Reconcile hints with the selected target, allowed origins and role. Finding a request grants no permission to send it. Use existing Playwright fixtures for authorized execution and enforce the same write and cleanup controls as browser actions.

- [ ] Test [Case 5](006B-Live-analyst-evaluation.md#case-5-review-decisions) with and without collections. Plant secrets, scripts and a foreign target in fixtures. Assert no execution, disclosure, cross-app reuse or unapproved requests.

- [ ] Inventory approved [seed helpers](008-Helper-workshop.md#seed-selection) and identify where progress makes previous screens read-only. Distinguish permission to view from permission to edit. Pass these constraints to scenario planning.

## Build in order

- [ ] Inventory existing tests and fixtures statically. Recheck a matching journey against the current target before charging a model call.
- [ ] Provide navigate, inspect, fill-from-handle, click and stop operations. Check allowed destinations, role, side effects and remaining budget on every step. Enforce egress outside the browser too.
- [ ] Capture accessible names, roles and state changes. Prefer scoped semantic locators. Require unique matches and record frame boundaries.
- [ ] Stop after a repeated state without progress or 40 actions per ticket by default. Support a sanitized user recording when exploration stalls.
- [ ] Persist useful paths and negative observations privately. Invalidate stale entries per build or role. Never rewrite the approved outcome to match the page.

## Automated acceptance checks

- [ ] A second search ticket reuses a verified path without a scout call. A changed role forces a new check.
- [ ] Two matching buttons trigger disambiguation. A framed form records the correct frame path. Unsupported canvas UI produces a gap.
- [ ] Block disallowed redirects, download requests and unapproved writes. Verify no private form values enter the model input or app map.

## Definition of done

The author receives a reproducible journey with scoped locators and evidence, or a precise missing capability for each planned action. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — General-purpose browser automation, solving anti-bot challenges and implementing app helpers.

Next in sequence · [008 Helper workshop](008-Helper-workshop.md)
