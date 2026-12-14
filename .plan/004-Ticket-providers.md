# 004 · Ticket providers

Resolve an ADO work item, GitHub issue or local export into a reproducible evidence snapshot using the developer’s existing identity.

**Requires** [001 Core engine](001-Core-engine.md), [003 Application profiles](003-Application-profiles.md)

Read [the design](01-intake.md) and the [execution tracker](TRACKER.md) before starting. Paths below are relative to the repository root.

**006C update** — Evidence can include stable parent and thread IDs and the PR base. GitHub review replies and Azure DevOps thread replies retain author, creation, edit and available commit context. Absent parents become explicit gaps. Offline hashes cover these optional fields. Legacy exports remain readable. See the recorded transport checks in [trackers.test.ts](../tests/engine/trackers.test.ts).

## Deliverables

- `packages/contracts/src/tracker.ts` — Tracker, TicketRef, Snapshot, Evidence and Gap schemas.
- `packages/trackers/src/identity.ts` — Explicit profile, CLI account and workload identity selection.
- `packages/trackers/src/ado.ts` — Azure DevOps work items, revisions, relations, comments and PRs.
- `packages/trackers/src/github.ts` — Issues, timeline, comments, labels, linked PRs and reviews.
- `packages/trackers/src/file.ts` — Sanitized offline import and export.
- `tests/engine/trackers.test.ts` — Recorded transport fixtures and identity mismatch tests.

## Decisions and interface

Implement probe(profile), resolve(input) and capture(ref, previous?). Use stable provider and resource IDs with host and collection or repository scope. Preserve display aliases separately. A snapshot contains normalized fields, provider-specific data, evidence anchors, revision digest, capture time and explicit gaps.

Local defaults are gh for GitHub and az for Azure DevOps. Use the account checks and credential handling in the intake design. Support explicit workload identities and scoped tokens. Never switch accounts silently. Keep tracker, application and model authentication separate.

## Build in order

- [x] Implement file import first. Validate source and digest. Register one obligation per resolved ID and freeze batch membership before authoring.
- [x] Add doctor probes for selected host, tenant, principal and resource. Offer gh auth login or az login when applicable. Keep interactive sign-in out of CI.
- [x] Implement paginated fetches, process-specific AC mappings and bounded PR enrichment. Preserve conflicting comments, author IDs, state, tags, linked builds and missing permissions.
- [x] Normalize markup and timestamps, sanitize before storage and fingerprint meaningful content. Keep cursors for throttled requests and record truncation.
- [x] Add import and refresh commands. Diff edited comments, deleted evidence and changed PR heads. Route access loss separately from intentional deletion.

## Automated acceptance checks

- [x] Replay recorded responses for both trackers with multiple pages, partial PR access, 429 recovery and custom fields. Round-trip the sanitized export offline.
- [x] Same issue number across hosts creates distinct paths. A moved repository retains its identity. An unchanged refresh creates no new obligation.
- [x] With opted-in test accounts, import one issue using gh and one item using az without a manually supplied token. Verify a wrong account stops before reading content.

## Follow-up in 006C

