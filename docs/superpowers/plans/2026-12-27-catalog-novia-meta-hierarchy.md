# Catalog Novia Meta hierarchy implementation plan

> **For agentic workers:** Use superpowers:executing-plans task by task. Final verification authorizes commit/push only to `review/catalog-novia-stage2`. No deployment, production database access, or live Meta requests.

**Goal:** Persist Campaign → Ad Set → Ads and independent daily Ad Set insights.
**Architecture:** Reuse account-wide Ad Set metadata already fetched for Campaign budgets. Finish existing Campaign work unchanged, then persist bounded hierarchy batches, fetch account-wide Ads pages, and fetch monthly Ad Set insights. Each page and cursor commit under the existing lease/generation fence. Publish range coverage and monotonic Ad Set checkpoints only after all provider pages commit. Missing values remain nullable; never delete metrics or infer them from Campaign history.
**Tech Stack:** Next.js 16.3.3, Prisma 6/MySQL, TypeScript, node:test with mocked provider/database.
**Spec:** User-approved Stage 2 requirements in this conversation (2026-12-27).

## Global constraints
- Work in the existing isolated worktree on production-catalog-novia.
- Additive migration only; no migration execution, db push/reset, live Sync or production access.
- Preserve Campaign budgets/classification/metrics, Overview sources, Shopee imports, WL/auth and traffic providers.
- No automatic scheduler configuration changes; shared Sync code will support the new phases when invoked after deployment/migration approval.
- Original implementation stopped before commit. Final verification authorizes creating, committing and pushing only `review/catalog-novia-stage2` after verification; production branch refs must remain unchanged.

## Review focus
- Missing/renamed parents: reject inconsistent provider relationships rather than silently completing coverage.
- Resume old cursors: fetch missing hierarchy metadata once when no reusable Ad Set snapshot exists.
- Partial pages: preserve existing metrics, no coverage/checkpoint publication until final page.
- Null versus zero: absent fields do not erase known values and explicit zero persists.
- Empty pages/no budget: valid empty responses may complete coverage; budget does not gate Ad Set history.

### Task 1: Schema and request contracts
- [x] Test request contracts and schema/migration via Prisma validation/diff without a database.
- [x] Add AdSet, Ad, AdSetDailyMetric and AdSetInsightCoverage, plus Campaign reverse relation only. Match existing decimal precision; restrict deletion of parents.
- [x] Add account-wide Ads requests, Ad Set names/times/budgets and daily level=adset request/types.

### Task 2: Persistence and coverage
- [x] RED: mocked transaction tests for identity/rename/many children, nullable/zero metrics, parent/range validation, final-page coverage and separate checkpoints.
- [x] GREEN: implement lib/filter/adset-sync.ts with bounded hierarchy upserts, independent history plan, field-isolated metric writes and completed range publication.
- [x] Verify related tests.

### Task 3: Resumable integration
- [x] RED: extend batch harness with new tables/provider fixtures; test full run, pagination/resume, partial error/rate limit, fencing, retry and independent checkpoints.
- [x] GREEN: append hierarchy and Ad Set insight phases to existing batch workflow, reuse metadata snapshot; legacy cursor fallback. Preserve Campaign results.
- [x] Add progress labels for new phases only (no Overview number/UI workflow changes).
- [x] Verify Prisma validate/generate offline, TypeScript and all safe mock/unit tests. Do not execute existing DB-backed integration tests against configured environments.
- [x] Review diff; report limitations and stop for review.

## Execution ledger
- Branch verified; clean existing linked worktree. Local Next.js use-server documentation read.
- Ruling: use additive range coverage rows plus AdSet.historySyncedThrough; no Shopee coverage fields/tables in this stage.
- Ruling: no actual DB-backed test execution; dummy local URL for schema tools only, no loading secret values.


