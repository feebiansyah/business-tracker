import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "../../../../lib/filter/sync-baseline.test.mjs";

test("Ad Set history action authenticates before reading and only returns read DTOs", async () => {
  const events = [];
  const api = loadTs("app/shopee/[id]/filter/adset-actions.ts", {
    "@/lib/auth/session": { requireUser: async () => { events.push("auth"); } },
    "@/lib/filter/adset-queries": { getAdSetHistory: async (...args) => { events.push(args); return { dailyMetrics: [] }; } },
  });
  const result = await api.getAdSetHistoryAction(7, "filter", 41, 11, { pageSize: 500, page: -1, sort: "profit" });
  assert.equal(result.success, true);
  assert.equal(events[0], "auth");
  assert.deepEqual(events[1], [7, "filter", 41, 11, { sort: "date", dir: "asc", page: 1, pageSize: 25 }]);
  assert.equal(result.review, undefined, "opening Ad Set history does not change Campaign review marks");
});

test("authentication failure prevents database access; unavailable scope returns a safe error", async () => {
  let reads = 0;
  const api = loadTs("app/shopee/[id]/filter/adset-actions.ts", {
    "@/lib/auth/session": { requireUser: async () => { throw new Error("unauthenticated"); } },
    "@/lib/filter/adset-queries": { getAdSetHistory: async () => { reads++; } },
  });
  await assert.rejects(() => api.getAdSetHistoryAction(7, "filter", 41, 11, {}), /unauthenticated/);
  assert.equal(reads, 0);
  const missing = loadTs("app/shopee/[id]/filter/adset-actions.ts", {
    "@/lib/auth/session": { requireUser: async () => ({}) },
    "@/lib/filter/adset-queries": { getAdSetHistory: async () => null },
  });
  assert.equal((await missing.getAdSetHistoryAction(8, "filter", 41, 11, {})).success, false);
});
