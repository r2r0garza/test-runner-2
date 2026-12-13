# 02 · The coordinator and its workers

## Small core, replaceable edges

Start with a Node CLI, a local SQLite journal, content-addressed artifact files and a pool of disposable workers. Use one coordinator per workspace. Keep project policy, approved contracts, helpers and specs in version control. Keep session inputs, auth state, private snapshots and traces out. A separate test repository works for black-box sites. Adopt an existing Playwright project when available.

```text
team-project/
  testing/project.json                 host aliases, profiles, limits, owners
  testing/contracts/<ticket>.json      reviewed, sanitized promises
  testing/decisions/<ticket>.md        scoped clarifications
  tests/tickets/<scope>/<id>.spec.ts   durable entry points
  tests/support/                       fixtures, app actions, data builders
  tests/scenarios/                     optional shared behavior
  playwright.config.ts
  .tickettest/                         ignored journal and ephemeral artifacts
```

Do not introduce a second testing language. A contract is a traceability record. Playwright code is the executable source. The engine can index hand-authored specs and offer surgical diffs without overwriting user edits.

### Minimal ports

```ts
interface Tracker {
  probe(profile: Profile): Promise<IdentityAndGrants>
  resolve(input: string): AsyncIterable<TicketRef>
  capture(ref: TicketRef, previous?: Cursor): Promise<Snapshot>
}
interface Session {
  probe(): Promise<Capabilities>
  propose(job: RedactedJob, signal: AbortSignal): Promise<Proposal>
}
interface Target {
  verify(): Promise<BuildAndPolicy>
  provision(plan: DataPlan, lease: Lease): Promise<FixtureHandles>
  release(lease: Lease): Promise<CleanupReceipt>
}
interface Runner {
  run(bundle: ImmutableBundle, target: TargetRef, matrix: Matrix): Promise<RunReport>
}
```

Each plugin declares protocol version, capabilities and a compatibility probe. Reject unsupported combinations at planning time. File import, a manual proposal inbox, a static URL target and Playwright are sufficient for a no-model installation. Contract-test every adapter against recorded, sanitized fixtures.

## Durable execution

| Stage | Durable output | Exit check |
|---|---|---|
| Register | Ticket identity and verification obligation | Unique obligation and owner assigned |
| Capture | Snapshot and access gaps | Required evidence available or explicitly unresolved |
| Interpret | Behavior contract and coverage plan | Every requirement mapped, conflicts routed |
| Discover | Observed routes, locators, roles, data prerequisites | Each planned action supported or blocked |
| Author | Test selection, optional patch or temporary bundle, dependencies and hashes | Claims mapped and writes confined to allowed files |
| Check | Type-check, lint, test inventory and isolated run bundle | Exact expected test IDs collected, no skips |
| Prove | Per-project attempts, failure anchors, build IDs and cleanup receipts | Evidence meets lane-specific rules |
| Review | Contract diff, test diff, run evidence and decision | Inputs still current and review recorded |
| Promote | Ticket-to-evidence index and any approved file changes | Evidence persisted before cleanup, permanent changes replayed from clean checkout |

Each stage can stop as **needs decision**, **needs access**, **needs environment**, **budget exhausted** or **failed**. Resume from the earliest invalidated input. Store independent axes for authoring state, execution verdict and publication. A confirmed defect can have an accepted spec, a failing verdict and no external publication.

Journal tables include tickets, snapshots, contracts, obligations, dependencies, jobs, attempts, leases, artifacts and decisions. Each event records job ID, stage, actor, input digest, output digest, attempt and timestamp. Persist the blob before committing its reference. A crash can leave an unreferenced blob for garbage collection. Never mark a stage complete before its output exists.

Claim work transactionally with an expiring lease and fencing counter. Discard late results from old counters. Serialize edits per ticket, lock shared helper changes by path and compare file hashes before applying. On crash, reconcile outstanding fixture leases before retrying. Never repeat an uncertain purchase or send action. Check its operation ID or request human reconciliation.

Cache pure transformations by input and tool/schema version. A saved model proposal is a versioned draft. Reuse an approved draft by digest. Always execute a requested fresh run. Key evidence by spec and helper hashes, lockfile, browser, target build, flags, locale, seed and role. Report unverified builds as such. Never equate a PR head with a deployed build without evidence.

## Give sessions narrow jobs

| Role | Receives | May return | Cannot decide |
|---|---|---|---|
| Analyst | Sanitized source excerpts and product decisions | Atomic claims with citations, contradictions and questions | Which conflicting rule wins without authority |
| Scout | Approved actions, redacted accessibility snapshots and app map | Next bounded action or observed locator candidates | Credentials or new allowed origins |
| Author | Frozen contract, observations and helper signatures | Spec patch and coverage map | A revised expectation |
| Helper author | Missing capability, call sites and fixture conventions | Small helper patch, usage example and focused tests | Global config or new dependencies |
| Critic | Contract, candidate diff and evidence | Counterexample, missing assertion or concrete concern | Passing verdict |
| Diagnostician | Sanitized failure packet and last good comparison | Ranked hypotheses and a proposed next experiment | Muting a test or merging a repair |

