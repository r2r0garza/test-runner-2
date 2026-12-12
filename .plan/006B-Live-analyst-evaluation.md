# 006B · Live analyst evaluation and behavioral accuracy benchmarks

Measure how well analysts interpret ambiguous tickets and whether repository context improves the questions they ask without biasing the expected result.

**Requires** [005 AI providers](005-AI-providers.md), [006 Ticket intelligence](006-Ticket-intelligence.md), [006A Repository intelligence](006A-Repository-intelligence.md)

Read [the intake design](01-intake.md), [provider verification](005-AI-providers.md#provider-verification) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

## Deliverables

- `tests/fixtures/analyst/` — Versioned synthetic or approved sanitized tickets, repository fixtures, human-reviewed answer keys and recorded proposals.
- `tests/engine/analyst-evaluation.test.ts` — Deterministic scoring checks and opt-in live runs through the existing broker.
- `tests/engine/analyst-evaluation.ts` — Paired trials, score calculation and a local comparison report.
- `.plan/006B-Live-analyst-evaluation.md` — Reproduction commands, reviewed baseline and known limitations added during implementation.

## Decisions and interface

Keep answer keys separate from model-visible inputs. For each case, record required atomic behaviors, acceptable evidence, forbidden inferences, material ambiguities, conflicts and questions that would change an assertion. Include acceptable variants so equivalent wording earns credit. A reviewer adjudicates uncertain matches without seeing the provider name. Keep unresolved matches visible.

Run each case first with ticket evidence alone. Preserve that proposal and compare it with a separate 006A impact review using the same ticket and pinned repositories. Compare the combined findings with the original interpretation. For a PR-linked case, include a diff-only comparison to isolate the value of surrounding code. Never feed the answer key, another provider's response or prior trial history into a fresh trial.

## Build in order

- [ ] Start with the four-criterion story, a vague bug, an unauthorized comment, a conflicting PR, a request-only observable and the cross-service cancellation case. Include a defective implementation that contradicts a clear requirement and a clear ticket requiring no clarification.
- [ ] Freeze the case set, review rubric, prompts and input digests. Keep separate examples for prompt development and held-out evaluation. Review any answer-key change independently of the model output being scored.
- [ ] Run recorded proposals offline through 005 validation and 006 reconciliation. Score raw proposals as well as accepted findings so rejected inventions remain visible. Record missing, invalid, timed-out and refused responses separately.
- [ ] Add explicit live selection for Codex, Claude and Copilot. Use fresh sessions, isolated evaluation storage, no approved-draft replay and bounded repeated trials. Respect provider permissions, per-ticket budgets and a total run limit. Never silently switch providers.
- [ ] Report per-case evidence and aggregate counts by provider, model when known, prompt version and context condition. Record trial count, duration, reported usage and cost when available. Mark unavailable measurements unknown. Compare against the last reviewed baseline and explain regressions before recommending a change.

## Scoring and review

| Measure | Calculation |
|---|---|
| Required coverage | Distinct supported required behaviors recovered divided by required behaviors in the key |
| Unsupported expectations | Count proposed required assertions without adequate evidence and show how many survived validation |
| Ambiguity and conflict detection | Report each separately as matched items over expected items, with missed cases listed |
| Question quality | Count material questions answered by the evidence already, redundant questions and questions that resolve a genuine decision separately |
| Stability | Compare matched behaviors, blocked obligations and questions across repeated trials with identical inputs |
| Context benefit | Show paired gains and losses in coverage, missed conflicts, unsupported assertions, latency and cost |

Show denominators and failed trial counts. Mark empty denominators inapplicable. Review every unsupported approval or lost required behavior individually, even when aggregate coverage improves. Keep live results advisory until a repeatable baseline exists.

## Automated acceptance checks

- [ ] A perfect recording, an omitted criterion, a duplicate paraphrase, an invented refund and a missed conflict produce the expected distinct scores. A malformed response stays in the run totals.
- [ ] The cancellation fixture rewards asking about refunds and penalizes asserting them without approval. An intentionally defective implementation cannot earn credit by matching current behavior.
- [ ] Run the same ambiguous ticket in two Team Orange apps with different payment policies. Verify the selected app alone supplies context and that scores, cached outputs and decisions cannot cross apps.
- [ ] Inspect projected inputs for answer-key leakage, planted secrets and unauthorized excerpts. Confirm offline runs make zero provider calls and yield reproducible scores.
- [ ] Verify repeated live trials cannot reuse cached answers. Report missing login, quota and budget exhaustion as unverified or incomplete. Keep normal engine tests offline.

## Definition of done

Publish a reproducible offline scoring run and a reviewed paired live comparison for at least one authorized provider. Record attempted combinations, unavailable providers, sample sizes, material errors and remaining limitations in the [tracker](TRACKER.md). A recorded response alone cannot establish live prompt quality.

**Outside this phase** — Automatic provider selection, training models, changing product approvals and requiring live evaluation for ordinary ticket processing.

Next in sequence · [007 Application discovery](007-Application-discovery.md)
