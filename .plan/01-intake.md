# 01 · From a URL to a trustworthy requirement

## Sign in once, use the right identity

Treat tracker access, application login and model authorization as three independent connections. A developer signed into GitHub may still need a test buyer account and may prefer a different model provider. No global sign-in changes by the engine.

| Connection | Local default | Headless option | What doctor proves |
|---|---|---|---|
| Azure DevOps Services | Existing Azure CLI sign-in through Microsoft Entra | Federated workload identity or managed identity granted access in the organization, explicit scoped PAT if needed | Tenant, principal, organization, project and read access to the actual item |
| GitHub.com or configured Enterprise host | Existing GitHub CLI account for that host | GitHub App installation scoped to selected repos, workflow token where sufficient, or explicit fine-grained token | Host, active identity, repo and issue access, separate PR access |
| Offline | Import sanitized export by file | Versioned fixture bundle | Schema, digest, source and capture time |

**No silent fallback across identities.** Resolve an explicit profile first. Otherwise try the matching local CLI interactively, or the declared workload connection in CI. If multiple accounts match, ask once and remember the host and principal ID. If credentials are stale, explain how to sign in and recheck. A missing CLI never makes a PAT mandatory. An export can still feed authoring.

### GitHub adapter

1. Parse only configured hosts and recognized issue paths. Run `gh auth status --active --hostname github.com` for the chosen host. Offer `gh auth login --hostname github.com` if needed. Leave interactive login to the user. Never collect credentials in a prompt.
2. Use `gh api --hostname github.com user` for a user session and compare the stable ID with the profile. Read `repos/OWNER/REPO/issues/NUMBER` and follow pagination for comments and timeline. Prefer the CLI as the authenticated transport so no token needs to enter the coordinator. Pin the host on every call. Prevent inherited environment overrides from changing the selected account.
3. Detect PR-shaped issues. Resolve explicit closing references, linked PRs, relevant review threads, changed paths and merge SHA when accessible. Mark textual mentions as candidates. A PR mentioning ten issues doesn't prove it fixed them all. Cross-repo expansion needs an allowed repository.

