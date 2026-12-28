# Catalog Novia daily-history UI parity

Base: production-catalog-novia at 0048219f1546d3d725fff9c4ceeeeff550527a28.
Required UI reference: production-barra at 9756b7cb666d288983bec3a387a5d194f2118d70, verified against origin and fetched read-only into FETCH_HEAD. No production branch was checked out or updated for this patch.
Review branch: review/catalog-novia-ui-parity.

## Changes and reasons

- `components/filter/history-summary.tsx`: share Barra's exact five-card summary and five-cell compact Meta information markup. Pure presentation; no fetching or business logic.
- `components/filter/campaign-daily-detail.tsx`: use the shared summary without changing values or Campaign table. Compact and full rendered HTML match Barra byte for byte.
- `components/filter/meta-campaign-settings.tsx`: use the shared compact presentation. Existing fetch, manual post type, warnings and noncompact settings stay unchanged. Compact rendered HTML matches Barra byte for byte.
- `components/filter/adset-daily-detail.tsx`: compose WL, Budget, Status, Tanggal Mulai Tayang, Total Spend and the five Meta fields in the same order/styles. WL is from the scoped parent connection; numeric/delivery data is solely Ad Set data. Targeting and creative fields are not persisted by Stage 2 and display the existing em dash, with no Meta request or Campaign substitution.
- `components/filter/adset-history-modal.tsx`: replace the Stage 3 explanatory paragraphs with the shared summary layout, preserving loading/error, scroll lock, focus, stale-response protection and server pagination. Match Barra modal header spacing/title.
- `components/filter/adset-daily-table.tsx`: restore Barra table/header/footer classes, cell spacing, colors, TOTAL label and em-dash placeholders. Keep the first eleven applicable columns, no Note/Selesai or nonfunctional sorting buttons. Keep existing Ad Set pagination and arithmetic. Footer uses all stored history, with an accessible label. Empty or incomplete data is never zero-filled.
- `lib/filter/adset-queries.ts`: select AdSet.dailyBudget and startTime; add a scoped AdSetDailyMetric spend aggregate for the all-history summary. If any stored spend is null, or history is empty, the total remains null; known zeros remain zero. Constant four repository calls, no per-Ad/Ad-Set/day loops or Campaign metric reads.
- `components/filter/adset-ui-parity.test.mjs`: compare actual Barra source component rendering with current summary/table styles and protect existing dropdown, notes/completed, review, formulas and Meta reader source.
- `components/filter/adset-history.test.mjs`, `adset-history-modal.test.mjs`, `lib/filter/adset-queries.test.mjs`: update placeholder/style expectations and modal composition; cover own-data summaries, empty/partial history, global total vs page total, account/parent isolation and bounded read count.

## Verification

- RED: parity test reproduced the missing sticky-header class and missing Barra summary layout; query test reproduced absent own-Ad-Set budget/start/total fields.
- GREEN: 49 related tests across Filter UI, Ad Set query/action, Campaign history and post type pass. Covers all four modes, dropdown, multi-Ads, null vs zero, pagination and late/unmounted requests, including the two approved follow-up corrections below.
- TypeScript: `node node_modules/typescript/bin/tsc --noEmit --incremental false` passed.
- Scoped ESLint and git diff --check passed. Independent read-only review found no Critical/Important issues.
- Required comparison: inspected `git diff production-catalog-novia` and `git diff 9756b7cb666d288983bec3a387a5d194f2118d70` for the affected history components. Shared Campaign summary changes only extract presentation, verified by exact HTML comparisons. Barra's Campaign table and note/completed flow remain unchanged.
- Protected source matches the Catalog Novia base: Campaign dropdown/list behavior, Campaign modal/table, review, actions, financial formulas, schema, Sync, Shopee import and Overview. The sole FilterTable change restores the existing Campaign settings reader; no new Meta endpoint or Ad Set reader.

## Approved follow-up corrections — 2026-12-28

- Follow-up base: 96470173e469ab15aea193009e2d7d80543d0753 on the same review branch.
- Footer TOTAL is now returned by the existing account/Campaign/Ad Set-scoped aggregate over every stored date. The same aggregate also sums/counts clickFp, so read count stays constant at four. The table receives these totals rather than summing the visible page. Existing +5% and total-spend/total-click CPC formulas and null/zero handling are preserved. Pagination, row data and every CSS class remain unchanged.
- The user explicitly approved restoring MetaCampaignSettings for legacy Campaign history. FilterTable no longer passes includeMetaSettings=false; the modal uses its existing default reader, existing action and existing endpoint. No Ad Set Meta read is added. Note/Selesai and Campaign review remain unchanged.
- Regression tests first reproduced both findings, then passed for all-history totals across page/sort/size changes, empty/partial/zero data, zero-click CPC, server-to-footer data flow, restored Campaign settings and unchanged Barra styling.

No live database, Meta request, migration, deployment or production push is used for this work. Browser visual verification has not been performed; parity is verified from actual reference markup and rendered class/layout comparisons.
