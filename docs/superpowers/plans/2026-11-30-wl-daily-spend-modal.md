# WL Daily Spend Modal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a read-only modal on Shopee Meta Overview that shows stored daily Spend for every connected WL on the selected date.

**Architecture:** A focused dashboard repository function reads `MetaAccount` with its optional `MetaAccountDailySpend` row for one validated date. A read-only authenticated server action exposes the result to a client modal opened from the existing date cell; no Meta API, sync, or database writes are involved.

**Tech Stack:** Next.js 16 Server Actions, React 19, TypeScript, Prisma 6/MySQL, Tailwind CSS, Node test runner.

**Spec:** `docs/superpowers/specs/2026-11-30-wl-daily-spend-modal-design.md`

## Global Constraints

- Read only from existing `MetaAccountDailySpend`; never call Meta Graph API.
- Never create or update database records and never trigger Sync Meta.
- Preserve Overview totals, sorting, pagination, table width, scheduler, Prisma schema, and non-Meta providers.
- A missing daily-spend row is `null`/“Tidak ada data”, never Rp0.

## Review Focus

- Reject malformed account IDs and non-ISO/impossible dates before querying.
- Scope every WL and spend row to the selected Shopee account.
- Keep connected WLs with no daily row visible and distinguish them from a stored zero.
- Ignore stale async results after modal close or a different date selection.
- Preserve keyboard/overlay close behavior and page scroll on desktop and mobile.

---

### Task 1: Read-only WL spend query and action

**Files:**
- Create: `lib/dashboard/wl-daily-spend.ts`
- Create: `lib/dashboard/wl-daily-spend.test.mjs`
- Create: `app/shopee/[id]/overview-actions.ts`
- Test: `lib/dashboard/wl-daily-spend-action.test.mjs`

**Interfaces:**
- Produces: `getWlDailySpend(db, shopeeAccountId: number, date: string): Promise<WlDailySpendDetail>`.
- Produces: `getWlDailySpendAction(input: unknown): Promise<{ success: true; data: WlDailySpendDetail } | { success: false; message: string }>`.
- `WlDailySpendDetail` contains `date`, ordered `rows: { metaAccountId, name, status, spend: string | null }[]`, `totalSpend: string`, `missingCount`, and `complete`.

- [ ] **Step 1: Write failing query tests**

Assert account scoping, alphabetical WL order, stored zero versus missing `null`, Decimal-to-string conversion, total of available rows, and partial-state calculation.

- [ ] **Step 2: Run query tests and verify failure**

Run: `node --test lib/dashboard/wl-daily-spend.test.mjs`
Expected: FAIL because the module/function does not exist.

- [ ] **Step 3: Implement the minimal repository query**

Use one Prisma `metaAccount.findMany` query scoped by `shopeeAccountId`, selecting one `dailySpends` row for the parsed UTC date; do not import Meta clients or invoke a Prisma write method.

- [ ] **Step 4: Write and run failing action contract tests**

Assert `requireUser({ readOnly: true })`, strict positive safe-integer account validation, strict real `YYYY-MM-DD` validation, repository delegation, generic failure copy, and absence of Meta client/write/sync imports.

- [ ] **Step 5: Implement the authenticated read-only server action**

Create `getWlDailySpendAction(input: unknown)` with exact-key input parsing for `{ shopeeAccountId, date }` and return user-safe errors.

- [ ] **Step 6: Run focused tests**

Run: `node --test lib/dashboard/wl-daily-spend.test.mjs lib/dashboard/wl-daily-spend-action.test.mjs`
Expected: PASS.

- [ ] **Step 7: Commit**

Commit message: `feat(overview): add read-only WL daily spend query`

### Task 2: Date trigger and modal UI

**Files:**
- Create: `components/dashboard/wl-daily-spend-modal.tsx`
- Create: `components/dashboard/wl-daily-spend-modal-state.ts`
- Create: `components/dashboard/wl-daily-spend-modal.test.mjs`
- Modify: `components/dashboard/shopee-performance-card.tsx`

**Interfaces:**
- Consumes: `getWlDailySpendAction({ shopeeAccountId, date })` and `WlDailySpendDetail` from Task 1.
- Produces: `WlDailySpendModal({ shopeeAccountId, date, onClose })` and a date button in each Meta Overview row.

- [ ] **Step 1: Write failing UI/state tests**

Assert date cells are buttons, modal loads only after selection, rows show name/status/spend, missing spend shows “Tidak ada data”, partial warning and total are present, errors are visible, Escape/overlay/close button work, and stale responses are ignored.

- [ ] **Step 2: Run UI tests and verify failure**

Run: `node --test components/dashboard/wl-daily-spend-modal.test.mjs`
Expected: FAIL because the modal and trigger do not exist.

- [ ] **Step 3: Implement modal state helpers and client modal**

Use the existing full-screen responsive modal conventions, scroll locking, loading/error states, and active-request cleanup; keep the content compact with columns `WL`, `Status`, and `Spend` plus a total footer.

- [ ] **Step 4: Add the date trigger without changing table geometry**

Make `ShopeePerformanceCard` a client component, store the selected date, render the modal conditionally, and style the date as an underlined/focusable button inside the current cell.

- [ ] **Step 5: Run focused tests**

Run: `node --test components/dashboard/wl-daily-spend-modal.test.mjs lib/dashboard/wl-daily-spend.test.mjs lib/dashboard/wl-daily-spend-action.test.mjs`
Expected: PASS.

- [ ] **Step 6: Commit**

Commit message: `feat(overview): show daily Spend per WL modal`

### Task 3: Regression verification

**Files:**
- Modify only if a regression test exposes a defect in Task 1 or Task 2.

**Interfaces:**
- Consumes: completed query, action, trigger, and modal.
- Produces: a verified feature branch ready to apply to all primary production branches.

- [ ] **Step 1: Run dashboard and modal regression tests**

Run: `node --test lib/dashboard/*.test.mjs components/dashboard/*.test.mjs`
Expected: PASS.

- [ ] **Step 2: Run lint**

Run: `npm run lint`
Expected: exit 0.

- [ ] **Step 3: Run production build**

Run: `DATABASE_URL='mysql://user:pass@127.0.0.1:3306/test' npm run build`
Expected: successful Next.js production build.

- [ ] **Step 4: Inspect final diff**

Confirm no Prisma schema/migration, scheduler, Meta client, sync, Overview formula, Clickadu, or Adsterra files changed.

- [ ] **Step 5: Commit any verification-only correction**

Use a narrow message naming only the corrected regression; skip this step if the worktree is clean.
