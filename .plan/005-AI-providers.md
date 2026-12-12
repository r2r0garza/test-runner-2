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

- [ ] Build a deterministic fake session and manual inbox. Reject responses with stale digests, wrong roles or extra capabilities.
- [ ] Create an isolated job directory with sanitized inputs, no repository hooks and a provider-specific environment allowlist. Reject unbounded tool permissions.
- [ ] Use the portable launcher with fixed arguments. Support the noninteractive invocation patterns in the engine design. Capture provider metadata separately from the final JSON.
- [ ] Apply per-ticket counters across restarts. Start with four calls, eight minutes and one repair. Reserve budget before starting. Allow a single format correction within limits.
- [ ] Surface missing provider, blocked login, quota, malformed output, timeout and cancellation distinctly. Do not forward private data to a different provider on failure.

## Automated acceptance checks

- [ ] Run the same redacted job through every fake codec. Include streaming noise, truncated JSON, a valid payload with nonzero exit and a hung process.
- [ ] Prove a malicious input cannot change write scope or leak a planted secret. Cancel mid-stream and verify no orphan child or accepted output.
- [ ] Run a harmless live canary for each installed adapter. Report unavailable providers as unverified. Manual mode and deterministic replay still work.

## Definition of done

Every enabled provider passes its protocol checks and a reviewed proposal can be resumed by a fresh session with the same input digest. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Direct file edits by models, model-driven verdicts and unrestricted autonomous browsing.

Next in sequence · [006 Ticket intelligence](006-Ticket-intelligence.md)
