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

- [x] Test [Case 5](006B-Live-analyst-evaluation.md#case-5-review-decisions) with and without collections. Plant secrets, scripts and a foreign target in fixtures. Assert no execution, disclosure, cross-app reuse or unapproved requests.

- [x] Inventory approved [seed helpers](008-Helper-workshop.md#seed-selection) and identify where progress makes previous screens read-only. Distinguish permission to view from permission to edit. Pass these constraints to scenario planning.

## Build in order

- [x] Inventory existing tests and fixtures statically. Recheck a matching journey against the current target before charging a model call.
- [x] Provide navigate, inspect, fill-from-handle, click and stop operations. Check allowed destinations, role, side effects and remaining budget on every step. Enforce egress outside the browser too.
- [x] Capture accessible names, roles and state changes. Prefer scoped semantic locators. Require unique matches and record frame boundaries.
- [x] Stop after a repeated state without progress or 40 actions per ticket by default. Support a sanitized user recording when exploration stalls.
- [x] Persist useful paths and negative observations privately. Invalidate stale entries per build or role. Never rewrite the approved outcome to match the page.

## Automated acceptance checks

- [x] A second search ticket reuses a verified path without a scout call. A changed role forces a new check.
- [x] Two matching buttons trigger disambiguation. A framed form records the correct frame path. Unsupported canvas UI produces a gap.
- [x] Block disallowed redirects, download requests and unapproved writes. Verify no private form values enter the model input or app map.

## Local discovery

Use [discover](../packages/discovery/src/broker.ts) from `@tickettest/discovery` once per ticket. Supply the suite root, an ApplicationTarget, a caller-owned Playwright browser, the verified contract and a plan per action. Pass the optional 006C verification entries and 006A findings directly. The author receives the original assertion, matching evidence, inventory, permitted network observations and a journey or gap. A visible goal identifies where to check the assertion. It supplies no verdict.

The trusted suite supplies each plan's app, suite, approved claim ID, project, role (`public` for anonymous access), permitted routes and reviewed semantic controls. Include frame titles from outermost to innermost and an optional named region or form. Grant click or a specific fill handle separately. Provide values only through the private handles map. The goal and control names must be stable, non-sensitive labels. Use `:record` for an owned record. Never put account data or private values in labels, route literals, or handle names.

A plan can use a sanitized recording of ScoutAction objects or a sessions Broker with a scout route. Element IDs start at `e0` in plan order and become available only on observed controls. The broker checks current uniqueness and permissions again on replay. Add an explicit request plan for direct HTTP observations. The context request fixture shares browser cookies. A write also needs a matching method and owned route in `write`, an isolated disposable target and a provisioned record with cleanup. A GET must be safe to repeat. Include all required resource paths in the browser allowlist.

Supply optional source roots with exact approved relative file paths and matching app, suite and role. Inventory supports literal JS/TS routes, simple Playwright action sequences, relative OpenAPI JSON paths and static Bruno request blocks. Dynamic dispatch, scripts, private environment resolution, custom request bodies and arbitrary query strings are outside this adapter. Treat inventory as suggestions. Seed permissions come from reviewed metadata checked against exported helpers and target capabilities. Pass the returned inventory with its suite, app and role in `binding` to [workshop setup](008-Helper-workshop.md#local-workshop).

Run `npm run test:browser` for [local acceptance](../tests/engine/discovery.test.ts). Keep `.tickettest/discovery/` private. Missing build identity disables reuse. Browser routing and checked HTTP calls constrain discovery traffic. Run only trusted sites and fixture adapters. These controls do not isolate arbitrary native code or provide a host firewall.

## Definition of done

The author receives a reproducible journey with scoped locators and evidence, or a precise missing capability for each planned action. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — General-purpose browser automation, solving anti-bot challenges and implementing app helpers.

Next in sequence · [008 Helper workshop](008-Helper-workshop.md)
