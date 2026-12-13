# 002 · Playwright runtime

Execute ordinary Playwright specs and preserve enough structured evidence to tell a failed assertion from a failed test environment.

**Requires** [000 Foundation](000-Foundation.md), [001 Core engine](001-Core-engine.md)

Read [the design](02-engine.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/run.ts` — ImmutableBundle, TargetRef, Matrix, Attempt and RunReport.
- `packages/runner/src/playwright.ts` — Local Playwright resolution, inventory and execution.
- `packages/runner/src/reporter.ts` — Per-project results, errors, attachments and timings.
- `packages/runner/src/isolation.ts` — Worker capability checks and disposable run directories.
- `tests/engine/runtime.test.ts` — Integration harness for .plan/example and negative suites.

## Decisions and interface

Implement Runner.run(bundle, target, matrix). The bundle pins inputs by digest. Expected inventory lists spec path, project and stable test ID. Preserve raw status, retry index, failure location and assertion label for each attempt. Derive a verdict only after reconciling expected and observed inventory. A process exit code alone cannot establish success.

Start with trusted local fixtures. Require a verified isolation backend before loading generated or unfamiliar code, including config imports and test listing. Expose this distinction as a capability in doctor.

## Build in order

- [x] Resolve the local Playwright package from the selected suite. Respect existing config and projects. Avoid downloading executables during a run.
- [x] Add minimal replay by path. Collect inventory with the same selection parameters as execution. Enforce zero retries and forbid focused tests for qualification.
- [x] Write structured results to a private run directory. Validate attachment paths, record build and browser identity and keep sensitive traces out of public logs.
- [x] Preserve the first failure and worker-level errors. On timeout cancel the worker tree, await teardown and mark missing results incomplete.
- [x] Run the miniature from a temporary copy with its own lockfile. Use its existing proof harness as a control for the new reporter.

## Automated acceptance checks

- [x] Both miniature specs pass separately and together on the fixed site. Each fault fails only its intended assertion.
- [x] Empty selection, skip, expected failure, focus, missing project, worker crash or malformed report cannot produce a clean verdict.
- [x] Replay a trusted fixture without credentials, tracker access, model providers or an existing journal.

## Follow-up for temporary verification

The current reporter records attachment metadata and the worker removes disposable output. Implement [video retention for temporary runs](010-Verification.md#temporary-verification-evidence) before enabling this mode. Include positive and negative controls in `tests/engine/runtime.test.ts`. Keep the existing isolation requirements.

Extend reporting for [grouped scenarios](010-Verification.md#grouped-scenarios-and-captioned-evidence) with per-assertion events and recording offsets. Check caption alignment, playback and evidence survival on both success and failure.

## Definition of done

The CLI and plain Playwright agree on the miniature. Every attempted project has either complete evidence or an explicit infrastructure error. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — AI diagnosis, baseline policy and running untrusted code on an unrestricted host.

Next in sequence · [003 Application profiles](003-Application-profiles.md)

## Local replay

After `npm ci` and `npm run build` in the engine workspace, use an already installed, trusted suite with its own local `@playwright/test` and browser. The example setup is in [the miniature README](example/README.md).

```text
node packages/cli/tickettest.mjs replay .plan/example --trusted-local tests/gh-library-17.spec.ts
```

Add more suite-relative paths to run them together. Repeat `--project=name` to select named projects. Omitting the flag uses the suite's projects. Only pass `--trusted-local` after reviewing the entire suite, including dependencies, config and web server commands. Listing executes code. The CLI prints a public summary and exits 0 for passed, 1 for assertion failure or 2 for incomplete evidence or invalid input.

For private structured evidence, import `pinLocal` and `PlaywrightRunner` from `@tickettest/runner`. Pass `pinLocal(root)`, `{ build: null }` and `{ paths, projects: [], timeoutMs: 60000 }` to the runner's `run` method. A null build means unverified. The optional target URL is passed through PLAYWRIGHT_TEST_BASE_URL and the miniature's DEMO_URL. Config can override the base URL. Keep report errors and attachment metadata private. Temporary artifacts are removed after collection.

Run `npm test` for the engine and negative suites. Run `npm run test:browser` with Chromium already installed for the pinned Playwright version to include the independent control and browser comparisons. Fixture setup uses the miniature lockfile and npm's offline cache populated by the workspace install.

### Ubuntu 26.04 ARM64

Playwright 1.58.2 lacks a Chromium download entry for Ubuntu 26.04 ARM64. On the tested VM, the following command installed Chromium revision 1208 using the Ubuntu 24.04 ARM64 fallback. This assumes the required system libraries are already present.

```bash
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-arm64 node node_modules/@playwright/test/cli.js install chromium
npm run test:browser
```

Keep the override scoped to installation. Both browser checks passed on this VM without a runtime override. Playwright still marks the OS as unsupported.
