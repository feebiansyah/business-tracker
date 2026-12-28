import assert from "node:assert/strict";
import test from "node:test";
import { Decimal, day, loadTs } from "./sync-baseline.test.mjs";

const missingShopee = { commission: null, shopeeClicks: null, profit: null, profitPercent: null, clickPercent: null, cpcShopee: null };
const params = { sort: "date", dir: "asc", page: 1, pageSize: 25 };
function fixture() {
  const calls = [];
  const parent = { id: 41, name: "Campaign", metaStatus: "ACTIVE", effectiveDailyBudget: 100000, metaAccount: { shopeeAccountId: 7, status: "ACTIVE", name: "WL" } };
  const sets = [
    { id: 11, metaAdSetId: "meta-set-11", name: "Same name", campaignId: 41, campaign: parent, dailyBudget: new Decimal(123456), startTime: day("2026-09-01"), metaStatus: "ACTIVE", effectiveStatus: "ACTIVE", ads: [{ id: 21, name: "Ad A" }, { id: 22, name: "Ad B" }] },
    { id: 12, metaAdSetId: "meta-set-12", name: "Same name", campaignId: 41, campaign: parent, dailyBudget: null, startTime: null, metaStatus: null, effectiveStatus: null, ads: [] },
    { id: 13, metaAdSetId: "other", name: "Same name", campaignId: 42, campaign: { ...parent, id: 42, metaAccount: { ...parent.metaAccount, shopeeAccountId: 8 } }, ads: [] },
  ];
  const metrics = Array.from({ length: 61 }, (_, i) => ({ id: i + 1, adSetId: 11, date: new Date(Date.UTC(2026, 8, i + 1)), note: null, completed: false, spend: new Decimal(i), clickFp: i, cpcFp: new Decimal("0.123456"), commission: null, shopeeClicks: null }));
  metrics[0] = { ...metrics[0], spend: null, clickFp: null, cpcFp: null };
  metrics[1] = { ...metrics[1], spend: new Decimal(0), clickFp: 0, cpcFp: new Decimal(0) };
  metrics.push({ ...metrics[5], id: 999, adSetId: 13 });
  function matches(row, where) {
    return Object.entries(where ?? {}).every(([key, value]) => {
      if (key === "AND") return value.every(w => matches(row, w));
      if (key === "OR") return value.some(w => matches(row, w));
      if (key === "adSet") return matches(sets.find(s => s.id === row.adSetId), value);
      if (value === null || typeof value !== "object") return row[key] === value;
      if (key === "campaign" || key === "metaAccount") return matches(row[key], value);
      return Object.entries(value).every(([op, v]) => op === "in" ? v.includes(row[key]) : op === "not" ? row[key] !== v : op === "lt" ? row[key] !== null && row[key] < v : op === "gte" ? row[key] !== null && row[key] >= v : false);
    });
  }
  const db = {
    adSet: {
      findMany: async args => { calls.push(["sets", args]); return sets.filter(s => matches(s, args.where)); },
      findFirst: async args => { calls.push(["set", args]); return sets.find(s => matches(s, args.where)) ?? null; },
    },
    adSetDailyMetric: {
      count: async args => { calls.push(["count", args]); return metrics.filter(m => matches(m, args.where)).length; },
      aggregate: async args => {
        calls.push(["aggregate", args]);
        const scoped = metrics.filter(m => matches(m, args.where));
        const sum = {}, count = {};
        for (const field of ["spend", "commission", "clickFp", "shopeeClicks"]) {
          const known = scoped.filter(row => row[field] !== null);
          count[field] = known.length;
          sum[field] = known.length ? ["spend", "commission"].includes(field) ? known.reduce((total, row) => total.plus(row[field]), new Decimal(0)) : known.reduce((total, row) => total + row[field], 0) : null;
        }
        return { _sum: sum, _count: count };
      },
      findMany: async args => {
        calls.push(["metrics", args]);
        const [[key, order]] = Object.entries(args.orderBy[0]);
        const dir = typeof order === "string" ? order : order.sort;
        const rows = metrics.filter(m => matches(m, args.where)).sort((a, b) => {
          if (a[key] === null || b[key] === null) return a[key] === b[key] ? a.id - b.id : a[key] === null ? 1 : -1;
          return (Number(a[key]) - Number(b[key])) * (dir === "asc" ? 1 : -1) || a.id - b.id;
        });
        return rows.slice(args.skip, args.skip + args.take);
      },
    },
  };
  return { calls, sets, metrics, api: loadTs("lib/filter/adset-queries.ts", { "@/lib/prisma": { prisma: db } }) };
}

