# Catalog Novia Stage 5 Implementation Plan

**Goal:** Add per-Ad-Set/day Note and Selesai using the existing Barra controls, with no other behavior changes.
**Base:** production-catalog-novia at 92690fd15282707f62b7c42e6a43f375f622da2c.
**Branch:** review/catalog-novia-stage5; commit/push authorized only here, no deployment or manual migrations.
**Architecture:** Add nullable TEXT note and Boolean completed default false to AdSetDailyMetric. Read them through existing scoped history queries. Add an authenticated manual action using the existing note normalizer and one atomic updateMany scoped to metric, Ad Set, Campaign, mode and Shopee account. Duplicate only the small Ad Set-specific manual editor rather than refactoring Campaign controls. Preserve eleven financial columns/classes/totals and append the two existing compact manual cells. No Campaign fallback or review calls.
**Tech stack:** Next.js server actions, React, Prisma/MySQL; mock/unit tests only.

- [x] Write failing tests for schema delta, scope/auth/validation, independent rows, field-only updates, query DTO and manual controls.
- [x] Add exactly two fields and additive ALTER TABLE migration; validate and generate offline only.
- [x] Add the scoped action; read actual note/completed; wire compact controls through detail/modal scope. Include inputs in existing modal focus trap.
- [x] Reuse existing sort/pagination behavior for Note/Selesai; preserve financial totals and empty state with thirteen columns.
- [x] Verify Sync/import source remains unchanged and field-only upserts preserve manual values with regressions.
- [x] Run TypeScript, relevant tests, scoped lint and diff checks; perform independent review; prepare the verified changes for the authorized commit/push to the review branch only.

## Decisions

The requested behavior/design and schema permission are explicit, so no additional business decisions or confirmation are needed. The existing manual helper trims and caps notes at 2000 characters, maps blank to null and saves completion as a Boolean. Authentication follows existing global-user access; data scope is bound to the account through Campaign and MetaAccount. Atomic scoped mutation avoids the ownership-check/write gap without modifying the old Campaign action.

No new financial or hierarchy records are created by manual editing. The existing unique AdSet/date identity remains unchanged. completed defaults false for existing and newly inserted rows, just like CampaignDailyMetric; no explicit UPDATE/backfill/delete statements. Both actual Sync and import upserts must remain byte-identical to base.

## Verification record

- Initial action/schema tests failed because the action and fields were absent; UI control tests failed because the new component did not exist; query DTO test failed on missing persisted Note. All passed after implementation.
- Focused authentication/manual action/UI/query/Barra parity/normalization suite: 33/33 passed.
- Related suite across 50 files (including import, Meta Sync batching/state/work, UI and financial regressions): 227 tests, 224 passed, 3 pre-existing failures. Fresh archived base 92690fd reproduced identical test names, error codes, operators and full assertion messages:
  - shopee-click-import/importer.test.mjs: final click import reparses, locks, rematches, then persists; changed file and stale match never persist.
  - shopee-import/route-contract.test.mjs: Import Shopee is the first account workflow without changing existing routes.
- Prisma validate and client generation passed offline using installed engines, a temporary schema and dummy URL. No database contacted; migration not applied.
- TypeScript tsc --noEmit --incremental false, scoped ESLint and git diff --check passed.
- Independent read-only review found no Critical or Important issues in authentication, atomic ownership scope, UI state, sorting or migration shape.
- Remote production verified unchanged at the approved base; review/catalog-novia-stage5 did not yet exist remotely before the authorized push.

## Files and limits

Schema/migration add only AdSetDailyMetric.note (nullable TEXT) and completed (Boolean NOT NULL DEFAULT false). The ALTER TABLE has no data statements, deletes or relation changes. The database default initializes completion for old/new rows; no Campaign notes/completion are copied or moved.

The Ad Set action uses one authenticated, fully scoped updateMany and the existing 2000-character note normalizer. Query DTO/sort add the two fields without touching totals/formulas. Modal/detail/table pass scope to the new compact editor; only the two new columns/empty footer cells and focusable inputs are added. All existing CSS classes and the first eleven column data paths remain unchanged. Tests prove field-only Sync/import writes preserve saved manual values and protected production sources remain byte-identical.

Verification used mocks and server-rendered components, not a production database or interactive browser. No live Meta calls, migrations, production pushes or deployment. A deployment review must account for applying the additive migration before the new action/query is used.
