# Meta Sync D-3 Rolling Window Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every routine Meta sync refresh Jakarta business dates `D-3` through `D0` without changing scheduling, UI, database structure, or other sync behavior.

**Architecture:** Adjust the shared date-range planner used by both scheduled and manual Meta sync. Preserve the existing monthly chunking, upsert persistence, checkpoints, inactive-account cap, and error handling, then propagate the same verified commit to the three primary branches.

**Tech Stack:** TypeScript, Node.js test runner, Next.js 16, Prisma 6

**Spec:** `docs/superpowers/specs/2026-11-29-meta-sync-d3-rolling-window-design.md`

## Global Constraints

- Routine active sync range is exactly `D-3` through `D0` in Asia/Jakarta.
- Inactive sync still ends at `D-1`; only its correction start extends to `D-3`.
- Initial full-history sync behavior remains unchanged.
- No scheduler, Railway, UI, API route, Prisma schema, migration, or database structure changes.
- Existing failure behavior and upsert semantics remain unchanged.
- The final code must be identical on `main`, `production-barra`, and `production-dedetstudio`.

## Review Focus

- Month boundary: `D-3` crossing into the prior month still produces valid monthly chunks.
- Year boundary: Jakarta `D0` near 1 January produces the correct prior-year start.
- Fresh campaign without a checkpoint still begins at its actual start date, not forced `D-3`.
- Inactive account never requests `D0`, but still corrects as far back as `D-3`.
- Failed or partial Meta reads do not introduce zero rows or false success.

---

### Task 1: Extend the shared routine overlap to D-3

**Files:**
- Modify: `lib/filter/date-ranges.ts`
- Modify: `lib/filter/sync-planning.test.mjs`
- Modify: `lib/filter/meta-sync-work.test.mjs`
- Modify: `lib/filter/sync-baseline.test.mjs`

**Interfaces:**
- Consumes: `getRequiredHistoryStart(...)`, `getAccountSpendHistoryStart(...)`, `buildMetaSyncCoverage(...)`
- Produces: unchanged function signatures with routine lower bound `today - 3 days`

- [ ] **Step 1: Update focused planner tests to expect active `D-3..D0` and inactive `D-3..D-1` ranges.**
- [ ] **Step 2: Add boundary tests for month/year rollover and verify initial history still starts at the campaign/account start date.**
- [ ] **Step 3: Run the focused tests and verify they fail only because the current lower bound is `D-1`.**
- [ ] **Step 4: Change only the shared routine lower-bound offset in `lib/filter/date-ranges.ts` from `-1` to `-3` for campaign insights and account spend.**
- [ ] **Step 5: Run the focused tests and verify all pass.**
- [ ] **Step 6: Run `npm test && npm run lint && npm run build`.**
- [ ] **Step 7: Commit only the planner, tests, spec, and plan as `fix(meta): refresh rolling three-day history`.**

### Task 2: Propagate the verified commit to primary branches

**Files:**
- No additional source files; cherry-pick the exact verified commit.

**Interfaces:**
- Consumes: the verified commit from Task 1
- Produces: identical date-range logic on `main`, `production-barra`, and `production-dedetstudio`

- [ ] **Step 1: Confirm target files have no branch-specific conflicts.**
- [ ] **Step 2: Cherry-pick the verified commit onto each branch.**
- [ ] **Step 3: Run focused tests on all three branches.**
- [ ] **Step 4: Compare target blob hashes across all three branches.**
- [ ] **Step 5: Push only after verification.**