test("batch reads all child sets/Ads for only the current Campaign page and account", async () => {
  const h = fixture();
  const result = await h.api.getCampaignAdSets(7, "filter", [41, 42, 43]);
  assert.deepEqual(result[41].map(s => s.id), [11, 12]);
  assert.deepEqual(result[41][0].ads.map(a => a.name), ["Ad A", "Ad B"]);
  assert.deepEqual(result[43], []);
  assert.deepEqual(result[42], []);
  assert.equal(h.calls.length, 1, "one bulk call, no per-Campaign or per-Ad-Set lookup");
  assert(h.calls[0][1].select.ads.select.name);
  assert.equal(h.calls[0][1].where.campaign.metaAccount.shopeeAccountId, 7);
  assert.deepEqual(await h.api.getCampaignAdSets(7, "filter", []), {});
  assert.equal(h.calls.length, 1);
});

test("history is paginated from AdSetDailyMetric, preserves null/zero and never multiplies by Ads", async () => {
  const h = fixture();
  const first = await h.api.getAdSetHistory(7, "filter", 41, 11, params);
  assert.equal(h.calls.length, 4, "one parent read, scoped count/aggregate and one metric page; no per-Ad or per-day reads");
  assert.equal(first.dailyMetrics.length, 25);
  assert.equal(first.pagination.total, 61);
  assert.equal(first.pagination.pageCount, 3);
  assert.equal(first.dailyMetrics[0].date, "2026-09-01");
  assert.equal(first.dailyMetrics[0].spend, null);
  assert.equal(first.dailyMetrics[0].costWithFee, null);
  assert.equal(first.dailyMetrics[0].clickFp, null);
  assert.equal(first.dailyMetrics[1].spend, 0);
  assert.equal(first.dailyMetrics[1].clickFp, 0);
  assert.equal(first.dailyMetrics[2].cpcFp, 0.123456);
  assert.equal(first.dailyMetrics[2].costWithFee, 2.1);
  assert.equal(first.dailyMetrics[2].commission, null);
  assert.equal(first.dailyMetrics[2].shopeeClicks, null);
  assert.equal(first.dailyMetrics[2].profit, null);
  assert(!first.dailyMetrics.some(r => r.id === 999));
  const last = await h.api.getAdSetHistory(7, "filter", 41, 11, { ...params, page: 100 });
  assert.equal(last.pagination.page, 3);
  assert.equal(last.dailyMetrics.length, 11);
  assert.equal(last.dailyMetrics.at(-1).date, "2026-10-31");
  const desc = await h.api.getAdSetHistory(7, "filter", 41, 11, { ...params, dir: "desc" });
  assert.equal(desc.dailyMetrics[0].date, "2026-10-31");
  for (const [, args] of h.calls.filter(([name]) => name === "metrics" || name === "count")) {
    assert.equal(args.where.adSet.campaign.metaAccount.shopeeAccountId, 7);
    assert.equal(args.where.adSet.campaignId, 41);
  }
  assert(h.calls.filter(([name]) => name === "metrics").every(([, args]) => !args.include?.ads));
});

test("account, parent and mode are enforced before reading metrics; empty history stays empty", async () => {
  const h = fixture();
  for (const args of [[8, "filter", 41, 11], [7, "filter", 42, 11], [7, "filter", 41, 13], [7, "fix", 41, 11], [7, "off-filter", 41, 11], [7, "off-fix", 41, 11]]) {
    assert.equal(await h.api.getAdSetHistory(...args, params), null);
  }
  assert(!h.calls.some(([name]) => name === "metrics" || name === "count" || name === "aggregate"));
  const empty = await h.api.getAdSetHistory(7, "filter", 41, 12, params);
  assert.deepEqual(empty.dailyMetrics, []);
  assert.equal(empty.pagination.total, 0);
  assert.equal(empty.pagination.page, 1);
  assert.equal(empty.adSet.name, "Same name");
});

test("each mode reads matching Campaign hierarchy without reclassifying Ad Sets", async () => {
  for (const mode of ["filter", "fix", "off-filter", "off-fix"]) {
    const h = fixture();
    h.sets[0].campaign.effectiveDailyBudget = mode.endsWith("fix") ? 500000 : 100000;
    h.sets[0].campaign.metaStatus = mode.startsWith("off") ? "PAUSED" : "ACTIVE";
    const detail = await h.api.getAdSetHistory(7, mode, 41, 11, params);
    assert.equal(detail.adSet.id, 11);
    assert.equal((await h.api.getCampaignAdSets(7, mode, [41]))[41].length, 2);
  }
});

