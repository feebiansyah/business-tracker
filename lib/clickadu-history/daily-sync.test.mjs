import assert from "node:assert/strict";
import test from "node:test";
import { dailyBudgetSnapshot, getClickaduSyncStart, clickaduToday, listDatesInclusive, sumZoneSpend, syncClickaduDailyMetrics } from "./daily-sync.ts";

const statistic = (zone, spent) => ({ zone, spent });

test("Clickadu EST date only rolls over at 12:00 WIB", () => {
  assert.equal(clickaduToday(new Date("2027-01-01T04:59:59.000Z")), "2026-12-31");
  assert.equal(clickaduToday(new Date("2027-01-01T05:00:00.000Z")), "2027-01-01");
});

test("sync start overlaps checkpoint and recent D-1 while first sync is bounded", () => {
  assert.equal(getClickaduSyncStart({ checkpoint: "2026-09-18", latestMetricDate: null, today: "2026-09-21" }), "2026-09-18");
  assert.equal(getClickaduSyncStart({ checkpoint: "2026-09-20", latestMetricDate: null, today: "2026-09-21" }), "2026-09-20");
  assert.equal(getClickaduSyncStart({ checkpoint: "2026-09-21", latestMetricDate: null, today: "2026-09-21" }), "2026-09-20");
  assert.equal(getClickaduSyncStart({ checkpoint: null, latestMetricDate: "2026-09-18", today: "2026-09-21" }), "2026-09-18");
  assert.equal(getClickaduSyncStart({ checkpoint: null, latestMetricDate: null, today: "2026-09-21" }), "2026-09-21");
  assert.deepEqual(listDatesInclusive("2026-09-18", "2026-09-21"), ["2026-09-18", "2026-09-19", "2026-09-20", "2026-09-21"]);
});

test("daily spend aggregates every zone with decimal precision and leaves empty data unknown", () => {
  assert.equal(sumZoneSpend([statistic("1", "0.1"), statistic("2", "0.2")]), "0.3");
  assert.equal(sumZoneSpend([]), null);
});

test("daily budget snapshots current dailyAmount only", () => {
  assert.equal(dailyBudgetSnapshot({ dailyAmount: "12.345678" }, "2026-09-21", "2026-09-21"), "12.345678");
  assert.equal(dailyBudgetSnapshot({ dailyAmount: "12.345678" }, "2026-09-20", "2026-09-21"), null);
});

test("automatic catch-up processes each date, advances coverage after persistence, and gets current budget once", async () => {
  const calls = [];
  const result = await syncClickaduDailyMetrics({ shopeeAccountId: 7, today: "2026-09-21" }, {
    loadConfigs: async (accountId) => {
      assert.equal(accountId, 7);
      return [{ id: 11, campaignId: "campaign-a", historySyncedThrough: "2026-09-18", latestMetricDate: "2026-09-18" }];
    },
    getStatistics: async (input) => {
      calls.push(["statistics", input.dateFrom]);
      return input.dateFrom === "2026-09-19" ? [statistic("1", "0")] : [statistic("1", "1.25"), statistic("2", "2.75")];
    },
    getCampaign: async (campaignId) => { calls.push(["campaign", campaignId]); return { dailyAmount: "25.5" }; },
    persistDay: async (input) => calls.push(["persist", input]),
  });
  assert.deepEqual(calls, [
    ["statistics", "2026-09-18"], ["persist", { clickaduCampaignConfigId: 11, date: "2026-09-18", spendUsd: "4", dailyBudget: null }],
    ["statistics", "2026-09-19"], ["persist", { clickaduCampaignConfigId: 11, date: "2026-09-19", spendUsd: "0", dailyBudget: null }],
    ["statistics", "2026-09-20"], ["persist", { clickaduCampaignConfigId: 11, date: "2026-09-20", spendUsd: "4", dailyBudget: null }],
    ["statistics", "2026-09-21"], ["campaign", "campaign-a"], ["persist", { clickaduCampaignConfigId: 11, date: "2026-09-21", spendUsd: "4", dailyBudget: "25.5" }],
  ]);
  assert.deepEqual(result, { configCount: 1, dateCount: 4, from: "2026-09-18", through: "2026-09-21", skippedCampaigns: [] });
});

test("failed API or persistence never advances the failed date", async () => {
  const persisted = [];
  await assert.rejects(() => syncClickaduDailyMetrics({ shopeeAccountId: 1, today: "2026-09-21" }, {
    loadConfigs: async () => [{ id: 1, campaignId: "a", historySyncedThrough: "2026-09-19", latestMetricDate: null }],
    getStatistics: async ({ dateFrom }) => { if (dateFrom === "2026-09-20") throw new Error("API failed"); return [statistic("1", "1")]; },
    getCampaign: async () => assert.fail("today must not be reached"),
    persistDay: async (input) => persisted.push(input.date),
  }), /Pengambilan atau penyimpanan data harian gagal/);
  assert.deepEqual(persisted, ["2026-09-19"]);

  let attempts = 0;
  await assert.rejects(() => syncClickaduDailyMetrics({ shopeeAccountId: 1, today: "2026-09-21" }, {
    loadConfigs: async () => [{ id: 1, campaignId: "a", historySyncedThrough: "2026-09-21", latestMetricDate: null }],
    getStatistics: async () => [statistic("1", "1")],
    getCampaign: async () => ({ dailyAmount: "2" }),
    persistDay: async () => { attempts += 1; throw new Error("DB failed"); },
  }), /Pengambilan atau penyimpanan data harian gagal/);
  assert.equal(attempts, 1);
});