See [gh auth status](https://cli.github.com/manual/gh_auth_status) and [gh api](https://cli.github.com/manual/gh_api).

### Azure DevOps adapter

1. Resolve the organization to a configured cloud and tenant. Check `az account show --output json` where available. Offer `az login --tenant TENANT --allow-no-subscriptions` for a user without an Azure subscription. Azure subscription selection alone doesn't establish DevOps access.
2. For public Azure, use the existing CLI session to acquire a short-lived token with `az account get-access-token --tenant TENANT --resource 499b84ac-1321-427f-aa17-267ca6975798 --output json`. Handle stdout only in a dedicated credential process, redact failures, keep the token in memory and send it only to the configured DevOps origin. Verify the authenticated DevOps identity and read the requested item. This route doesn't require the Azure DevOps CLI extension. Alternate cloud and on-premises hosts need an explicit adapter profile.
3. Use the work item API with relations, comments and revision metadata. Map fields per project process, including custom acceptance criteria, repro steps, expected/actual, area, iteration and tags. Resolve artifact links to PRs and commits, including PR status, file paths and relevant discussions. A missing field and a forbidden field must remain distinguishable where the source exposes that distinction.

See Microsoft's [Azure DevOps Entra token instructions](https://learn.microsoft.com/en-us/azure/devops/cli/entra-tokens?view=azure-devops) and [Azure CLI account reference](https://learn.microsoft.com/en-us/cli/azure/account?view=azure-cli-latest).

### Connection failure behavior

Refresh an expired session once if possible. For a denied operation show the resource and missing capability and preserve the chosen identity. A hidden resource may look absent. Respect throttling with bounded backoff, jitter and a resumable cursor. If the issue is readable but the PR isn't, proceed with a visible gap unless that PR is the only source of a required fact. A CI job must never wait for interactive input.

## What to collect

Accept a URL, a qualified ID, a saved ADO query, a GitHub search or a local export. Resolve batches into an immutable list before work starts. Webhooks later trigger the same fetch, with event deduplication and a fresh read. Never execute webhook or ticket content.

Store an immutable, sanitized snapshot per source. Keep provider-specific extensions alongside common fields. Example with abbreviated digests and synthetic IDs:

```json
{
  "schema": 1,
  "key": "github/github.com/acme/library/17",
  "sourceId": "issue-node-17",
  "kind": "bug",
  "state": "open",
  "tags": ["search"],
  "revision": "content-hash-6",
  "evidence": [
    {"id":"body:2","kind":"report","text":"Copying the results URL loses part of C++ & Me."},
    {"id":"comment:C4","kind":"decision","authority":"product-owner","text":"Preserve the literal search title and return only that book in the seeded catalog."},
    {"id":"pr:83","kind":"implementation","paths":["search/form.ts"],"head":"abc123"}
  ],
  "gaps": [{"resource":"pr:83/reviews","reason":"denied"}]
}
```

Use canonical provider IDs internally, with tenant/host and stable repo or collection scope. Preserve aliases after repo moves. Never collapse ADO #17 into GitHub #17 on number or title. A verified mirror relationship may share a scenario, keeping both entry points. Record source URL, author ID, timestamps, content hash and section anchors per evidence item in real snapshots. Authority comes from project policy and verified identity, never a self-description in a comment.

Fetch the full first-party conversation by default within configured bounds. Start with one relation hop, ten PRs and a 2 MB text cap per ticket. Record truncation and continuation pointers. Strip active HTML, preserve lists and tables, normalize time zones and remove secrets. Attachments require allowed origins, type and size checks, and explicit model visibility. Don't follow arbitrary pasted URLs. Keep restricted raw evidence local with expiry. Give each session only the relevant excerpts it is allowed to see.

## Compile the promise before touching the app

Split multi-part acceptance criteria into stable behavior IDs. For a bug, preserve the observed failure separately from the expected result. Capture actor, starting state, user action, visible outcome, prohibited side effects, boundaries, data, required environments, evidence links and unresolved questions. Distinguish required cases from proposed exploratory checks.

| Evidence | Decision |
|---|---|
| AC says editors only. A comment asks whether viewers should also edit. | Keep editor behavior. Record the question. Don't invent an approved change. |
| Product owner explicitly supersedes AC in a later signed-off decision. | Record both anchors, decision owner and supersession. Review the changed behavior. |
| PR implements five retries. Ticket says the user sees one confirmation. | Assert a single confirmation. Leave retry count outside the contract. |
| Bug says “broken” with a screenshot and no intended outcome. | Gather observations, ask for the expected result, keep the obligation open. |
| Work item describes a migration with no visible UI. | Use Playwright request fixtures for an agreed observable API contract if available. Otherwise record the missing observable and escalate. |

A plain-language decision should be enough to settle ambiguity. For example, “After clearing the search, should refreshing restore all titles or the previous filter?” Save the answer with owner and scope. Continue authoring unrelated criteria in the meantime.

## Reprocessing without churn

Hash normalized evidence, the approved behavior contract, and the execution inputs separately. Exclude fetch time and volatile counters. Include edited/deleted comments, changed PR heads and visibility changes in the evidence fingerprint. Re-read before promotion to catch stale work.

- State or tag changes update scheduling and ownership. When [automatic application routing](006A-Repository-intelligence.md#follow-up--automatic-application-routing) is enabled, recheck destinations separately from the behavior digest. Keep existing approvals and specs bound to the original app.
- New comment triggers impact review of affected claims. If promises stay identical, preserve the spec byte for byte.
- New target build or changed helper triggers deterministic replay of dependents.
- Changed expectation creates a proposed contract and spec diff. Retain the prior approved version and its history until review.
- Lost access invalidates affected context for future sessions. Apply retention and purge rules to cached material.

Default to local results. Posting a comment, changing ticket state or opening a PR is a separately enabled integration with its own identity, preview, deduplication key and audit entry.
