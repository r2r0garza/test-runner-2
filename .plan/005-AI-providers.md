# 005 · AI providers

Put interchangeable noninteractive model sessions behind one bounded protocol with a manual path for offline teams.

**Requires** [001 Core engine](001-Core-engine.md), [003 Application profiles](003-Application-profiles.md)

Read [the design](02-engine.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/session.ts` — Capabilities, RedactedJob, Proposal, Usage and failure envelopes.
- `packages/sessions/src/broker.ts` — Role routing, input projection, limits and schema validation.
- `packages/sessions/src/adapters/codex.ts` — Codex exec codec.
- `packages/sessions/src/adapters/claude.ts` — Claude print mode codec.
- `packages/sessions/src/adapters/copilot.ts` — Copilot prompt mode codec.
- `packages/sessions/src/adapters/manual.ts` — Export and validate a human-authored proposal.
- `tests/engine/sessions.test.ts` — Fake executables and provider conformance tests.

## Decisions and interface

Implement Session.probe() and propose(job, signal). Bind every job to role, protocol version, allowed inputs, input digest, output schema, deadline, byte budget and allowed proposed paths. Output is data. Only the coordinator can apply a validated change.

Start with manual and Codex. Add Claude and Copilot using the same conformance suite. Probe installed versions and tool restrictions before use. Keep provider-specific event streams and flags out of the domain types. Allow a different provider per role without sharing chat history.

## Build in order

- [x] Build a deterministic fake session and manual inbox. Reject responses with stale digests, wrong roles or extra capabilities.
- [x] Create an isolated job directory with sanitized inputs, no repository hooks and a provider-specific environment allowlist. Reject unbounded tool permissions.
- [x] Use the portable launcher with fixed arguments. Support the noninteractive invocation patterns in the engine design. Capture provider metadata separately from the final JSON.
- [x] Apply per-ticket counters across restarts. Start with four calls, eight minutes and one repair. Reserve budget before starting. Allow a single format correction within limits.
- [x] Surface missing provider, blocked login, quota, malformed output, timeout and cancellation distinctly. Do not forward private data to a different provider on failure.

## Automated acceptance checks

- [x] Run the same redacted job through every fake codec. Include streaming noise, truncated JSON, a valid payload with nonzero exit and a hung process.
- [x] Prove a malicious input cannot change write scope or leak a planted secret. Cancel mid-stream and verify no orphan child or accepted output.
- [x] Run a harmless live canary for each installed adapter. Report unavailable providers as unverified. Manual mode and deterministic replay still work.

## Definition of done

Every enabled provider passes its protocol checks and a reviewed proposal can be resumed by a fresh session with the same input digest. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Direct file edits by models, model-driven verdicts and unrestricted autonomous browsing.

Next in sequence · [006 Ticket intelligence](006-Ticket-intelligence.md)

## Local use

Build with `npm run build`. No provider is selected by default. For example, use a private workspace root and a stable ticket identity from the coordinator.

```ts
import { Broker, ManualSession, project, type Request } from '@tickettest/sessions'

const request: Request = {
  ticket: 'GH17',
  role: 'analyst',
  allowedInputs: ['excerpt:1'],
  sources: new Map([['excerpt:1', 'Keep punctuation in the search title.']]),
}
const broker = new Broker(root, { analyst: new ManualSession(root) })
const job = project(root, request)
const draft = await broker.propose(request, signal)
```

The first manual call writes `.tickettest/inbox/<inputDigest>/job.json` and raises `SessionError` with code `awaiting_manual`. Put a single object matching the included format in `proposal.json` beside it and repeat the call. Use empty arrays where appropriate. Provide at least one finding, proposed change or question. Citations reference projected input IDs. Only author and helper-author jobs may propose full file replacements within `allowedWrites`. No session applies them.

After human review, call `broker.approve(request, draft)` with the exact returned proposal. A fresh broker in that workspace can now replay it even with no routes. The digest covers the ticket, role, protocol, schema, projected evidence, allowed paths, required claims and output size. Deadlines and providers can change. Keep the SQLite drafts and budgets in `.tickettest/sessions.sqlite` private. Manual and deterministic fake sessions consume no model budget. Each ticket shares four calls, 480 seconds of reserved model time, one repair (`repair: true`) and one automatic format correction. A crash consumes the full outstanding reservation. Default call deadline is 90 seconds and default proposal size is 64,000 UTF-8 bytes.

## Provider verification

Select a route explicitly with `codex()`, `claude()` or `copilot()`. Use the account already signed into the corresponding CLI. Check the active account before routing a private ticket. The broker never exports a login token, forwards an API key from the environment or retries through another account provider. Live requests count against the selected account's usage allowance. Account-level spending settings still apply.

| Route | Check the sign-in | How the job runs |
|---|---|---|
| Codex | `codex login status` should show ChatGPT | Uses the existing Codex home with user configuration and rules ignored. Ephemeral read-only exec receives stdin and returns a completed JSONL turn. |
| Claude | `claude auth status` should show a Claude.ai account | Safe mode preserves native login. Print mode uses empty settings sources, disabled tools, strict MCP configuration and no session persistence. |
| Copilot | `gh auth status` should show the intended GitHub account with Copilot access | Uses [Copilot's GitHub CLI fallback](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli) with a private Copilot profile. Stdin supplies the whole prompt. The adapter reads structured events to avoid terminal wrapping. |

For a global npm installation on Windows, the launcher prefers a native executable. If only npm shims are available, it resolves the JavaScript bin declared by the adjacent `@github/copilot` package and launches it with Node. It never executes a PowerShell or batch wrapper.

A standalone Copilot login in the user's usual Copilot profile is not imported. Use the authenticated GitHub CLI for this route. The private profile keeps installed plugins, hooks and custom model providers out of the job. Codex and Claude reject API-key identities before writing the job file.

CLI versions are diagnostic only. A build without a recognizable version reports `unknown`. The probe checks the controls advertised by the actual executable. Missing required flags or features produce `unsupported_capability` with the missing names. Recreate a session after changing the installed CLI. The optional `program` is a trusted executable or absolute JS entry point. The optional `usage` callback receives numeric metadata separately. Claude exposes a per-attempt `maxUSD` option when the installed CLI advertises it. Retries count separately.

Run the offline suite with `npm run build && node --test tests/dist/engine/sessions.test.js`. To verify sign-ins on macOS or Linux, run the following in the user's login session with network and credential store access. A skip is unverified. The live tests send only a synthetic sky-color example.

```sh
TICKETTEST_LIVE_SESSIONS=1 node --test --test-name-pattern="live synthetic" tests/dist/engine/sessions.test.js
```

Each invocation has a private working directory and an allowlisted environment. Claude and Copilot need the real home path for native credential discovery. Provider-managed settings and account policies can still apply. Only trusted CLIs and pre-screened excerpts are supported. Keep secrets out of identifiers, paths and free text. Tool restrictions and private directories do not provide OS filesystem or network containment. Use manual mode when stronger isolation is required. Process groups cannot contain deliberately detached descendants.

### Linux Codex compatibility

If the system CLI lacks `--ignore-user-config` or `--ignore-rules`, keep the isolation checks enabled. From the built repository, try a separate CLI for the current command. npm downloads the package into its cache without replacing the system installation or adding a project dependency.

```sh
npm exec --yes --package=@openai/codex@latest -- codex login status
TICKETTEST_LIVE_SESSIONS=1 npm exec --yes --package=@openai/codex@latest -- node --test --test-name-pattern="codex live synthetic" tests/dist/engine/sessions.test.js
```

If the npm CLI cannot see an existing Snap login, use `npm exec --yes --package=@openai/codex@latest -- codex login` and select ChatGPT before the canary. For regular use, choose a compatible CLI on PATH or supply its absolute path to `codex({ program })`. The compatibility probe still runs.
