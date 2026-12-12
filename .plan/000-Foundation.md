# 000 · Foundation

Make an empty checkout installable, testable and safe to run in a new or existing project. Establish a tiny CLI that later phases can extend.

**Requires** None. Start here.

Read [the design](02-engine.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `package.json` — Private npm workspace root, pinned tooling, lockfile and portable scripts.
- `tsconfig.json` — Strict TypeScript, ESM, Node module resolution and shared compiler settings.
- `packages/cli/src/main.ts` — The tickettest binary, version, help and minimal doctor.
- `packages/contracts/src/index.ts` — Versioned runtime schemas, inferred types, IDs and diagnostic codes.
- `packages/platform/src/process.ts` — Executable resolution, argument arrays, output limits and cancellation.
- `packages/platform/src/paths.ts` — Workspace containment, portable names and atomic file writes.
- `tests/engine/foundation.test.ts` — Install, CLI, schema, path and subprocess checks.

## Decisions and interface

Use Node 24 as the initial development baseline, npm workspaces, TypeScript, Zod and the Node test runner. Pin exact compatible versions in the lockfile. Each package owns its package.json and build output. Compile before running tests. Keep engine tests outside the consumer's Playwright test discovery.

Use a schema version and stable opaque IDs across boundaries. Start with ProjectConfig, TicketRef, ArtifactRef and Diagnostic. A diagnostic carries code, safe message, retryability and optional remediation. Add domain schemas when their phase lands. The CLI depends on libraries. Libraries never import the CLI. Consumer specs may import Playwright and team-owned support code only.

## Build in order

- [x] Create the workspace, .gitignore and package-lock.json. Keep .plan/example independent. Exclude .tickettest, auth state, outputs and local profiles from source control.
- [x] Expose npm run build, npm run check and npm test. Use Node APIs for discovery and cleanup. Run the compiled CLI in tests with process.execPath.
- [x] Load testing/project.json from an explicit root. Reject unsupported versions and unknown policy fields. Keep private account bindings out of shared config.
- [x] Resolve native programs or JS entry points without shell interpolation. Return actionable errors for unavailable tools or unsafe shims. Bound stdout and stderr separately.
- [x] Add Linux, Windows and macOS build and unit jobs in .github/workflows/engine.yml. Use npm ci and the same commands locally.

## Automated acceptance checks

- [x] A fresh npm ci, build, check and test succeeds. Help and version work outside a configured app.
- [x] Run a child in a path containing Unicode and spaces. Check literal arguments, nonzero exit, timeout and output truncation.
- [x] Reject traversal, symlink escapes and case collisions. A malformed config exits 2 without writing project files.

## Definition of done

The workspace builds, the CLI reports its version and every later package can reuse the same contracts and portable launcher. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Tracker or AI installation, browser downloads and database setup.

Next in sequence · [001 Core engine](001-Core-engine.md)

Phase 005 extends the portable launcher with optional UTF-8 `input` and `supervise` for process-tree cancellation and timeout. Existing calls keep their original defaults. See the [session tests](../tests/engine/sessions.test.ts).

The optional `npmPackage` launcher argument allows a known global npm package to supply a package-contained JavaScript entry point when only Windows shims are present. See [provider verification](005-AI-providers.md#provider-verification).
