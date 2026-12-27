# Catalog Novia Stage 3 Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task by task.

**Goal:** Expand Campaign rows into Ad Sets and read individual Ad Set daily history on Filter, Fix, OFF Filter and OFF Fix.

**Architecture:** Keep the existing shared Campaign table and its summary queries. Read Ad Sets and their Ads for the current Campaign page in one batched repository call. A separate authenticated read action returns paginated AdSetDailyMetric records scoped by Shopee account, Campaign, mode and Ad Set. Campaign history remains available via a separate compact button, including existing Note/completed and reviewer behavior.

**Tech Stack:** Next.js 16.3.3, React 19, Prisma 6, TypeScript, node:test with the existing transpilation loader and mocked database.

**Spec:** User's Stage 3 request in this session; base fb638ad0aaa262bd360c2002a8ee05b64e652420.

## Global Constraints

- Review branch only: review/catalog-novia-stage3. No production push or deployment.
- No schema, migrations, Sync, Shopee import, classification, Overview or financial formula changes.
- No Meta requests on opening either dropdown or Ad Set modal.
- Preserve existing sticky table, scrolling, filters, search and Campaign pagination.
- Missing values remain null and display "Belum tersedia". No Campaign metric fallback, zero filling or synthetic dates.
- Note/completed remain Campaign-only. No new budget or ON/OFF controls.

## Review Focus

- Cross-account and wrong-parent IDs return no history, even for equal names.
- Invalid action input is normalized or rejected before database work.
- Empty histories and null spend/clicks stay distinct from measured zero.
- Page/sort changes and closing/reopening must not show stale data from another Ad Set or request.
- Multiple Ads add supporting names only; no join multiplies daily metrics or Campaign totals.

### Task 1: Scoped read repository and authenticated action

**Files:** Create lib/filter/adset-queries.ts, lib/filter/adset-history.ts, app/shopee/[id]/filter/adset-actions.ts and corresponding tests.

- [x] Write and run failing tests for bulk hierarchy read, empty Campaign, multiple Ads, history pagination/sorting, missing data, account/parent/mode isolation and action authentication/validation.
- [x] Implement getCampaignAdSets(shopeeAccountId, mode, campaignIds) and getAdSetHistory(shopeeAccountId, mode, campaignId, adSetId, params). Use selected fields and no metric joins to Ads; never query CampaignDailyMetric.
- [x] Normalize Ad Set history params (date, spend, costWithFee, clickFp, cpcFp; page sizes 25/50/100). Reuse existing +5% arithmetic without changing Campaign formulas.
- [x] Run repository/action tests using mocked Prisma only.

### Task 2: Shared table expansion and read-only history modal

**Files:** Modify components/filter/filter-table.tsx and campaign-workspace-page.tsx. Create campaign-adset-list.tsx, adset-history-modal.tsx, adset-daily-table.tsx and UI tests.

- [x] Write and run failing rendering/interaction tests for expansion, empty/multiple Ad Sets, multiple Ads, separate Campaign history, partial and empty history, and pagination.
- [x] Pass the batched hierarchy for only the current Campaign page. Keep row totals and existing controls intact. Campaign name toggles the child list; Ad Set name selects the new modal; Histori Campaign opens the existing modal.
- [x] Implement loading/error/empty states, stale request protection, dialog focus/Escape/scroll behavior and server pagination. Show unavailable Shopee/profit fields explicitly; no Note/completed controls in Ad Set history.
- [x] Run related UI/query/Stage 2 regression tests, TypeScript, scoped lint and git diff --check.

### Task 3: Review and publication

- [x] Review full diff against scope and tests; record limitations and results below.
- [ ] Commit and push only review/catalog-novia-stage3. Report SHA and stop for review.

## Execution Record

- Preflight: clean worktree, correct production base fb638ad; existing linked worktree reused; review branch created before first edit.
- Local installed Next.js server/client, Server Actions and data security guides read before implementation.
- Implementation choices: eagerly batch hierarchy metadata for the current Campaign page; preserve independent Campaign history flow; display only stored Ad Set dates, with true server-side history pagination.
- Existing MetaCampaignSettings mounts an automatic Meta reader. FilterTable now passes includeMetaSettings=false to the existing Campaign modal; its Note/completed and reviewer flows remain intact, and the old default remains available to other callers. A regression test verifies no settings reader mounts on this path.
- Related verification: 76/76 tests pass across 15 files, including Stage 2 Sync mock regressions, all Filter UI tests, scoped query/action tests and Campaign history. Command inputs: components/filter/*.test.mjs; lib/filter/{adset-queries,queries-cpc-shopee,adset-sync,meta-sync-batch,meta-sync-work,sync-baseline}.test.mjs; lib/campaign-post-type/filter.test.mjs; app/shopee/[id]/filter/adset-actions.test.mjs.
- Broad safe suite: 903 tests, 842 pass, 61 fail, 189 non-integration files. Fresh base archive reran 37 files with 171 tests: 110 pass, 61 fail. All 61 failures match by file, name, error code and assertion operator. Existing line numbers shift where component mocks were added. Full evidence: 2026-12-27-catalog-novia-stage3-verification.json.
- TypeScript check (tsc --noEmit --incremental false), scoped ESLint and git diff --check passed. No schema, Sync, import, Overview or Campaign calculation source changed.
- Independent read-only review found no Critical/Important findings. Minor expansion glyph encoding was corrected and covered by the toggle test.
- Limitations: browser visual/responsive verification and real database integration were not performed. Shopee attribution remains out of scope; Shopee/profit placeholders are intentional. No database access, migrations, Meta calls or deployment occurred.
