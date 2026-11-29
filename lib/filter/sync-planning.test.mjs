import assert from "node:assert/strict";
import test from "node:test";
import { checkpointUpdatesForSuccessfulChunk, planCampaignCoverage } from "./sync-planning.ts";

test("campaigns sharing a range use one account-level chunk", () => {
  const result = planCampaignCoverage([
    { id: 1, startDate: "2026-08-01", historySyncedThrough: null },
    { id: 2, startDate: "2026-08-01", historySyncedThrough: null },
  ], "2026-08-31");
  assert.deepEqual(result.chunks, [{ since: "2026-08-01", until: "2026-08-31", campaignIds: [1, 2] }]);
});

test("different campaign starts in one month still use one account-level request", () => {
  const result = planCampaignCoverage([
    { id: 1, startDate: "2026-08-01", historySyncedThrough: null },
    { id: 2, startDate: "2026-08-15", historySyncedThrough: null },
  ], "2026-08-31");
  assert.deepEqual(result.chunks, [{ since: "2026-08-01", until: "2026-08-31", campaignIds: [1, 2] }]);
});

test("successful empty insight chunk still advances persistent coverage", () => {
  const chunk = { since: "2026-08-01", until: "2026-08-31", campaignIds: [1, 2] };
  assert.deepEqual(checkpointUpdatesForSuccessfulChunk(chunk, []), [
    { campaignId: 1, historySyncedThrough: "2026-08-31" },
    { campaignId: 2, historySyncedThrough: "2026-08-31" },
  ]);
});

test("checkpoint advancement does not depend on which campaigns returned rows", () => {
  const chunk = { since: "2026-08-01", until: "2026-08-31", campaignIds: [1, 2] };
  assert.deepEqual(checkpointUpdatesForSuccessfulChunk(chunk, [{ campaign_id: "meta-1" }]).map((item) => item.campaignId), [1, 2]);
});

test("campaign without start and checkpoint is reported instead of requested", () => {
  const result = planCampaignCoverage([{ id: 7, startDate: null, historySyncedThrough: null }], "2026-09-01");
  assert.deepEqual(result.chunks, []);
  assert.deepEqual(result.missingStartCampaignIds, [7]);
});

test("planner retains initial history and refreshes routine D-3 through D0", () => {
  const initial = planCampaignCoverage([{ id: 9, startDate: "2026-09-01", historySyncedThrough: null }], "2026-09-09");
  assert.equal(initial.chunks[0].since, "2026-09-01");
  const routine = planCampaignCoverage([{ id: 9, startDate: "2026-09-01", historySyncedThrough: "2026-09-09" }], "2026-09-10");
  assert.deepEqual(routine.chunks, [{ since: "2026-09-07", until: "2026-09-10", campaignIds: [9] }]);
});

test("routine D-3 overlap remains valid across month and year boundaries", () => {
  const month = planCampaignCoverage([{ id: 1, startDate: "2026-01-01", historySyncedThrough: "2026-03-01" }], "2026-03-01");
  assert.deepEqual(month.chunks, [
    { since: "2026-02-26", until: "2026-02-28", campaignIds: [1] },
    { since: "2026-03-01", until: "2026-03-01", campaignIds: [1] },
  ]);
  const year = planCampaignCoverage([{ id: 2, startDate: "2025-01-01", historySyncedThrough: "2026-01-01" }], "2026-01-01");
  assert.deepEqual(year.chunks, [
    { since: "2025-12-29", until: "2025-12-31", campaignIds: [2] },
    { since: "2026-01-01", until: "2026-01-01", campaignIds: [2] },
  ]);
});
