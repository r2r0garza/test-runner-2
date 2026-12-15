# Create your first spec from an Azure DevOps ticket

From the repository root on Windows, macOS or Linux, use Node 24 or newer and run the following commands.

```sh
npm ci
npm run dashboard
```

Open the full local URL printed in the terminal. Keep it private. Its fragment authorizes Azure reads and provider calls for this session. Stop the server with Ctrl-C.

- **Try a sample ticket** uses recorded AI responses with the real evidence and coverage checks. Two criteria produce two tests. The default strategy also creates a shared helper. Install Chromium with `npx playwright install chromium` and follow the preview instructions to run the sample.
- **Use a work item** requires Azure CLI and a signed-in Codex, Claude or Copilot CLI approved for your project. Run `az login --allow-no-subscriptions` with your work account. Paste a link like `https://dev.azure.com/ORG/PROJECT/_workitems/edit/123`. Confirm the account and project before reading the item and linked evidence.

If Copilot fails during startup, run `npm run copilot` from the same terminal. It checks the installed CLI version and required flags in the dashboard’s isolated environment. It sends no prompt and does not test subscription access.

AI requests allow up to 90 minutes including CLI startup. A ticket shares 90 minutes of model time across up to four calls, including retries, even after restarting. A completed call returns unused time. An interrupted process can consume its outstanding reservation.

### Connect a suite or team

To include existing helpers, start the dashboard with the path to your Playwright suite. For configured applications, target environments and repository evidence, supply the TicketTest team directory instead.

```sh
npm run dashboard -- "/path/to/suite-or-team"
```

Choose the application and AI provider. **Analyze ticket** sends sanitized evidence and authorized repository excerpts to the selected provider. The engine may resume cached analysis. Review all proposed outcomes, cited sources and gaps. Unmapped criteria and unresolved expectations remain visible. The author receives the eligible outcomes, target URL and any available helper signatures when you click **Generate tests**. Provider calls can consume quota.

### Choose a helper strategy

The dashboard indexes exported functions with a first parameter typed `Page` in `tests/support/*.ts` under the selected suite. It excludes symlinks and limits the catalog to 100 files of up to 256 KB each.

- **Reuse and propose** lets the AI use available exports and propose one new shared helper for repeated actions or complex setup.
- **Reuse only** limits the author to existing exports and inline steps. Select a required export to reject drafts that omit the call.
- **Inline** keeps helper signatures out of the author request. Drafts covering multiple roles use this mode automatically.

Review the assertion map, helper calls and every file before saving. A single spec can contain multiple tests. Preserve the displayed paths and check for existing work before copying. Drafts have static coverage checks only. The dashboard never runs generated code, writes to Azure, approves requirements or promotes files. Analysis and proposals are private local data under `.tickettest`. For trusted suite review, helper checks and replay, use the workflow below.

# Review and replay a ticket

Use Node 24 or newer and npm. Start at the repository root in a POSIX shell. Install the engine, its locked dependencies and Chromium once. The local exercise uses a synthetic ticket, a recorded analysis and the public library fixture. After installation it requires only loopback access.

```sh
npm ci
npm run build
npx playwright install chromium
mkdir -p .tickettest
cp -R docs/example .tickettest/library-demo
cp .plan/example/package*.json .tickettest/library-demo/suite/
npm ci --prefix .tickettest/library-demo/suite --ignore-scripts
node .plan/example/support/site.mjs
```

Use a new demo directory on each clean run. Keep the server running in this terminal. In another terminal, start at the repository root.

```sh
cd .tickettest/library-demo
tt() { node ../../packages/cli/tickettest.mjs "$@"; }
key=ado/dev.azure.com/library/42
tt doctor --app library --against local
tt import --app library --file ticket.json
tt work --app library --ticket "$key" --analysis analysis.json
tt review --app library --ticket "$key"
```

