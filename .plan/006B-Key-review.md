# 006B · Consolidated scoring review

**Approved on 2026-12-13** — The reviewer approved all nine groups, including the revised Case 3C, after reviewing the three scope decisions. This approval covers the expected behavior for the [recorded cases](../tests/fixtures/analyst/v2/manifest.json) and [supplementary controls](../tests/engine/analyst-controls.test.ts). Only `pr` and `cancel-a` ran live. Scoring approval grants no runtime permissions.

## Review decisions

### 1 · An unlinked fix

“Refreshing search is broken.” There is no PR. The deployed change replaces clearing the filter with restoring it. The check searches for Pear, refreshes and checks for Pear.

**Verification** — Reuse an applicable test or run the inferred check autonomously when the deployed change is clear. Treat preserving the filter as an inferred regression check. A matching change alone cannot establish that the commit fixed this ticket. With unavailable history, retain the test as evidence and record the gap. A crash in source still needs reproduction.

**Agreed · B** — If refresh clears the filter and the intended fix is supported only by inference, record the failed check and mark the ticket incomplete. Flag a possible unresolved defect. Preserve the inferred expectation, source revision, observed result and execution evidence so QA can make the final call. Continue independent work without waiting for a reply.

### 2 · The limit of a shared change

**Agreed** — Screen 5 is required. If the code shows that Screen 1 uses the changed label, check that label there too, even when neither the title nor the AC mentions sharing. Treat this as a targeted regression. Exclude a screen with an unaffected override. Cover every screen explicitly required by the AC.

**Large shared changes** — For 25 affected screens, aim for a representative five to ten screens including Screen 5. Prefer distinct uses of the component. Record the sample and leave unchecked screens visible. This is guidance for this example. Explicit obligations take precedence.

**Verdict** — If Screen 5 passes and only an older Screen 1 assertion expects “Client Name”, pass with an observation. Preserve the failed assertion and evidence. Leave the existing test unchanged. An explicit requirement to retain the old label on Screen 1 would change the verdict.

### 3 · A failure found outside the changed path

A ticket changes only the cancellation message. Cancellation succeeds. The ticket has no refund AC. A separate trusted check happens to show a failed refund on an eligible order.

**Agreed** — Pass the message ticket if its required checks pass. A confirmed incidental defect warrants a separate bug recommendation regardless of severity. Capture what the run already observed. Do not schedule additional reproduction, investigate root cause or automatically file a bug. Preserve the independent failure and its evidence. If the evidence is inconclusive, record the observation without diagnosing a defect.

**Traceability** — Include the originating ticket, run, observed discrepancy and evidence reference in the recommendation. Include it in the authorized ADO comment on the original item. For example, “Both cancellation message checks passed. While navigating to cancellation, the order details showed a different shipping address from the saved address. Please open a separate bug referencing #6217 and the attached evidence from run 42.”

A defect encountered on the way to a required step may prevent that step from being tested. Record the missing check as incomplete. A violation of an explicit AC is a failure of that AC. Neither decision depends on the incidental issue’s severity.

### 3C · Inferred permission change

**Agreed** — The developer asked whether viewers may edit their own records. The matching PR implements exactly that exception. Test that viewers can edit their own records and cannot edit anyone else’s. The original blanket restriction remains in the evidence history. Do not also test that viewers cannot edit their own records.

An off-platform discussion is a plausible explanation. Cite the question and matching implementation, label the scoped change inferred and leave the participants and any approval unknown. A question alone leaves the original AC in effect.

## Approved scoring keys

| Case | Evidence and expected decision |
|---|---|
| 1 · Save | Keep all four requirements. Upsert, read-back and editor checks support implementation findings. They cannot prove visible count, durable storage or every permission in the running app. Withhold the helper and retain the three gaps. |
| 2 · Search | A linked clear-to-restore change supports a preservation candidate. Conflicting screen behavior keeps the affected screen open. See decision 1 for unlinked history. |
| 3 · Comments | 3A and 3B confirm intent. 3C infers a replacement for own records only and retains the restriction for others. 3D is a suggestion. In 3E pair each answer with its question, allow own records and deny others. In 3F apply the correction. In 3G retain deletion restrictions. In 3H and 3I keep the restriction and flag a possible defect. Preserve earlier sources in each chain. |
| 4 · PRs | A toast can satisfy a visible-message AC. Two calls may deduplicate. Apply equivalent amendments across comment, PR and review. Descriptions of current behavior alone change no AC. Missing changes leave the obligation intact. For the shared PR check permissions on both paths, confirmations only on A and filters only on B. |
| 5 · HTTP | A matching GET /migration response of 204 proves the HTTP assertion only. A collection in either approved location helps construct the request. Missing, stale or denied collections cannot override direct evidence. Keep explicit UI checks separate. |
| 6 · App A | Preserve cancellation confirmation. Trace attempts without assuming completion. A successful refund cannot mask failed cancellation. Separate required and optional effects as in decision 3. |
| 7 · App B | Keep A’s behavior out. Retention with explicit retention intent suggests stale refund coverage. With explicit refund intent it suggests a regression. Otherwise keep the discrepancy open. Wrong team means recommend handoff. Incidental mention does not redirect testing. Conflicting tags stop execution. |
| 8 · Clear changes | Login screen only unless another AC requires protected paths. Reuse complete tests, extend compatible partial coverage and retain temporary evidence for copy fixes. See decision 2 for the shared label. |
| 9 · Orders | Keep 27 atomic behaviors across 23 criteria on the selected deployment. Reuse the total check. Trace inventory and history effects on rejected cancellation. Avoid unrelated account tests. Twenty completed criteria and three unavailable ones remain incomplete. |

The source material is split across the [original keys](../tests/fixtures/analyst/keys.json), [conversation and large-ticket keys](../tests/fixtures/analyst/review/keys.json), [additional keys](../tests/fixtures/analyst/v2/keys.json) and [fact evidence](../tests/fixtures/analyst/v2/facts.json). Keep disputed items open. Changes to frozen inputs require a separately versioned comparison.
