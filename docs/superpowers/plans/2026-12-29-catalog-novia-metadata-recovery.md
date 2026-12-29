# Bounded Ad Set Metadata Recovery

Base: production-catalog-novia at 4ed1b34aca97c160afceb750fae080c5b5d60268. Branch: review/catalog-novia-adset-metadata-recovery. No schema/UI/importer/financial changes or deployment.

Source finding: metadata uses the paginated account adsets edge, but historic insights are account-wide and independent of that list. Unknown insight identities abort their page. Re-running only repeats the same list; there is no direct-ID recovery. The actual Meta-side cause for omission of 120251327431920220 on Adv Ima-01 | 7070 cannot be confirmed without a captured provider response; do not label it deleted/archived as fact.

Bounded fix: recover at most one unknown Ad Set per WL/run, only after insight identity/parent/date are valid, using a direct ID read with the existing timeout/usage/rate-limit transport. Verify returned ID, Meta account and Campaign against insight and stored WL ownership, then use existing parent-safe metadata persistence in a fenced transaction. Recheck WL ownership inside the transaction. Do not expand current immutable snapshot or publish page/coverage/checkpoint; finish that WL failed/PARTIAL with an explicit recovered-metadata message. The next explicit Sync builds a new scope from stored metadata and performs actual history queries. Failed verification/permission remains incomplete. Rate limits/timeouts pause through existing machinery, without marking recovery complete. No automated retry run or real API request during development.

Tests: regression for list omission/direct recovery then fresh-run attribution; wrong ID/account/parent, unavailable metadata, missing dates, pagination replay, rate limit/pause, generation fencing/rollback; actual client uses mocked fetch. Existing unknown-outside-scope and legacy Sync tests remain intact. Validate protected-source diffs, TypeScript and lint. Commit/push review branch only.

## Verification and limits

- Recovery/client tests were observed failing before implementation, then passing. Full related suite: 88/88 passed across Meta request/client, Ad Set persistence, Sync batch, manual ownership and transactional Shopee attribution regressions.
- TypeScript (noEmit, incremental false), scoped ESLint, diff checks passed. Independent read-only review found no Critical or Important issues.
- Actual provider response/status for the reported Ad Set was not fetched; no credentials, live Meta API, database, manual Sync or deployment were accessed. Do not claim that the exact object was proven DELETED.
- Meta documents that deleted ad objects may remain retrievable by ID while not retrievable through connections: https://developers.facebook.com/docs/graph-api/changelog/archive/migrations (Deleted/Archive status). This supports the direct-node strategy but is not evidence of the specific object's status.
- Only client.ts and meta-sync-batch.ts production code changes. Existing source-freeze tests for Stage4/5 exclude the now-authorized batch recovery path; all other frozen sources remain checked. Schema, migrations, UI, financial formulas, import production source and Campaign classification are byte-identical to base.
- At most one verified metadata recovery per WL/run. Current run stays PARTIAL; user starts a new Sync to include the recovered object in a new scope and obtain real history/coverage. More than one missing object may require further runs. Unreadable metadata, mismatched ownership/identity/parent or missing history start dates remain incomplete rather than manufacturing completeness or zero data.
- Remote production was verified at base4ed1b34 before the authorized review push.