**Exit 3 is expected at review checkpoints.** Run these commands individually without shell fail-fast mode. The import returns a canonical key and an app-local ID. The example uses the key throughout. Open the reported HTML file relative to the suite directory. Compare the ticket, actor, action and expected heading with the proposed claim. Check the source and scope in `decisions.json`. If you agree, copy the 64-character review digest into the command below.

```sh
tt review --app library --ticket "$key" --digest REVIEW_DIGEST --decisions decisions.json
tt work --app library --ticket "$key" --trusted-local --against local --dry-run
tt work --app library --ticket "$key" --trusted-local --against local
tt review --app library --ticket "$key"
```

The first command saves the scoped decision. The next two preview and run the reviewed local fixture. Work stops at the next review. Open the updated report. Verify AC1, the exact assertion, the new file, the three first attempts, the controls and cleanup. The comparison is `unproven` because the demo has no historical baseline. A passing run establishes current behavior only. Copy the **new** digest after reviewing the diff.

```sh
tt accept --app library --ticket "$key" --against local --trusted-local --reviewer 7 --digest NEW_DIGEST
tt replay --app library --trusted-local --against local --ticket "$key"
tt export --app library --ticket "$key" --out share
tt export --app library --ticket "$key" --workplace --out diagnostics
```

Acceptance checks the current source, host, deployment and files, applies the approved patch locally and runs a clean replay. It preserves intervening edits. Rerunning work with the same target and trust flag replays an accepted retained test. Replay never calls a tracker or model. With the server still running, `cd suite && npx playwright test` also runs the resulting suite with Playwright's own exit behavior. Stop the server with Ctrl-C when finished.

## Register an existing suite or a second app

Run team commands from the directory containing `testing/team.json`. Copy the [team file](example/testing/team.json) and [app file](example/testing/apps/library.json) as starting points. For a second application, append its ID to `apps`, create `testing/apps/ID.json`, set `app` to that ID and `suite` to its own existing relative directory. Give each suite its own installed Playwright, config, target URLs and projects. Suite directories cannot overlap. When adopting a standalone profile, transfer its settings into the app file and move the old `testing/project.json` out of the suite after backing it up. Keep `publish` set to `local-only`.

Use `tt doctor --app shop --against test` to check the file and environment. Use `tt replay --app shop --against test --trusted-local --project chromium tests/search.spec.ts` to run a path. Omit paths for the full tests directory, use `--impacted support/search.ts` for a dependency or use `--tag smoke` with a suite-local `testing/tags.json` such as `{"smoke":["tests/search.spec.ts"]}`. Review selection gaps even when all selected tests passed. Only use `--trusted-local` on suites, dependencies and fixture code you trust.

For a standalone public project, use `tt init /path/to/suite --target https://example.org --dry-run` and repeat without the dry run to write the profile. Install and configure Playwright in that suite. Use `tt replay /path/to/suite --trusted-local --against preview tests/search.spec.ts`. Omit the environment for a standalone path that uses the suite's own base URL. Team applications require explicit target selection for execution.

## Authenticated replay

In the app file add `"roles":["reader"]`. Add this entry under `targets`, replacing the sample values with the actual deployment and reviewed suite adapter.

```json
"test": {
  "baseURL": "https://test.example.org/",
  "mode": "authenticated",
  "tenant": "demo",
  "fixtureModule": "support/login.mjs"
}
```

Implement the [fixture interface](../packages/targets/src/fixtures.ts) in that module. Login must return storage state. Identify must verify tenant, role, account and expiry. Keep account bindings in the suite's ignored `testing/identities.local.json`, for example `{"version":1,"targets":{"test":{"reader":{"account":"qa-reader"}}}}`. Keep secrets in the project's credential store. Preview `tt init --app shop --session --dry-run`, then omit the dry run and import the generated session fixture in the tests. Run `tt replay --app shop --trusted-local --against test --role reader tests/search.spec.ts`. Use disposable isolated-write targets and a data adapter for record creation. After an interrupted lease, use `tt cleanup --app shop --trusted-local --against test --role reader` once the lease has failed or expired.

