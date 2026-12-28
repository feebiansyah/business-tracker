# Catalog Novia Stage 4 Implementation Plan

**Base:** production-catalog-novia, 390844cc6d93d5d26a4abed393233d0870e5fbe0.
**Branch:** review/catalog-novia-stage4. No production push or deployment.
**Authorization:** Stage 4 request plus explicit approval of transactional Ad Set-to-Campaign roll-up and exactly two nullable source fields on CampaignDailyMetric.

## Design

Reuse existing CSV parsing, TagLink selection, normalization, validation, decimal precision, account lock, preview confirmation, retry and traffic import routines. Production import actions use an Ad Set adapter; legacy helper functions and traffic-specific persistence stay unchanged. Match all Ad Sets in the same Shopee account, including inactive ones; multiple Ads do not participate in matching.

Add nullable commissionSource and shopeeClicksSource (VARCHAR(32)), without defaults, data statements, backfill or deletion. A non-null metric with no ADSET_ROLLUP marker is legacy; the two metrics are independent. On import, preserve all legacy records. Reject the entire final import before any writes/history/coverage when legacy overlap or ambiguous Ad Set names are found; use existing preview unmatched reports and error banner. This avoids claiming completeness or activating Overview's zero fallback for a failed conflict. Unmatched-not-found rows retain the existing unmatched workflow and reason codes/UI labels.

Revalidate names/parents and the account-wide date/type legacy check inside the import transaction. Lock the account and its WL ownership rows. Upsert only the imported Ad Set metric. Recompute each affected Campaign/date from every stored child metric, replacing that same Campaign metric and marking ADSET_ROLLUP in the same transaction. No addition to old totals; no edits to spend, other Shopee metric, notes, completion, review or Sync. Preserve existing Overview queries, which continue reading CampaignDailyMetric only.

Ad Set history reads stored commission/clicks and uses the existing financial helper. Missing spend/commission/clicks remain null; no fabricated zeros. Global footer aggregates include imported metrics without changing CSS/layout. Match digests include Ad Set ID, Meta identity, parent Campaign and target kind to reject old/stale/cross-account confirmations.

## Tasks

- [x] Schema: add the two fields and additive SQL; test the migration shape and preservation of old model fields. Never apply SQL to Railway or a local database; generate client/validate offline only.
- [x] Import: write failing mock tests for matching, scope, conflicts, zero/null, repeat/replacement, precision, field isolation, rollback, preview staleness and parent roll-up. Implement the production adapter and wire existing actions without UI changes.
- [x] History: write failing tests for actual commission/clicks, global totals and existing formulas; implement nullable financial rendering/data plumbing only.
- [x] Verify related regressions, schema validation, TypeScript, scoped lint, no protected-source changes; independent read-only review; commit/push only the review branch.

## Review focus

- Legacy zero is a conflict too; another Campaign in the same account/date/type must also block, while another account/type must not.
- Conflict imports create no history or coverage, including when failure is discovered during final revalidation.
- Re-import replaces the individual Ad Set value, then recomputes the whole parent; omitted siblings remain stored and are included once.
- Source fields never imply that missing Ad Set dates or metrics are zero or covered.
- Existing Clickadu/Adsterra parsers and persistence are called as before only on a successful atomic import; no provider-specific code/UI changes.

## Execution record

- Base and clean worktree verified; existing isolated worktree reused.
- Account/date/type legacy conflicts are fatal for the whole file, so no partial transaction or false import coverage is published. UI and CSV contracts remain unchanged.

- Offline Prisma validation and client generation passed using the installed Windows engines and a dummy isolated URL; no database was contacted and no migration was applied.
- TypeScript (`tsc --noEmit --incremental false`), scoped ESLint and `git diff --check` passed.
- Related mock/unit suite: 165 tests across 43 files, 162 passed, 3 failed. All three failures were reproduced from an archived clean base 390844cc6d93d5d26a4abed393233d0870e5fbe0; names, error codes, operators and full assertion messages compared equal.
  - `lib/shopee-click-import/importer.test.mjs`: `final click import reparses, locks, rematches, then persists` and `changed file and stale match never persist`.
  - `lib/shopee-import/route-contract.test.mjs`: `Import Shopee is the first account workflow without changing existing routes`.
- Focused new attribution/action/schema suite: 18/18 passed. Import upload limits: 3/3 passed. Ad Set query and filter component suite: 45/45 passed.
- Independent read-only source review found no Critical or Important issue.
- Remote production verified unchanged at the approved base before the review push; only the Stage 4 review branch will be pushed.

## Deployment and limitations

The additive migration contains only two nullable VARCHAR(32) columns on CampaignDailyMetric. It has no defaults, DML, backfill, deletions or changes to existing relations. It must be applied through the approved deployment workflow before using the new importer; it has not been applied during development.

Conflicts abort the whole CSV transaction, including its import receipt and coverage. Successful unmatched-not-found processing retains the pre-existing unmatched behavior. Existing preview reason codes and Campaign wording remain to honor the UI freeze; final ambiguity errors identify Ad Sets. Re-import can create another audit receipt as before, while financial rows are replaced idempotently.

No production database or live Meta API tests were run. Transaction/SQL behavior is exercised with mocks; a deployment environment should verify MySQL execution after review. Overview source and financial formulas, traffic-specific import modules, Meta Sync, Campaign review controls, and all CSS/layout remain unchanged.
