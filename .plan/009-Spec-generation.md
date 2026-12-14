# 009 · Spec generation

Select or prepare runnable Playwright checks for every required behavior, with traceable assertions and safe, reviewable edits.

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

Reserve tests/tickets/<scope>/<id>.spec.ts only when creating a new permanent entry point. Scope includes the provider and a stable collision-safe resource identifier. A candidate binds contract digest, observations, helper hashes, target matrix, expected test IDs, claim-to-assertion references and file changes. Give each test a stable claim annotation or title.

Use the [local workshop](008-Helper-workshop.md#local-workshop) decision and descriptor digest for each shared action. Bind generated callers to the winning export and carry the checked files into the candidate workspace. Seed setup supplies preconditions only.

### Automation selection

Record the selected tests, rationale and claim bindings per ticket. Allow a combination of these outcomes.

1. **Reuse** when an existing test covers the behavior with the right actor, setup and assertions. Execute it directly and index fresh evidence without editing the suite.
2. **Extend** a compatible test for missing durable coverage. Preserve prior assertions and callers. Recheck affected tickets and prevent unrelated edits.
3. **Create** a new permanent test when recurring behavior needs independent coverage and extension would be incompatible.
4. **Verify temporarily** for one-off corrections or short-lived behavior. Stage a real test in the isolated workspace, collect and execute it under the same controls and retain [required evidence](010-Verification.md#temporary-verification-evidence). Keep it out of the permanent suite and scheduled regression runs.

An unverified claim remains open in every mode. Never manufacture a skipped or unconditional green spec.

Apply [full ticket verification](01-intake.md#full-ticket-verification-and-targeted-regression). Bind each AC to its atomic assertions. Reuse applicable existing checks and label additional regression checks with their impact path. Keep exploratory work separate. A well-supported PR inference may produce an isolated regression candidate for authorized execution with provenance. Keep it outside approved coverage until explicitly accepted.

### Grouped scenarios

Group checks only when roles, data and [state transitions](008-Helper-workshop.md#seed-selection) are compatible. Map each assertion to its criterion and behavior before running. Preserve required negative and boundary cases. Stage the executable check before judging the product. AI observations can suggest a check but cannot assign its verdict. Retain failing candidates for reproduction and review even if they never enter the permanent suite. Keep temporary reproducers private under the evidence retention policy.

## Build in order

- [ ] Assemble only approved claims, relevant observations, fixture signatures and the current spec. Include a small example from the project. Preserve existing team edits.
- [ ] Ask for a minimal patch and coverage map. Validate all paths and expected base hashes. Route missing helper requests back to 008 within the original budget.
- [ ] Create a candidate workspace without secrets. Permit changes only to declared files. Model output cannot modify project policy, config, lockfiles or dependencies.
- [ ] Type-check and lint in isolation. Reject focus, skips, swallowed assertions, arbitrary sleeps, incidental values and imports from engine packages. Review semantic concerns explicitly.
- [ ] Compare collected tests with the expected inventory. Resolve each required claim to a concrete assertion. Seal the candidate by digest and pass it to 010 without modifying the approved suite.

## Automated acceptance checks

- [ ] Create both miniature specs from recorded proposals. Execute each in a fresh consumer checkout without engine imports, tracker or AI access.
- [ ] A missing assertion, duplicate ID, conditional no-op, invalid import or changed source file prevents the candidate from being marked ready.
- [ ] Bind two tickets to the same existing test without new files. Extend a partial test without losing earlier coverage. Verify a temporary typo check leaves the checkout byte-for-byte unchanged.

## Definition of done

Each eligible ticket has a sealed selection of runnable checks mapped to all required claims. Reuse and temporary verification require no permanent suite edits. Blocked obligations are counted separately. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — Final promotion, deciding whether a failure proves a product defect and weakening expectations after a red run.

Next in sequence · [010 Verification](010-Verification.md)