## Live tickets, questions and corrections

Configure the team-local ignored `testing/trackers.local.json` with the signed-in principal and allowed repository. Replace both sample values. See the [team examples](../.plan/team-orange/testing/apps/app-a.json) for GitHub labels, Azure DevOps tags, area rules and repository hints.

```json
{"version":1,"profiles":{"issues":[{"provider":"github","principal":"42","repository":"owner/repo"}]}}
```

```sh
url=https://github.com/owner/repo/issues/17
tt doctor --app shop --tracker issues "$url"
tt work --tracker issues "$url" --preview
tt work --app shop --tracker issues "$url" --analyst manual
tt refresh --app shop --tracker issues "$url"
```

Automatic routing needs a matching app rule. Check the selected apps, rules and hints. Retry explicitly with `--app shop` for an unresolved selection or use `--multi-app` for reviewed multiple matches. A bundle can contain multiple tickets. Work continues independently and reports each result. Use `import --export FILE` only to save a **private** offline tracker bundle. Refresh requires an existing import.

Manual analysis places a request under the suite's `.tickettest/inbox`. Write the matching [proposal](../packages/contracts/src/session.ts) to `proposal.json` alongside it and repeat the command. Alternatively, provide a [local analysis](example/analysis.json) with the exact key, revision and evidence IDs, or choose a configured `codex`, `claude` or `copilot` route. Check the dry run first. The evidence search checks authorized sources without questions. Inspect the behavior, sources checked, gaps and refresh arguments. Missing criteria remain blocked until extracted.

Maintain the suite's `testing/owners.json` as a reviewed list of trusted owner IDs. Owner attribution is local and requires organizational verification. Review individual claims with a [decisions array](example/decisions.json) and the current digest. A cited answer must match authorized evidence. Use source `local` for a product owner's explicit correction. Rerun work to recheck supporting evidence. Changed scopes require new decisions.

## Verification, recovery and privacy

A real app supplies a trusted `testing/verification.mjs` default factory returning a [SuiteHost](../packages/cli/src/verification.ts). It receives the suite root, profile, target, role, snapshot, contract and private artifact store. Supply reviewed input files, an isolated collector, semantic review, a proof plan, deployment permission and freshness checks, evidence capture, cleanup and clean replay. Use `--author manual` or another configured author for proposals instead of the host's own proposal. The [example host](example/suite/testing/verification.mjs) accepts one fixed, reviewed miniature only. It assumes the local server is running the checked-out fixture. Never enable arbitrary generated code as trusted local code.

Repeat the same work command after an interruption. Saved analysis, approved decisions and staged candidates are reused when inputs match. Use `--fresh` for a new proof run, including temporary checks. Temporary tests stay outside the suite. Open the private recording link and compare each criterion's millisecond ranges. A setup gap or an unreached assertion needs another run. A failed assertion is a separate outcome. Use `tt diagnose --app library --ticket "$key"` to group first failures and see the next experiment. If promotion was interrupted, retry acceptance with the reviewed digest. Inspect any preserved conflicts under `.tickettest/promotion` before proceeding.

The local review, journal, recordings, alias maps and CLI output are private. Export produces a new randomly named HTML summary or a strict workplace JSON file. Review the exact file offline before deciding whether to share it. Timing is omitted unless requested with `--timing`. Unknown measurements remain null. Counts and rare combinations can still identify a project. No upload occurs.

## CI

Add `--json --non-interactive` to any command. Stdout contains one versioned result. Stderr carries progress. A dry run can read the selected tracker but writes no files and calls no models. For mixed batches the first applicable row wins.

| Exit | Status |
|---|---|
| 2 | Invalid configuration |
| 4 | Infrastructure or cleanup failure |
| 3 | Blocked, awaiting review or incomplete |
| 1 | Failed test |
| 5 | Unstable |
| 0 | Successful operation |

An export's exit code describes file creation. Its verdict describes the ticket. Use work, review or replay for the corresponding CI gate.