## Verification and review
- Related Sync suite: 82 passed, 0 failed (mock provider/database; includes Campaign regression, metadata pagination, legacy cursors, stale generation, 120-set finalization, null/zero preservation).
- Prisma validate and offline migration diff: passed. Prisma Client generated with installed local engines; no database connection.
- Next route types generated without reading project env files; TypeScript --noEmit --incremental false: passed. git diff --check: passed.
- Broad safe suite: 884 tests, 823 passed, 61 failed across 186 non-integration files. Excluded all database integration tests.
- Baseline verification: reran the 36 failing files against a temporary snapshot of unchanged HEAD; 169 tests, 108 passed, 61 failed. Failure names match exactly. These failures are pre-existing; no out-of-scope fixes made.
- Independent read-only reviewer found no Critical/Important issues. Corrected coverage comment and added legacy/paginated metadata plus 120-set finalization regression tests.
- Final fix: explicit null insight fields preserve old known values and create nullable data, verified RED to GREEN.
- Final verification resolved the parent lookup issue: each Ads batch reads only referenced Ad Set parents and fetches existing Ad parents once, eliminating per-Ad identity reads while retaining the post-upsert parent guard.
- Limitations: no real Meta request, no SQL application or real DB integration execution. Ad Sets missing both start_time and created_time and an independent checkpoint have no initial history range; final verification now explicitly marks the WL FAILED/run PARTIAL with a stored reason. No invented Campaign-derived start/history. Empty completed ranges do not infer zero metrics.
- Ruling: retain only two additional Sync phase labels in the Overview Sync component; no Overview query/source/calculation changes.
- No commits, pushes, deploys, migrations, scheduler changes or production access.

## Final verification before review branch

- Baseline is `9756b7cb666d288983bec3a387a5d194f2118d70` (the untouched production-catalog-novia branch tip before Stage 2).
- FK/lifecycle: no application hard-delete entry point for Campaign or WL exists. `deleteShopeeAccount()` detaches WL by updating only `MetaAccount.shopeeAccountId`, then deletes the Shopee row. `moveWlConnection()` likewise changes only ownership, preserving Campaign/AdSet/Ad IDs and history. New FKs reference Campaign.id or AdSet.id, not Shopee ownership. RESTRICT remains intentional for a direct parent deletion with children. Lifecycle tests passed; no production database or actual SQL deletion used.
- Missing initial dates: reproduced the old false COMPLETE result with a failing test, then fixed it. Valid sibling history still completes. Unknown initial history receives no coverage/checkpoint, old metrics remain intact, and retry recovers when Meta metadata provides a start date. Legacy cursors without the new missing-date field receive the same explicit PARTIAL result.
- Ads parent queries: one scoped, narrow parent lookup for distinct referenced Ad Set IDs plus one bulk existing-Ad identity lookup per nonempty batch; no per-Ad findUnique. Required upserts retain parent integrity checks. A 50-Ad regression test verifies bounded reads and rename idempotence.
- Related suite: **107/107 passed**, including all existing WL connection and Shopee account-management tests, Campaign regressions, null/zero preservation, pagination/resume, stale generation, partial failure, rate limit and 120-set finalization.
- Broad safe suite rerun: **887 tests, 826 passed, 61 failed** across 186 non-integration test files. A fresh archive of baseline commit reran all 36 failing files: **169 tests, 108 passed, 61 failed**. All 61 signatures match by test file, line, name, error code and assertion operator. Evidence and full signature list are in `2026-12-27-catalog-novia-stage2-verification.json` beside this file.
- Migration reverified: all 31 existing model bodies are byte-identical after excluding the added Campaign reverse relation. Independent offline Prisma diff exactly matches the prepared SQL: four CREATE TABLE statements and four ADD FOREIGN KEY statements against new tables only; no existing table alterations or data statements. Prisma validate, TypeScript and git diff --check passed.
- Independent read-only review of these fixes found no Critical/Important regression. No Stage 3 changes, production migration, Meta request or deployment.

