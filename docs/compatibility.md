# Qualification evidence · 2026-12-14

## Hosted qualification

[Qualification #2](https://github.com/r2r0garza/test-runner-2/actions/runs/49407935140) passed 16/16 on `codex/qualification-fix` at `1ef00a9d9319b9c5c11d91dbb2731cbbb728f66f`. Chromium, Firefox and WebKit each passed on Ubuntu 24.04 x64 (Node 24.22.3), macOS ARM64 and Windows x64 (both Node 24.23.0). Each clean manifest recorded 24 drills, 3/3 detections, 5/5 evidenced completions, 21/22 checks covered, zero selection misses, zero false alarms and zero model calls. All six offline provider jobs passed. The [inventory check](https://github.com/r2r0garza/test-runner-2/actions/runs/49407935140/job/152093752379) validated all nine artifacts after a macOS capacity retry. The separate [Engine run](https://github.com/r2r0garza/test-runner-2/actions/runs/49407935492) passed on all three platforms after a similar retry.

[Qualification #1](https://github.com/r2r0garza/test-runner-2/actions/runs/49407365668) on `main` at `28e202f` failed during all three Linux browser installs because Playwright 1.58.2 rejected Ubuntu 26.04 x64. Both workflows now pin browser installation to Ubuntu 24.04 on the fix branch. Hosted artifacts contain manifests only.

## Local VM checks

Clean VM kit replay on macOS ARM64, Darwin 25.6.0, Node 24.21.0, npm 11.19.0 and Playwright 1.58.2. The standalone snapshot `2626686caa3c550b81c28f04502715ca2cc31c47` was built from the phase 014 files based on `56bac9b`. The manifests record a clean checkout and the harness and dataset digests. These results apply to the synthetic cases on this machine. The [release decision](release-checklist.md) remains on hold.

| Browser | macOS ARM64 | Ubuntu 26.04 ARM64 | Windows ARM64 | macOS replay p50 / p95 | macOS block age |
|---|---|---|---|---|---|
| Chromium 145.0.7632.6 | [Passed](qualification/chromium.json) | Passed (145.0.7632.0) | Passed | 2.730 / 7.207 s | 40.547 s |
| Firefox 146.0.1 | [Passed](qualification/firefox.json) | Passed | Passed | 4.219 / 9.044 s | 50.294 s |
| WebKit 26.0 | [Passed](qualification/webkit.json) | Blocked at launch | Passed | 3.090 / 7.578 s | 42.309 s |

The recorded macOS runs passed six required jobs and 23 drills per browser. The encoding, bookmark and clear failures matched 3/3 named checkpoints. Each run had 5/5 evidenced completions, 5/6 accepted tickets complete, 21/22 required checks covered, 0/3 selection misses, 0/3 false alarms and 0/2 mixed repeated outcomes. GH-84 remained blocked by conflicting comments. ADO-85 was rejected as a duplicate. No review time or spend observations were supplied.

The private directories under `~/phase014-ipOpoV/repo/.tickettest/qualification/` are `chromium-CyIL8g`, `firefox-Urqfd9`, `webkit-ajE2Vt`. All report and video hashes were rechecked. The first restricted WebKit attempt lacked launcher utilities. The macOS path allows bash, dirname and uname for WebKit. All video decoding and the export drills use Chromium.

## Windows evidence

Windows ARM64 build 26200 passed Chromium, Firefox and WebKit on clean commit `e910537` with Node 24.21.0, npm 11.19.0 and Playwright 1.58.2. After LF normalization, all three manifests matched the committed harness and dataset. Each passed six jobs and 23 drills with 3/3 faults detected, 5/5 evidenced completions and zero observed model calls. The earlier engine and browser suites ran before normalization.

The VM retains the original reports and recordings under `.tickettest/qualification/` in `chromium-0RwLxK`, `firefox-OqO3SU` and `webkit-24fv0D`. Only the transcript manifests were available for review.

## Linux evidence

The clean Ubuntu 26.04 ARM64 VM at `e910537` used Node 24.21.0, npm 11.19.0 and Playwright 1.58.2 with Ubuntu 24.04 browser downloads. The transcript shows 169 engine passes, 23 skips and 46/46 browser regressions. Chromium and Firefox each passed all six jobs, 23 drills and three fault checks. Their VM directories are `chromium-LVZyX2` and `firefox-DeAtAd`. WebKit stopped before any job in `webkit-lKYwD4` because required libraries including ICU 74 and libxml2.so.2 were missing.

A separate Ubuntu 24.04.3 ARM64 container with Node 24.13.0 and npm 11.6.2 exposed a missing `readlink` in the restricted Linux WebKit path. After adding that utility, a clean run at `28e202f` passed WebKit 26.0 with all six jobs and 24 drills. The container result applies to Ubuntu 24.04.3 only.

## Current qualification requirements

The Azure credential subprocess fixture now runs on Windows and in CI as the 24th required drill. It uses a temporary Node executable and synthetic responses. Only the isolated fixture clears the CI flag, with the executable path restricted to its temporary directory. Production CI still rejects implicit CLI sign-in. Earlier 23-drill results remain historical evidence. The focused fixture passed on both Windows and Ubuntu 26.04 at `28e202f` with zero skips. Clean macOS Chromium and Ubuntu 24.04.3 container WebKit runs passed all 24 drills on that commit.

## Integrations

| Route | macOS ARM64 | Ubuntu 26.04 ARM64 | Windows ARM64 |
|---|---|---|---|
| Manual proposal | Passed | Passed | Passed |
| GitHub CLI | 2.106.0, one issue read (HTTP 200) | 4/4 issues routed | 4/4 issues routed |
| Azure CLI | 2.94.1, one story read (HTTP 200) | 5/5 stories routed | 5/5 stories routed |
| Codex 0.177.3 | Passed, 6.035 s | Passed, 15.363 s | Passed, 8.289 s |
| Claude | 2.1.332 passed, 4.401 s | 2.1.346 passed, 3.777 s | 2.1.346 passed, 6.103 s |
| Copilot 1.0.125 | Passed, 11.094 s | Passed, 24.841 s | Passed, 14.549 s |

The Ubuntu and Windows VM transcripts show clean checkouts of `28e202f4fa70c3c365ab2f43a3e78fce7f4ec658`. Each passed three live synthetic tests and one live routing test with zero skips. Both produced the same 11 destinations across nine tickets, including two dual-app routes. Routing took 83.076 s on Ubuntu and 44.430 s on Windows. The VM logs omit GitHub and Azure CLI versions. Provider times are single test durations. They do not measure authoring cost or typical latency.

These separate macOS checks ran on 2026-12-14 against the standalone VM snapshot `1c31ca7e0e39bf36aaad726a4fbe434c04f3d347` after explicit approval. The tracker checks used the engine's CLI connection and a single-item GET per route. They excluded linked resources, full capture and publication. Each model received only the synthetic sky-color case through the analyst broker with one dispatch and no correction. Durations include probing. No private tracker content was sent to a model. The browser manifests intentionally describe offline runs and make no live claims.

For approved live reads use the [tracker instructions](../.plan/004-Ticket-providers.md) outside CI, one private profile and one approved ticket at a time. Set only the corresponding `TICKETTEST_LIVE_GITHUB` or `TICKETTEST_LIVE_ADO`, then run `node --test --test-name-pattern="live CLI intake github" tests/dist/engine/trackers.test.js` or change the final provider to `ado`. Require one pass with no skip. For approved synthetic provider calls follow [005](../.plan/005-AI-providers.md). Record versions and results per route. Previous phases cannot qualify a new revision.

## Boundaries

Node below 24 is unsupported. CI refuses implicit personal tracker sign-in. Unfamiliar bundles remain blocked without verified isolation. Replay uses trusted tests, a restricted executable path and a filtered environment. The standalone Node probe rejects external socket destinations and named CLI launches and observed zero attempts during replay. The probe covers the Node replay processes only. Browser binaries, the host and dependencies remain trusted. The app fixtures use synthetic role cookies. Production authentication, independent onboarding and live publication remain unverified.
