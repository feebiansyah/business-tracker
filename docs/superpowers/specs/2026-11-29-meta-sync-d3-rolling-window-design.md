# Meta Sync D-3 Rolling Window Design

## Intent

Keep recent Meta spend and insight history relevant when Meta revises yesterday's data after the next business day has begun.

## Scope

- Change routine Meta sync overlap from `D-1` to `D-3`.
- Active accounts request `D-3` through `D0`.
- Inactive accounts retain their existing `D-1` end cap, but their correction start may reach `D-3`.
- Reuse the existing upsert, checkpoint, progress, error, scheduler, and manual-sync paths.
- Apply the same focused change to `main`, `production-barra`, and `production-dedetstudio`.

## Non-goals

- No scheduler or Railway configuration changes.
- No UI, API route, Prisma schema, migration, or database structure changes.
- No new retries, jobs, tables, snapshots, or stored fields.
- No changes to initial full-history synchronization.

## Safety Rules

- A failed Meta read must retain the existing failure behavior and must not replace stored rows with zero.
- Existing daily rows must be updated through the current upsert behavior, not duplicated.
- Dates older than `D-3` must remain untouched during routine sync.
- Jakarta business dates remain the source of `D0`.

## Approach

Change the shared routine-history lower-bound calculation in `lib/filter/date-ranges.ts` from yesterday to three days before today. Both manual and scheduled Meta sync already enter the same batch/planning path, so changing the shared calculation avoids scheduler-specific code and keeps behavior consistent. Add focused planner/domain tests that pin the exact active and inactive ranges and retain regression coverage for initial history and failure semantics.

