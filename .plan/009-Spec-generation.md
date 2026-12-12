# 009 · Spec generation

Produce one independently runnable Playwright entry point per ticket, with traceable assertions and safe, reviewable edits.

**Requires** [006 Ticket intelligence](006-Ticket-intelligence.md), [007 Application discovery](007-Application-discovery.md), [008 Helper workshop](008-Helper-workshop.md)

Read [the design](03-suite.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `packages/contracts/src/spec.ts` — SpecProposal, ClaimBinding, FileChange and CandidateBundle.
- `packages/authoring/src/author.ts` — Context assembly and manual or model authoring.
- `packages/authoring/src/validate.ts` — Patch boundaries, static checks and test inventory.
- `packages/authoring/src/stage.ts` — Disposable tree, base hashes and candidate manifests.
- `packages/authoring/prompts/author.md` — Examples for bug, story, duplicate and blocked cases.
- `tests/engine/authoring.test.ts` — Golden input snapshots and exported consumer projects.

## Decisions and interface

Reserve tests/tickets/<scope>/<id>.spec.ts at registration. Scope includes the provider and a stable collision-safe resource identifier. A candidate binds contract digest, observations, helper hashes, target matrix, expected test IDs, claim-to-assertion references and file changes. Give each test a stable claim annotation or title.

A duplicate can register a test through an imported scenario under tests/scenarios. Each ticket must collect and run by itself. A gap remains an open obligation. Never manufacture a skipped or unconditional green spec.

## Build in order

- [ ] Assemble only approved claims, relevant observations, fixture signatures and the current spec. Include a small example from the project. Preserve existing team edits.
- [ ] Ask for a minimal patch and coverage map. Validate all paths and expected base hashes. Route missing helper requests back to 008 within the original budget.
- [ ] Create a candidate workspace without secrets. Permit changes only to declared files. Model output cannot modify project policy, config, lockfiles or dependencies.
- [ ] Type-check and lint in isolation. Reject focus, skips, swallowed assertions, arbitrary sleeps, incidental values and imports from engine packages. Review semantic concerns explicitly.
- [ ] Compare collected tests with the expected inventory. Resolve each required claim to a concrete assertion. Seal the candidate by digest and pass it to 010 without modifying the approved suite.

## Automated acceptance checks

- [ ] Create both miniature specs from recorded proposals. Execute each in a fresh consumer checkout without engine imports, tracker or AI access.
- [ ] A missing assertion, duplicate ID, conditional no-op, invalid import or changed source file prevents the candidate from being marked ready.
- [ ] Mirror two tickets to one scenario. Both entry points run alone. Repeating unchanged work creates no file churn.

## Definition of done

Each eligible ticket has a sealed candidate that collects, runs independently and maps all required claims. Blocked obligations are counted separately. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Final promotion, deciding whether a failure proves a product defect and weakening expectations after a red run.

Next in sequence · [010 Verification](010-Verification.md)