test("an unavailable old campaign does not block a newer campaign", async () => {
  const persisted = [];
  const result = await syncClickaduDailyMetrics({ shopeeAccountId: 3, today: "2026-12-20" }, {
    loadConfigs: async () => [
      { id: 1, campaignId: "4017006", historySyncedThrough: null, latestMetricDate: null },
      { id: 2, campaignId: "4272406", historySyncedThrough: null, latestMetricDate: null },
    ],
    getStatistics: async ({ campaignIds }) => campaignIds[0] === "4017006" ? [] : [statistic("1", "3.5")],
    getCampaign: async (campaignId) => ({ dailyAmount: campaignId === "4272406" ? "10" : "25" }),
    persistDay: async (input) => persisted.push(input),
  });

  assert.deepEqual(persisted, [{
    clickaduCampaignConfigId: 2,
    date: "2026-12-20",
    spendUsd: "3.5",
    dailyBudget: "10",
  }]);
  assert.deepEqual(result, {
    configCount: 2,
    dateCount: 1,
    from: "2026-12-20",
    through: "2026-12-20",
    skippedCampaigns: [{
      campaignId: "4017006",
      date: "2026-12-20",
      reason: "Data spend harian belum tersedia.",
    }],
  });
});

test("paused days do not block later spend, and the historical gap is not checkpointed", async () => {
  const persisted = [];
  const dates = [];
  const result = await syncClickaduDailyMetrics({ shopeeAccountId: 3, today: "2026-12-30" }, {
    loadConfigs: async () => [{ id: 11, campaignId: "123", historySyncedThrough: "2026-12-26", latestMetricDate: "2026-12-26" }],
    getStatistics: async ({ dateFrom }) => {
      dates.push(dateFrom);
      return ["2026-12-27", "2026-12-28"].includes(dateFrom) ? [] : [statistic("1", "4.5")];
    },
    getCampaign: async () => ({ dailyAmount: "20" }),
    persistDay: async (input) => persisted.push(input),
  });
  assert.deepEqual(dates, ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"]);
  assert.deepEqual(persisted.map(x => [x.date, x.spendUsd, x.advanceCheckpoint]), [
    ["2026-12-26", "4.5", undefined],
    ["2026-12-29", "4.5", false],
    ["2026-12-30", "4.5", false],
  ]);
  assert.equal(persisted.at(-1).dailyBudget, "20");
  assert.equal(result.skippedCampaigns.length, 1);
  assert.equal(result.dateCount, 3);
});

test("daily API empty first-page response permits resumed campaign sync", async () => {
  const { ClickaduDailyHistoryClient } = await import("./client.ts");
  const before = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ result: { items: [] } }));
    const client = new ClickaduDailyHistoryClient("test-token");
    assert.deepEqual(await client.getStatistics({ campaignIds: ["123"], dateFrom: "2026-12-27", dateTill: "2026-12-27" }), []);
    globalThis.fetch = async () => new Response("forbidden", { status: 403 });
    await assert.rejects(() => client.getStatistics({ campaignIds: ["123"], dateFrom: "2026-12-27", dateTill: "2026-12-27" }), /HTTP 403/);
  } finally { globalThis.fetch = before; }
});

test("actual Clickadu paused-day zero placeholder without date is unknown, not an invalid report", async () => {
  const { ClickaduDailyHistoryClient } = await import("./client.ts");
  const oldFetch = globalThis.fetch;
  const client = new ClickaduDailyHistoryClient("test-token");
  const date = "2026-12-30";
  const input = { campaignIds: ["4272406"], dateFrom: date, dateTill: date };
  const response = (items, spent) => new Response(JSON.stringify({ result: { page: 1, perPage: 100, totalPages: 1, items, totals: { spent } } }));
  try {
    globalThis.fetch = async () => response([{ spent: 0 }], 0);
    assert.deepEqual(await client.getStatistics(input), []);
    globalThis.fetch = async () => response([{ spent: 5 }], 5);
    await assert.rejects(() => client.getStatistics(input), /tidak valid/);
    globalThis.fetch = async () => response([{ date: "2026-12-29", spent: 0 }], 0);
    await assert.rejects(() => client.getStatistics(input), /tidak valid/);
    globalThis.fetch = async () => response([{ spent: 0 }], 5);
    await assert.rejects(() => client.getStatistics(input), /tidak valid/);
    globalThis.fetch = async () => response([{ date, spent: 5.0118 }], 5.0118);
    assert.deepEqual(await client.getStatistics(input), [{ spent: "5.0118" }]);
  } finally { globalThis.fetch = oldFetch; }
});


test("daily history requests Clickadu EST, not WIB", async () => {
  const { ClickaduDailyHistoryClient } = await import("./client.ts");
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      assert.equal(new URL(url).searchParams.get("timezone"), "EST");
      return new Response(JSON.stringify({ result: { page: 1, perPage: 100, totalPages: 1, items: [{ date: "2026-12-31", spent: 9.0637 }], totals: { spent: 9.0637 } } }));
    };
    assert.deepEqual(await new ClickaduDailyHistoryClient("test-token").getStatistics({ campaignIds: ["4272406"], dateFrom: "2026-12-31", dateTill: "2026-12-31" }), [{ spent: "9.0637" }]);
  } finally { globalThis.fetch = originalFetch; }
});
