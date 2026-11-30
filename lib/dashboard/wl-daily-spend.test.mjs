import assert from "node:assert/strict";
import test from "node:test";
import { getWlDailySpend, parseIsoDate } from "./wl-daily-spend.ts";

test("parseIsoDate accepts a real ISO calendar date and rejects malformed or impossible dates", () => {
  assert.equal(parseIsoDate("2026-11-30")?.toISOString(), "2026-11-30T00:00:00.000Z");
  for (const value of ["2026-11-31", "2026-02-29", "30-11-2026", "2026-1-01", "", null]) {
    assert.equal(parseIsoDate(value), null);
  }
});

test("getWlDailySpend scopes the query, preserves missing versus zero, and totals available rows", async () => {
  let query;
  const db = { metaAccount: { findMany: async (input) => {
    query = input;
    return [
      { id: 2, name: "B WL", status: "ACTIVE", dailySpends: [] },
      { id: 1, name: "A WL", status: "ACTIVE", dailySpends: [{ spend: { toString: () => "0" } }] },
      { id: 3, name: "C WL", status: "INACTIVE", dailySpends: [{ spend: { toString: () => "12500.50" } }] },
    ];
  } } };

  const result = await getWlDailySpend(db, 7, "2026-11-30");

  assert.deepEqual(query.where, { shopeeAccountId: 7 });
  assert.equal(query.orderBy.name, "asc");
  assert.equal(query.select.dailySpends.take, 1);
  assert.equal(query.select.dailySpends.where.date.toISOString(), "2026-11-30T00:00:00.000Z");
  assert.deepEqual(result, {
    date: "2026-11-30",
    rows: [
      { metaAccountId: 2, name: "B WL", status: "ACTIVE", spend: null, costWithFee: null },
      { metaAccountId: 1, name: "A WL", status: "ACTIVE", spend: "0", costWithFee: "0" },
      { metaAccountId: 3, name: "C WL", status: "INACTIVE", spend: "12500.50", costWithFee: "13125.525" },
    ],
    totalSpend: "12500.5",
    totalCostWithFee: "13125.525",
    missingCount: 1,
    complete: false,
  });
});

test("getWlDailySpend rejects invalid scope before querying", async () => {
  let called = false;
  const db = { metaAccount: { findMany: async () => { called = true; return []; } } };
  await assert.rejects(() => getWlDailySpend(db, 0, "2026-11-30"), /Target rincian Spend tidak valid/);
  await assert.rejects(() => getWlDailySpend(db, 1, "2026-11-31"), /Target rincian Spend tidak valid/);
  assert.equal(called, false);
});
