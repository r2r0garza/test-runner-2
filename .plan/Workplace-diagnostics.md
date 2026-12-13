# Workplace pilot and privacy-safe diagnostics

Use a workplace run to investigate errors without giving anyone outside the project access to the ticket or repositories. Measure both active human effort and elapsed time from starting a ticket through a reviewable report with evidence saved. Aim for 15–20 minutes or less on both where feasible, compared with a reported 30–180 minute manual workflow. Treat sub-five-minute runs as a stretch comparison for suitable workloads. Neither figure is a cutoff. Respect configured budgets and report incomplete work.

Build before the first workplace pilot. Reuse the [engine journal](02-engine.md), [analyst evaluation](006B-Live-analyst-evaluation.md) and [local CLI export](012-Developer-experience.md). Start with analysis alone. Missing later stages stay unmeasured.

## From a private run to a useful report

1. Keep the complete run, evidence anchors and behavior mapping inside the selected app's local workspace. Finish analysis without waiting for feedback. Diagnostics are optional after the run.
2. On explicit export, generate a new local JSON file from an allowlist. Give each behavior a fresh report-local alias such as B1. Preserve links within the report. Never derive aliases from real IDs, order in the ticket, content hashes or names. Keep the reverse mapping local.
3. Show the exact export offline before sharing. Allow omission of optional measurements and rare combinations that could identify a project. No automatic upload, telemetry, clipboard copy or model call. The operator decides whether workplace policy allows sharing.
4. If useful, the operator can separately describe an error in generic terms using the alias. For example, “B2 was treated as optional because the code contradicted an explicit criterion.” Keep free text out of the generated file. No description is required to finish or retry a run.
5. Reproduce the failure with invented data in a local regression test. Compare the affected behavior and unaffected neighbors before and after the fix. The operator can verify the fix privately and report the outcome using fresh aliases.

## Export contract

| Field | Allowed values |
|---|---|
| Format and engine | Schema version and public engine release, with unknown allowed |
| Workload | Counts of criteria, distinct behaviors, supported, unresolved, conflicting and untested behaviors |
| Timing | Rounded elapsed duration by stage and overall, retries, optional active review minutes and comparable manual estimate. Use null for unknown. |
| Evidence | Per behavior, counts by description, comment, PR diff and repository. Record unavailable, denied and truncated sources separately from a completed search with no match. |
| Outcome | Alias, stage, status and finite reason codes such as missing evidence, incompatible evidence, invalid citation, timeout or exhausted budget |
| Optional feedback | Alias and selected category such as omitted criterion, merged behaviors, invented assertion, wrong scope or missed conflict |

Never include raw text, code, SQL, URLs, tracker IDs, app or repo names, branches, commit IDs, paths, identities, credentials, timestamps, raw errors, screenshots, videos, captions, traces, prompts, model output or stable fingerprints. The [006B local reports](006B-Live-analyst-evaluation.md#reproduction-and-review) include inputs and proposals. Neither report is safe to send. Reject unknown fields and invalid values before writing. Keep the private alias map out of the export directory.

## Build and acceptance

- [ ] Define a versioned strict schema, local projection and preview. Test the final serialized bytes with planted identifiers, secrets, multiline errors, nested metadata and unexpected keys. Invalid output leaves no partial file.
- [ ] Export twice from the same run and from two apps sharing a ticket. Check that alias mappings cannot be joined via a stable ID and that neither paths nor filenames reveal the source. Verify zero outbound requests.
- [ ] Exercise tickets with 2 and 30 criteria, mixed evidence, a misleading diff and one inaccessible service. Keep independent obligations moving. Distinguish acceptance criteria from atomic behaviors and report incomplete work even when most behaviors pass.
- [ ] Reproduce one interpretation error using only the safe report and an optional generic description. Record what remains unknowable without local access.
- [ ] During the pilot, compare like-sized tickets from the same workflow. Time setup, analysis, generation, execution, evidence processing and reporting. Track active human time separately, including review. Compare cold runs and reuse separately. Count required negative checks and preserved failures. Exclude happy-path-only walkthroughs and AI-only verdicts from equivalent comparisons. Report sample size, median, slowest runs, omissions, unsupported assertions and unresolved counts. Include failures and identify estimates. A fast incomplete run cannot establish the target.

Record only approved aggregate outcomes and synthetic regression links in the [tracker](TRACKER.md). Small samples and unusual combinations can still identify a project. Withhold the report if safe sharing is uncertain.
