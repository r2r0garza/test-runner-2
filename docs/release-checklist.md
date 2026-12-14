# 014 release decision

**Hold as of 2026-12-14.** No exceptions approved. No release or external comment authorized. A successful local benchmark qualifies that fixture and browser only.

## Reproduce

Use Node 24 with a clean checkout and a working npm cache. From the repository root run the following commands.

```sh
npm ci
npm run check
node node_modules/@playwright/test/cli.js install chromium firefox webkit
npm test
npm run test:browser
npm run qualify -- chromium
npm run qualify -- firefox
npm run qualify -- webkit
```

Each benchmark prints its private directory under `.tickettest/qualification`. Keep the complete directory with the exact checkout and lockfile. The manifest references SHA-256 checked reports in `blobs/`. Temporary attempts reference WebM blobs by digest. The driver removes the consumer before rereading reports and decoding every temporary assertion range. A failed run remains separate. Raw traces, user content, recordings and private journal backups stay off the shared report.

[Chromium manifest](qualification/chromium.json) · [Firefox manifest](qualification/firefox.json) · [WebKit manifest](qualification/webkit.json) · [Compatibility and limits](compatibility.md) · [Recovery drills](recovery.md)

## Interpret the evidence

The [seven sanitized cases](../tests/qualification/cases.json) include two historical Library controls and five new scenarios. The [key](../tests/qualification/score.ts) binds required checks to source lines. Re-review it when the specs change. The fixed Library runs twice. The three faulty builds must fail once at the correct assertion with their companion test passing. The notes, approval and cart checks run from a disposable spec. The conflict and duplicate are predefined dispositions. No model received the key or selected these outcomes.

- Five tickets require full fresh evidence. Six accepted obligations include the blocked cart rounding question. The duplicate is counted separately. Block age starts at synthetic intake for each run.
- Coverage counts the 21 assertion checkpoints plus the unresolved rounding rule. Missing ticket proof forfeits its checkpoints. Selection compares actual failures against callers selected for a shared Library helper change. Instability compares matched first attempts on the two fixed runs.
- The synthetic key treats qualified assertion failures outside the three expected detections as false alarms. Infrastructure gaps are separate. Inspect unexpected failures before any product verdict.
- Replay percentiles use nearest rank over six jobs, including the fault timeouts. For measured authoring, pass a private JSON array as the next argument, for example `npm run qualify -- chromium .tickettest/reviews.json`. Each row needs a unique case ID and actual measurements such as `{"id":"GH-81","minutes":4,"usd":0.2,"elapsedMs":90000}`. This example is illustrative. Record missing observations as absent rows. The manifest reports sample size, totals and review percentiles separately.

[Hosted qualification](compatibility.md#hosted-qualification) passed on the fix branch at `1ef00a9`. The exact release commit still needs confirmation after integration.

## Gates before approval

- [ ] Rebuild the exact release commit and verify all nine clean manifests and the offline provider jobs in [Qualification](../.github/workflows/qualification.yml). Reject missing, skipped, duplicate, stale or inconsistent evidence. Retain the restricted evidence separately from the shareable manifests.
- [x] Verify live tracker and model sign-ins with sandbox inputs. The [integration record](compatibility.md#integrations) identifies the tested revisions and scope per platform.
- [ ] Stop on leaked secrets, unauthorized writes, lost approved files, missing media, false greens or unreconciled operations. Rehearse rollback with the actual preceding release.
- [ ] Have an independent team follow the [quickstart](quickstart.md), add an app profile, fixture and ownership rules, reproduce a bug, reuse a helper and review an edited requirement. Record each required core change, including an explicit zero if demonstrated. No independent submission yet.
- [ ] Review blocked age, rejected cases and actual effort against [010A](../.plan/010A-Verification-pilot.md#local-decision). The pilot evidenced 7/31 blind criteria and 18/31 reviewed passes. Its scope and timing differ from these scripted controls. No comparable reviewer cost or latency baseline exists. No budget set.
- [ ] Record the approving owner, commit, evidence links, outstanding risks and any time-limited exceptions. Keep publication disabled until separately authorized.