test("invalid IDs/mode never reach Prisma; history params reject unsupported sorting and unbounded sizes", async () => {
  const h = fixture();
  assert.equal(await h.api.getAdSetHistory(-1, "filter", 41, 11, params), null);
  assert.equal(await h.api.getAdSetHistory(7, "bad", 41, 11, params), null);
  assert.equal(await h.api.getAdSetHistory(7, "filter", NaN, 11, params), null);
  assert.deepEqual(await h.api.getCampaignAdSets(7, "bad", [41]), {});
  assert.equal(h.calls.length, 0);
  const { parseAdSetHistoryParams } = loadTs("lib/filter/adset-history.ts");
  assert.deepEqual(parseAdSetHistoryParams({ sort: "commission", dir: "DROP", page: -1, pageSize: 100000 }), params);
  assert.deepEqual(parseAdSetHistoryParams(null), params);
  assert.deepEqual(parseAdSetHistoryParams({ sort: "cpcFp", dir: "desc", page: 2, pageSize: 50 }), { sort: "cpcFp", dir: "desc", page: 2, pageSize: 50 });
});

test("Ad Set summary uses its own budget/start and all-history spend; missing data never borrows Campaign values", async () => {
  const h = fixture();
  let detail = await h.api.getAdSetHistory(7, "filter", 41, 11, params);
  assert.equal(detail.adSet.budget, 123456);
  assert.equal(detail.adSet.startDate, "2026-09-01");
  assert.equal(detail.adSet.totalSpend, null, "a missing spend in history is not converted into zero");
  h.metrics[0].spend = new Decimal(0);
  detail = await h.api.getAdSetHistory(7, "filter", 41, 11, { ...params, page: 3 });
  const total = h.metrics.filter(row => row.adSetId === 11).reduce((sum, row) => sum + Number(row.spend), 0);
  assert.equal(detail.adSet.totalSpend, total, "summary covers every stored day rather than the visible page");
  assert.notEqual(detail.adSet.totalSpend, detail.dailyMetrics.reduce((sum, row) => sum + row.spend, 0));
  const empty = await h.api.getAdSetHistory(7, "filter", 41, 12, params);
  assert.equal(empty.adSet.budget, null);
  assert.equal(empty.adSet.startDate, null);
  assert.equal(empty.adSet.totalSpend, null);
  h.metrics.splice(0, h.metrics.length, { ...h.metrics[0], spend: new Decimal(0) });
  assert.equal((await h.api.getAdSetHistory(7, "filter", 41, 11, params)).adSet.totalSpend, 0);
  for (const [, args] of h.calls.filter(([name]) => name === "aggregate")) {
    assert.equal(args.where.adSet.campaignId, 41);
    assert.equal(args.where.adSet.campaign.metaAccount.shopeeAccountId, 7);
  }
});

test("footer totals cover all stored dates independently of pagination and sorting, without more reads", async () => {
  const h = fixture();
  h.metrics[0].spend = new Decimal(100); h.metrics[0].clickFp = 5;
  const own = h.metrics.filter(row => row.adSetId === 11);
  const spend = own.reduce((sum, row) => sum + Number(row.spend), 0), clicks = own.reduce((sum, row) => sum + row.clickFp, 0);
  const first = await h.api.getAdSetHistory(7, "filter", 41, 11, params);
  const last = await h.api.getAdSetHistory(7, "filter", 41, 11, { ...params, page: 3 });
  const sorted = await h.api.getAdSetHistory(7, "filter", 41, 11, { ...params, sort: "spend", dir: "desc", pageSize: 50 });
  assert.deepEqual(first.totals, { ...missingShopee, spend, costWithFee: spend * 1.05, clickFp: clicks, cpcFp: spend / clicks });
  assert.deepEqual(last.totals, first.totals);
  assert.deepEqual(sorted.totals, first.totals);
  assert.notEqual(spend, first.dailyMetrics.reduce((sum, row) => sum + row.spend, 0));
  assert.equal(h.calls.length, 12, "still four bounded calls per history request");
  assert(h.calls.filter(([name]) => name === "metrics").every(([, args]) => args.take <= 50));
  assert(h.calls.filter(([name]) => name === "aggregate").every(([, args]) => args._sum.clickFp && args._count.clickFp));
});