These are job types, not six mandatory model calls. Start with analyst and author. Use scout only for unknown UI, helper author only on a genuine gap, critic for changed shared code or high-risk behavior, diagnosis on demand. Bind a provider per role. Keep continuity in files with explicit provenance, never in a required chat history.

Example author job, with references resolved by a scoped broker:

```json
{
  "protocol": 1,
  "role": "author",
  "inputs": ["contract:GH17@6", "observation:search@2", "helper:search@1"],
  "allowedWrites": ["tests/tickets/library/17.spec.ts"],
  "requiredClaims": ["BUG1"],
  "limits": {"seconds": 90, "bytesOut": 64000},
  "return": "SpecProposal/v1"
}
```

A useful instruction to the author is “Make BUG1 fail if punctuation disappears. Use the observed form and shared search action. Return a patch, an assertion-to-claim map and unresolved prerequisites. If the title fixture is unavailable, report the gap.” The coordinator validates schema, paths, cited IDs, dependencies and output bounds. A format error gets one bounded correction. An invalid assertion needs evidence or review.

### Noninteractive providers

Implement separate argv and response codecs for [Codex exec](https://developers.openai.com/codex/noninteractive/), [Claude Code print mode](https://code.claude.com/docs/en/cli-reference) and [Copilot CLI prompt mode](https://docs.github.com/en/copilot/reference/cli-command-reference). Example argument arrays after the executable:

```json
{
  "codex": ["exec", "--ephemeral", "Read job.json and return only the requested JSON."],
  "claude": ["-p", "Read job.json and return only the requested JSON.", "--output-format", "json"],
  "copilot": ["-p", "Read job.json and return only the requested JSON."]
}
```

These illustrate invocation only. Probe installed versions, permitted file access, noninteractive behavior, response envelopes and tool controls with a harmless canary. Parse provider metadata separately from the proposal. Require a single schema-valid payload, successful exit and complete stream. Reject unrecognized formats. Use a private job directory with sanitized inputs and no inherited project hooks. If file reading isn't available, use supported stdin or a provider API. Keep ticket text out of command arguments. Don't grant unrestricted tool approval to avoid a prompt.

Suggested initial ticket budget is four model calls, 40 browser actions, eight minutes of authoring and one repair proposal. Count retries. Configure provider-specific cost ceilings when metering is available. If a hard currency limit is required and cannot be enforced, refuse that provider. Persist partial output and surface the missing fact at the limit.

## Boundaries that matter

- The tracker broker alone can read tracker credentials. The model worker gets only its own provider identity and allowed data. Disable inherited plugins, repository instructions and extraneous network access. For sensitive projects require a permitted local provider or manual mode.
- Treat pages, screenshots, ticket text, PRs, repository code and generated code as untrusted inputs. A page asking for an upload or a comment requesting a command grants no capability. Scout emits typed actions against observed elements. A browser broker enforces allowed origins, redirects, downloads, side effects and action budgets.
- Run candidate code, configuration and discovery of test lists inside disposable isolated workers. A browser context alone cannot contain Node code. Mount read-only inputs, deny host secrets, restrict outbound destinations at the worker boundary and provide only disposable app credentials. Refuse unattended execution when required isolation is unavailable.
- Keep production discovery read-only by default using restricted accounts and network policy. HTTP methods alone cannot prove safety. Require a dedicated test environment for uncertain or destructive flows. Use sandbox mail and payment providers. No bypassing MFA or CAPTCHA.
- Redact before model submission and export. Treat traces, auth files and screenshots as sensitive even after filtering. Use short-lived restricted storage, configurable expiry and an audit of who received each artifact. Never put raw traces in ticket comments.

## Portable process contract

Use Node APIs for paths, temp directories, files, HTTP, spawning, clocks and cleanup. No shell pipelines, shell environment assignment, path concatenation or signal-only cancellation. Launch native tools through executable plus argv with shell disabled. Resolve JS CLIs to their package entry and use the current Node binary. For Windows shim-only installs use a verified native/interpreter entry point when available, or a tested platform launcher with fixed trusted arguments. Offer an API adapter if no safe launcher exists. Never concatenate a URL, path or ticket into shell source.

Use UTF-8, UTC timestamps, normalized relative paths, reserved-name-safe slugs and a short stable ID suffix. Reject symlink escapes, case collisions and path traversal. Test spaces, Unicode, long paths, proxy settings and corporate trust stores. Supervise the entire process tree with a platform-aware worker supervisor. On cancellation stop new leases, terminate children, release data and persist a resumable event. All coordinator operations should work without Git installed except explicitly Git-based selection and publishing.