### Pre-existing broad-suite failures
- components/adsterra-roi/adsterra-workspace-tabs.test.mjs:27 — tab client owns presentation state only and does not import business modules
- components/adsterra-roi/campaign-status-ui.test.mjs:7 — Adsterra campaign list exposes the correct action for every API status
- components/adsterra-roi/campaign-status-ui.test.mjs:18 — Power action opens an AlertDialog and PATCH remains behind explicit confirmation
- components/adsterra-roi/campaign-status-ui.test.mjs:29 — confirmation keeps synchronous locking, loading, cancellation, and verified status updates
- components/adsterra-roi/custom-bid-ui.test.mjs:7 — placement table renders ID/GLOBAL prices without rounding and preserves pagination
- components/adsterra-roi/custom-bid-ui.test.mjs:75 — Custom Bid mutation actions authenticate and scope to the stored campaign
- components/adsterra-roi/custom-bid-ui.test.mjs:90 — existing editor fields support localhost create and keep edit/delete controls
- components/adsterra-roi/custom-bid-ui.test.mjs:109 — create rollout is server-only and existing authentication/scope remains mandatory
- components/adsterra-roi/placement-ctr.test.mjs:20 — placement table shows aggregate CTR between ROI and Status and keeps horizontal scrolling
- components/adsterra-roi/placement-ctr.test.mjs:41 — Adsterra placement CPM appears immediately after Custom Bid without altering decisions
- components/clickadu-roi/clickadu-workspace-tabs.test.mjs:8 — Clickadu workspace defaults to Campaign and mirrors the Adsterra tab styling
- components/traffic-balances/balance-view.test.mjs:25 — compact Overview and Dashboard preserve balance values and flag stale balances
- components/traffic-balances/balance-view.test.mjs:51 — compact error/loading states do not invent balances or successful timestamps
- lib/adsterra-roi/analysis.test.mjs:74 — Adsterra analysis and blacklist target: ROI 20 and CTR 5 is blacklisted
- lib/adsterra-roi/analysis.test.mjs:74 — Adsterra analysis and blacklist target: zero impressions cannot be safe
- lib/adsterra-roi/analysis.test.mjs:74 — Adsterra analysis and blacklist target: zero impressions with clicks cannot divide by zero
- lib/adsterra-roi/blacklist-action-contract.test.mjs:5 — Adsterra replacement authenticates and reruns server analysis from original inputs
- lib/adsterra-roi/blacklist-safety.test.mjs:1 — lib\adsterra-roi\blacklist-safety.test.mjs
- lib/adsterra-roi/blacklist.test.mjs:67 — target independently evaluates CTR instead of trusting a candidate flag
- lib/adsterra-roi/campaign-status-action-contract.test.mjs:7 — campaign activity actions authenticate, scope config ownership, and keep campaign ID server-authoritative
- lib/adsterra-roi/config-repository.test.mjs:7 — same source tag is allowed when editing the owning config
- lib/adsterra-roi/custom-bid-write.test.mjs:1 — lib\adsterra-roi\custom-bid-write.test.mjs
- lib/adsterra-roi/security-contract.test.mjs:5 — Adsterra actions authenticate, scope credentials, and keep secrets server-side
- lib/adsterra-roi/ux-contract.test.mjs:25 — Adsterra explains the Rp1.000 minimum and labels insufficient spend
- lib/adsterra-scheduler/runner-contract.test.mjs:5 — production scheduler wiring reuses existing credential, client, and verified activity flow
- lib/adsterra-scheduler/toggle.test.mjs:19 — auto schedule action authenticates and never calls Adsterra provider activity code
- lib/adsterra-scheduler/toggle.test.mjs:27 — campaign UI keeps automation separate from the existing manual Power action
- lib/clickadu-history/daily-sync.test.mjs:30 — automatic catch-up processes each date, advances coverage after persistence, and gets current budget once
- lib/clickadu-history/daily-sync.test.mjs:53 — failed API or persistence never advances the failed date
- lib/clickadu-history/persistence.test.mjs:6 — upsert uses config and date identity and only updates available API fields
- lib/clickadu-roi/blacklist-action-contract.test.mjs:5 — blacklist replacement is explicit, authenticated, scoped, and re-derives candidates
- lib/clickadu-roi/blacklist.test.mjs:75 — replacement succeeds only after an exact post-write verification
- lib/clickadu-roi/blacklist.test.mjs:82 — NO_CHANGE skips Clickadu PUT
- lib/clickadu-roi/blacklist.test.mjs:90 — verification rejects extra and missing zones
- lib/clickadu-roi/blacklist.test.mjs:95 — ordinary PUT HTTP failure is never reported as success
- lib/clickadu-roi/blacklist.test.mjs:101 — ambiguous write is resolved by one read verification without a second PUT
- lib/clickadu-roi/ui-contract.test.mjs:5 — Clickadu page exposes configuration, read-only analysis, and copy-only candidates
- lib/clickadu-roi/ui-contract.test.mjs:50 — Clickadu analysis uses a synchronous in-flight guard and resets loading
- lib/clickadu-roi/ui-contract.test.mjs:61 — Clickadu explains the Rp1.000 minimum decision cost
- lib/dashboard/adsterra-overview.test.mjs:68 — Adsterra overview stays a passive foundation, not a Dedetstudio page section
- lib/dashboard/shopee-overview.test.mjs:19 — Shopee Overview loads only the latest scoped commission and click activity
- lib/filter/campaign-modes.test.mjs:28 — shared query keeps ownership, aggregate-safe date joins, and global pagination
- lib/filter/first-delivery-query.test.mjs:129 — workspace and history show the delivery label without changing input or table layout
- lib/filter/server-pagination.test.mjs:6 — filter URL state validates defaults, WL, start sorting, and page sizes
- lib/filter/server-pagination.test.mjs:13 — filter search, sort, direction, and page-size changes reset page
- lib/filter/server-pagination.test.mjs:32 — filter reset clears search/range/sort/page while preserving page size
- lib/filter/server-pagination.test.mjs:49 — queries paginate and order aggregated campaign/history data on the server
- lib/filter/sync-button-location.test.mjs:5 — Meta sync is scoped from Shopee detail and absent from Filter
- lib/filter/unresolved-budget-query.test.mjs:102 — duplicate alert shows groups, scoped identities and dates in all workspaces without changing unresolved
- lib/filter/unresolved-budget-query.test.mjs:118 — all four workspaces expose named unresolved details in a bounded native disclosure
- lib/meta-campaign-settings/reader.test.mjs:1 — lib\meta-campaign-settings\reader.test.mjs
- lib/overview-groups/route.test.mjs:6 — group route keeps the branch's individual Traffic surface and reads member scope once for either role
- lib/shopee-click-import/importer.test.mjs:10 — final click import reparses, locks, rematches, then persists
- lib/shopee-click-import/importer.test.mjs:22 — changed file and stale match never persist
- lib/shopee-import/route-contract.test.mjs:5 — Import Shopee is the first account workflow without changing existing routes
- lib/traffic-balances/service.test.mjs:18 — uses exact account/provider credential scope without requiring campaign config
- lib/traffic-balances/service.test.mjs:68 — success timestamp is taken after the provider completes
- lib/traffic-credentials/schema-contract.test.mjs:5 — TrafficCredential is additive, provider-scoped, and stores only encrypted secret
- lib/traffic-roi/dedet-no-daily.test.mjs:24 — all non-daily Traffic server functions and protected modules remain byte-identical
- lib/traffic-roi/dedet-no-daily.test.mjs:44 — old Traffic overview URLs render only Meta with no Traffic query, while balances and Replace history remain
- lib/traffic-roi/dedet-no-daily.test.mjs:75 — Overview loads Meta and Replace history only, not Traffic daily coverage/overview