The [conversation work in 006C](006C-Autonomous-evidence-resolution.md#comment-interpretation-and-supersession) extends the original capture scope. Preserve provider thread and parent IDs where available, stable chronology, provenance and explicit gaps across import, refresh and offline export. Keep semantic interpretation in intelligence.

## Definition of done

File, gh and az intake produce comparable snapshots with traceable evidence. Log live integration results separately from fixture results. Record evidence and any remaining limitations in the [tracker](TRACKER.md).

**Outside this phase** — External publication, tracker state changes and deciding which requirement is correct.

Next in sequence · [005 AI providers](005-AI-providers.md)

## Local intake

Run `npm run build` in the workspace. Use a private, trusted profile per connection. The CLI checks the active account against the pinned principal. It never signs in or switches accounts. Keep tracker profiles separate from application profiles. Examples for `testing/github.local.json` and `testing/ado.local.json` follow.

```json
{"provider":"github","host":"github.com","repository":"sample/books","principal":"12345","allowedRepositories":[]}
```

```json
{"provider":"ado","organization":"example","project":"Team A","tenant":"tenant-id","principal":"devops-user-id","fields":{"acceptance":"Custom.AcceptanceCriteria"}}
```

For GitHub CLI use the numeric account ID as a string. For Azure use the Entra tenant ID and the organization's authenticated DevOps user ID. Replace the example field mapping with the project's reference names or omit it for standard fields. GitHub Enterprise requires an explicit hostname. Azure support targets public DevOps Services.

```sh
node packages/cli/tickettest.mjs doctor . --tracker testing/github.local.json 'sample/books#17'
node packages/cli/tickettest.mjs import . --tracker testing/github.local.json 'sample/books#17' --export .tickettest/books.json
node packages/cli/tickettest.mjs refresh . --tracker testing/github.local.json 'sample/books#17'
node packages/cli/tickettest.mjs import . --tracker testing/ado.local.json 'example/Team A#42'
node packages/cli/tickettest.mjs import . --file .tickettest/books.json
```

The same commands accept full issue or work item URLs, a GitHub `search:is:issue is:open` or an Azure `query:SAVED-QUERY-ID` for a flat saved query. Quote inputs containing spaces. Each invocation freezes its resolved membership. Refresh requires existing obligations. Run import for new members. Doctor reads the selected resources without writing a journal. Import and refresh print job IDs, paths, revisions, evidence changes and gaps. A primary read failure after resolution records a blocked obligation and exits 2. Optional evidence gaps stay visible. Export creates a new file only after successful primary reads.

For CI set `"auth":{"kind":"token","env":"TRACKER_TOKEN"}` for a scoped GitHub user token or Azure PAT. Use `"kind":"workload"` for a pre-issued GitHub installation token with a verifiable GraphQL viewer node ID or an Entra access token for DevOps. The caller manages issuance and rotation. Only set the variable name in the profile. PAT authentication verifies the DevOps identity and collection but cannot independently attest the Entra tenant. Only use profiles and offline bundles from trusted sources. The digest detects changes and provides no publisher authentication. Review exports for sensitive content before sharing.

### Azure DevOps work item links

All three forms below identify the same work item in the configured organization and project.

- `https://dev.azure.com/example/Team%20A/_workitems/edit/42`
- `https://example.visualstudio.com/Team%20A/_workitems/edit/42`
- `https://example.visualstudio.com/DefaultCollection/Team%20A/_workitems/edit/42`

The adapter normalizes links to the configured DevOps Services origin before fetching. It ignores share parameters and fragments. Projectless links use the configured project. Capture checks the project returned by the API. The collection ID and work item ID determine the obligation.

The Azure CLI transport sets `X-VSS-ForceMsaPassThrough: true` on the identity probe and subsequent reads, matching the Azure DevOps CLI SDK. For an organization using a personal Microsoft account, omitting this header can cause a 403 even when Azure Boards works. To compare the CLI identity with the profile, run the following read-only command with your organization name.

```sh
az rest --resource 499b84ac-1321-427f-aa17-267ca6975798 \
  --headers 'X-VSS-ForceMsaPassThrough=true' \
  --url 'https://dev.azure.com/example/_apis/connectionData?api-version=7.1-preview.1' \
  --query authenticatedUser.id -o tsv
```

## Verification

Run `npm run build && node --test tests/dist/engine/trackers.test.js`. Fixtures are synthetic. For each live test explicitly set `TICKETTEST_LIVE_GITHUB` or `TICKETTEST_LIVE_ADO` to a private JSON file containing a `profile` object as above and an `input` string for one approved test ticket. Run locally outside CI. The test checks a mismatched principal first, then reads the item using the existing CLI session in a temporary workspace. Keep raw ticket data and credentials out of logs.

Journal migration 002 stores frozen membership and capture history. Use `captureHandler(journal)` for the capture stage and `latest(journal, canonical)` for the active snapshot. A failed primary refresh hides the preceding snapshot from that lookup. Historical rows remain in the private journal. Refresh re-reads from the start and reports continuation cursors for incomplete pages. No attachment downloads, publication or tracker mutations are performed.
