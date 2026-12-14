# CI replay

Use Node 24 from the workspace root. Both providers run the same two approved Chromium specs against a fresh loopback Library preview.

```sh
npm ci
npm ci --prefix .plan/example
npm run build
node node_modules/@playwright/test/cli.js install chromium
node examples/ci/run.mjs pr
node examples/ci/run.mjs full
node examples/ci/run.mjs release
```

Copy [github-actions.yml](github-actions.yml) under `.github/workflows/` for PRs, nightly runs and published releases. It also accepts a reusable workflow input named `mode`. Use the [Azure jobs template](azure-pipelines.yml) from a root pipeline like this one. For Azure Repos configure PR build validation on the protected branch.

```yaml
trigger:
  tags:
    include: ['v*']
pr:
  branches:
    include: [main]
schedules:
  - cron: '17 3 * * *'
    branches:
      include: [main]
    always: true
jobs:
  - template: examples/ci/azure-pipelines.yml
    parameters:
      ${{ if eq(variables['Build.Reason'], 'PullRequest') }}:
        mode: pr
      ${{ elseif startsWith(variables['Build.SourceBranch'], 'refs/tags/') }}:
        mode: release
      ${{ else }}:
        mode: full
```

PR selection compares the merge commit to its first parent and always includes the clear-search control. Missing history or unmapped changes expand to the full suite. Scheduled and release runs exercise every project and record missed failures. Pass reviewed `expanded` IDs back into the next impacted selection and previous attempt durations in milliseconds as `durations` keyed by ID. The miniature starts without history. Each project assigns whole files to shards. Known IDs stay visible in full results and their qualified assertion failures do not fail the clean gate. Incomplete evidence blocks either lane.

Each run writes its manifest, shard summaries with content references and aggregate under `ci-results/run-*/`. A missing verdict means the run did not finish. The coordinator retains raw reports under `.tickettest/ci/blobs`. Hosted scratch storage expires with the job. Configure restricted retention there if later access is required. Keep local SQLite, leases and raw reports out of shared artifacts.

## Host boundaries

Use disposable hosted agents for PRs. Keep tracker, authoring, publication and shared target credentials out of replay jobs. The example loads the fixture from the checkout and checks its build header and page before listing tests. For deployed targets use the app's independent deployment controls. Serialize jobs for the same shared target through one CI concurrency group or an external lease provider. A local SQLite lock protects one coordinator directory only.

For a custom host, use one private coordinator directory per team, app and target. Pass `dispatch` the pinned manifest and a host that executes only its assigned project and paths, uses one worker per account, applies the seed and isolates writes by lease namespace. Return the original lease with the runner report. Reconciliation must confirm worker termination and clean exactly that namespace, including after a crash. Only the coordinator writes receipts and calls `merge`. Remote workers need the immutable inputs and a return channel for reports.

## Optional ADO comment

Use a separate trusted process with the team's persistent proof store, an enabled destination for the originating ADO instance and an allowlist of artifact digests authorized for that ticket. The HTTPS artifact service must enforce access to `/artifacts/<digest>`. Call `preview` with the retained proof packet reference. Show the text, instance and ticket to the reviewer. Pass the approved preview hash to `publish` only after explicit approval. The host supplies a scoped `Comments` connection with marker lookup and comment creation on that instance. No live credentials or connection are bundled.

Retain the delivery files across retries. If a response is lost, retry with the same inputs to look up the marker. An unresolved intent requires manual review. Neither replay nor preview sends a comment.
