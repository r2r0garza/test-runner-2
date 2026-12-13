# A testing engine you can fire

**[Implementation tracker and all 17 plans](TRACKER.md)** · Start with [000 Foundation](000-Foundation.md).

My acceptance test for the engine is simple. Delete its database, revoke tracker access, turn off every model, and give a new teammate the tests directory and the normal app setup. Can they still reproduce last month's checkout bug, read what was promised, and tell whether it's fixed?

I'd build a **local-first TypeScript authoring tool that produces ordinary Playwright projects**. Use judgment when the ticket is messy. Once a behavior is understood, encode it once and replay it cheaply. The valuable thing to accumulate is a reviewed library of tests, fixtures and product decisions that the team owns.

**Try the [working miniature](example/README.md)**. Break a synthetic library site three different ways and watch the same two specs distinguish them. Everything else here describes the proposed product.

## What it feels like

Imagine dropping an issue URL into a terminal. These are proposed commands. The same operations would be available from a CI job or a thin review UI.

```text
tickettest init --target https://preview.example.test --name library
tickettest doctor
tickettest work "https://github.com/acme/library/issues/17" --against preview --baseline last-release
tickettest work "https://dev.azure.com/acme/Books/_workitems/edit/42" --against preview
tickettest review
tickettest replay --changed-since main
```

On first use I want to confirm a target, the allowed actions and the account once per project. For a public site, a URL is usually enough to start reading. For an authenticated app, offer a headed sign-in or an existing fixture. For a writable workflow ask how to create and discard isolated data. Show exactly which host, identity, model and spend limit will be used before the first session. Reuse those choices within scope.

The useful output is a small diff and a decision I can defend. Here's an illustrative review card.

```text
GH-17   Preserve literal punctuation in a bookmarked search
Source  issue body §2 + maintainer clarification C4    revision 6
Risk    search results silently broaden after sharing a URL
Given   three known titles including a close match
When    I search for C++ & Me and reopen the URL
Then    the literal query survives and only that book appears

Last release   FAILED at submit     observed “Results for C   ”
Preview        PASSED ×3            fresh contexts, no retries
Control        PASSED               ordinary title search
Evidence       compare traces  ·  inspect requirement  ·  view spec diff
Change         1 new spec  ·  reused search(page, title)  ·  0 helper edits
Decision       accept spec  /  correct requirement  /  request more evidence
```

If the bug still exists, keep the reproducer red and runnable in a separate known-failure lane. Resolve [open questions from evidence](01-intake.md#resolve-questions-without-user-input) automatically. Report remaining gaps and continue independent work. Never train the system to turn everything green.

## The design in one picture

```mermaid
flowchart LR
  T[ADO / GitHub / file] --> S[Versioned evidence]
  S --> P[Behavior plan]
  P --> D[Bounded browser discovery]
  D --> A[Spec diff]
  H[Reviewed app fixtures] --> D
  H --> A
  A --> V[Isolated Playwright runs]
  V --> R[Review with evidence]
  R --> G[Team-owned test suite]
  G --> V
  V --> E[Failure packet]
  E -. optional diagnosis .-> R
```

A deterministic coordinator owns state, access, budgets and verdicts. Optional AI sessions propose behavior, explore unfamiliar screens, draft code and explain failures. Each session can be replaced by a person or a saved artifact. The replay loop has no dependency on the authoring loop.

## Read in this order

1. [From a URL to a trustworthy requirement](01-intake.md) covers CLI sign-in, ticket enrichment, conflicts and change detection.
2. [How the engine works](02-engine.md) lays out the state machine, AI handoffs, isolation, recovery and portable execution.
3. [How tests survive](03-suite.md) describes app onboarding, helper creation, proof, reporting and maintenance.
4. [What to ship first](04-delivery.md) gives release gates, failure drills and measures of success.
5. [Executable example](example/README.md) connects two synthetic tickets to reusable specs, a fixture site and a falsification experiment.

## Three product decisions I'd protect

- **Durable evidence for every ticket.** Reuse, extend or create maintainable tests where appropriate. A [temporary verification](010-Verification.md#temporary-verification-evidence) can satisfy a one-off need without adding a permanent spec. A lack of testable behavior stays visible as unfinished work.
- **Separate the claim from the implementation.** A PR helps locate a change. A stakeholder-approved requirement determines what should happen. A test that merely copies the current page can preserve a defect forever.
- **Spend AI on uncertainty.** If a ticket already has an unchanged contract, replay immediately. If an app already has a good login fixture, use it. A clean replay should cost zero model calls and zero tracker calls.