test("global footer preserves empty/partial/zero values and guards zero clicks in CPC", async () => {
  const h = fixture();
  assert.deepEqual((await h.api.getAdSetHistory(7, "filter", 41, 12, params)).totals, { ...missingShopee, spend: null, costWithFee: null, clickFp: null, cpcFp: null });
  assert.deepEqual((await h.api.getAdSetHistory(7, "filter", 41, 11, params)).totals, { ...missingShopee, spend: null, costWithFee: null, clickFp: null, cpcFp: null });
  h.metrics.splice(0, h.metrics.length, { ...h.metrics[0], spend: new Decimal(0), clickFp: 0 });
  assert.deepEqual((await h.api.getAdSetHistory(7, "filter", 41, 11, params)).totals, { ...missingShopee, spend: 0, costWithFee: 0, clickFp: 0, cpcFp: null });
  h.metrics[0].spend = new Decimal(100);
  assert.deepEqual((await h.api.getAdSetHistory(7, "filter", 41, 11, params)).totals, { ...missingShopee, spend: 100, costWithFee: 105, clickFp: 0, cpcFp: null });
  h.metrics[0].clickFp = null;
  assert.deepEqual((await h.api.getAdSetHistory(7, "filter", 41, 11, params)).totals, { ...missingShopee, spend: 100, costWithFee: 105, clickFp: null, cpcFp: null });
});

test("stored Ad Set Shopee values feed existing financial formulas without Campaign fallback or invented spend", async () => {
  const h = fixture();
  h.metrics.splice(0, h.metrics.length, { ...h.metrics[0], spend: new Decimal(100), commission: new Decimal("210.12345"), clickFp: 10, shopeeClicks: 2 });
  let result = await h.api.getAdSetHistory(7, "filter", 41, 11, params);
  const row = result.dailyMetrics[0];
  assert.equal(row.commission, 210.12345); assert.equal(row.shopeeClicks, 2);
  assert.equal(row.profit, 210.12345 - 105); assert.equal(row.profitPercent, (210.12345 - 105) / 105 * 100);
  assert.equal(row.clickPercent, 20); assert.equal(row.cpcShopee, 210.12345 / 2);
  assert.equal(result.totals.commission, row.commission); assert.equal(result.totals.profit, row.profit);
  h.metrics[0].spend = null;
  result = await h.api.getAdSetHistory(7, "filter", 41, 11, params);
  assert.equal(result.dailyMetrics[0].profit, null); assert.equal(result.dailyMetrics[0].costWithFee, null);
  assert.equal(result.dailyMetrics[0].clickPercent, 20); assert.equal(result.dailyMetrics[0].cpcShopee, 210.12345 / 2);
  h.metrics[0].commission = new Decimal(0); h.metrics[0].shopeeClicks = 0; h.metrics[0].spend = new Decimal(0);
  result = await h.api.getAdSetHistory(7, "filter", 41, 11, params);
  assert.equal(result.dailyMetrics[0].profit, 0); assert.equal(result.dailyMetrics[0].profitPercent, null); assert.equal(result.dailyMetrics[0].cpcShopee, null);
});

test("Ad Set history returns its own persisted Note/Selesai for each date", async () => {
  const h = fixture();
  h.metrics[0].note = "own note"; h.metrics[0].completed = true;
  h.metrics[1].note = null; h.metrics[1].completed = false;
  const detail = await h.api.getAdSetHistory(7, "filter", 41, 11, params);
  assert.equal(detail.dailyMetrics[0].note, "own note"); assert.equal(detail.dailyMetrics[0].completed, true);
  assert.equal(detail.dailyMetrics[1].note, null); assert.equal(detail.dailyMetrics[1].completed, false);
  const select = h.calls.find(([name]) => name === "metrics")[1].select;
  assert.equal(select.note, true); assert.equal(select.completed, true);
});

test("Note/Selesai sorts use persisted fields and preserve scoped pagination", async () => {
  const h = fixture();
  for (const sort of ["note", "completed"]) {
    const result = await h.api.getAdSetHistory(7, "filter", 41, 11, { ...params, sort, dir: "desc", page: 2 });
    assert.equal(result.state.sort, sort); assert.equal(result.pagination.page, 2);
    const args = h.calls.filter(([name]) => name === "metrics").at(-1)[1];
    assert.deepEqual(args.orderBy[0], sort === "completed" ? { completed: "desc" } : { note: { sort: "desc", nulls: "last" } });
    assert.equal(args.where.adSetId, 11); assert.equal(args.where.adSet.campaignId, 41);
    assert.equal(args.skip, 25); assert.equal(args.take, 25);
  }
});
