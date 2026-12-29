# Bounded Parent Campaign Recovery

Base production-catalog-novia f0217733. Branch review/catalog-novia-parent-campaign-recovery. User supplied production SELECT: local WL25 / Meta1322802686554673 / Shopee2 matches; parent120251327431900220 and AdSet120251327431920220 both absent. Read-only GET parent at 2026-12-29T10:21:39Z returned HTTP200, ARCHIVED, same Meta account, name PROFIT CCTV, COLOKAN, KIPAS LAMPU, start_time2026-07-22; no daily/lifetime budget fields. Previous direct AdSet response ARCHIVED and matching parent/account was also HTTP200.

Confirmed blocking condition: f0217733 recovery requires parent already stored. Ordinary metadata persistence saves only Campaigns returned by the account campaign edge; missing historic parents have no direct-ID recovery. ARCHIVED status is verified, but no full list request is needed to assume its provider filtering details.

Use the existing bounded one-node Sync transport for one additional parent GET only when the exact parent is absent locally. Verify ID, Meta account, name/date/budget shapes. Revalidate ownership globally inside the existing generation-fenced transaction, create parent through existing persistence with an opt-in create-only/no-op-update policy, then persist AdSet; verify returned ownership. Never reparent or overwrite an existing Campaign, even on a concurrent unique-ID collision. Metadata and failed progress commit atomically. Keep current immutable snapshot and PARTIAL, no current-page/coverage/checkpoint writes; next manual run uses a new snapshot. Preserve pause/rate/deadline/HTTP retry mechanics. No hardcoded production IDs.

Reuse campaignSyncMetadata(parent,[],wlId); absent budget remains UNRESOLVED/null, never infer a Campaign total from the single recovered child or publish a budget snapshot. Preserve existing Campaign financial/history rules; no spend/history backfill.

Safe reason stages distinguish AdSet lookup/identity, parent lookup/identity/ownership, metadata validation/persistence. Keep numeric code/subcode only, never raw credential-bearing messages. No schema/UI/Overview/import/scheduler changes. Tests first: missing parent success+next-run history; wrong IDs/account/foreign owner/races; rollback and stale generation; rate limit/deadline/resume; no extra parent GET when present; defaults unchanged. TS/lint/relevant regression verification; report diff for review. No production push/deployment/full Sync.

## Result and verification

- Missing-parent regression was observed failing before implementation; all added scenarios passed after the fix.
- Related regression suite: 98/98 passed (Sync batch/pagination/lease, hierarchy persistence, client deadlines/rate limits, parent recovery and existing Shopee attribution/manual fields). Additional malformed-parent case passed after final adjustment.
- TypeScript noEmit/incremental false, scoped ESLint and diff checks passed. Independent read-only review found no Critical or Important findings.
- Diff: client.ts adds bounded parent node GET and optional numeric subcode on Sync errors; persistence.ts adds opt-in create-only without changing default metadata upserts; meta-sync-batch.ts verifies/rechecks parent then saves parent+child atomically; new meta-hierarchy-recovery.ts formats safe fixed stages. Tests and this evidence document accompany those changes.
- Exactly one live GET was made in this task, to the specified parent ID, with HTTP200 and no Meta error code/subcode. No full Sync, database writes, schema/migration changes, budget/history backfill, production push or deployment.
- Metadata-only recovery does not fabricate Campaign budget from the recovered child. The verified parent response lacks budget; UNRESOLVED/null is retained under existing rules. The current run stays PARTIAL and publishes no failed-page history/coverage/checkpoint. A subsequent manually started Sync obtains Ad Set history under a new immutable scope; existing Campaign history rules are unchanged.
- Cause distinction: database absence and the parent-required guard are confirmed by user SELECT plus actual Meta response/source. No capture of the historical account-list response exists, so the precise provider-side reason for its omission from that earlier list is not asserted.
- Remote production verified unchanged at f0217733 before review publication.
