import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { loadTs } from "./sync-baseline.test.mjs";

const api = existsSync(new URL("./campaign-analysis-query.ts", import.meta.url)) ? loadTs("lib/filter/campaign-analysis-query.ts") : {};
function fixture(count = 1) {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`CREATE TABLE ShopeeAccount(id INTEGER PRIMARY KEY,lastMetaSyncAt TEXT);
    CREATE TABLE MetaAccount(id INTEGER PRIMARY KEY,shopeeAccountId INTEGER,status TEXT);
    CREATE TABLE Campaign(id INTEGER PRIMARY KEY,metaAccountId INTEGER,metaStatus TEXT,historySyncedThrough TEXT DEFAULT '2026-12-02');
    CREATE TABLE CampaignDailyMetric(campaignId INTEGER,date TEXT,spend TEXT,commission TEXT);
    CREATE TABLE ShopeeCommissionCoverage(campaignId INTEGER,date TEXT,UNIQUE(campaignId,date));
    INSERT INTO ShopeeAccount VALUES(7,'2026-12-03T01:00:00.000Z'),(8,'2026-12-03T02:00:00.000Z');
    INSERT INTO MetaAccount VALUES(1,7,'ACTIVE'),(2,8,'ACTIVE'),(3,7,'INACTIVE');
    INSERT INTO Campaign(id,metaAccountId,metaStatus) VALUES(999,2,'ACTIVE'),(888,1,'ACTIVE'),(777,3,'PAUSED');
    INSERT INTO CampaignDailyMetric VALUES(999,'2026-12-02','999999','9999999'),(888,'2026-12-02','999999','9999999');`);
  const addC = sql.prepare("INSERT INTO Campaign(id,metaAccountId,metaStatus) VALUES(?,1,'ACTIVE')"), addM = sql.prepare("INSERT INTO CampaignDailyMetric VALUES(?,?,?,?)"), addI = sql.prepare("INSERT INTO ShopeeCommissionCoverage VALUES(?,?)");
  for (let id = 1; id <= count; id++) {
    addC.run(id);
    for (const date of ["2026-12-03", "2026-12-02", "2026-11-29", "2026-11-20", "2026-11-10", "2026-10-30", "2026-03-01"]) { addM.run(id, date, "25000", "31500"); addI.run(id, date); }
    for (const date of ["2026-12-01", "2026-11-30", "2026-11-28", "2026-11-27", "2026-11-26"]) addM.run(id, date, "0", null);
  }
  const calls = [];
  const db = { $queryRaw: async query => {
    calls.push(query);
    return sql.prepare(query.sql).all(...query.values.map(v => v instanceof Date ? v.toISOString().slice(0,10) : v));
  } };
  return { sql, db, calls };
}
test("bulk reader exists", () => assert.equal(typeof api.readCampaignAnalyses, "function"));
for (const count of [25, 50, 100]) test(`${count} page campaigns use one scoped read, latest spend days beyond gaps, exact coverage and statuses`, async () => {
  const h = fixture(count);
  try {
    const results = await api.readCampaignAnalyses(h.db, 7, "filter", Array.from({ length: count }, (_, i) => i + 1), "2026-12-03T03:00:00Z");
    assert.equal(h.calls.length, 1); assert.equal(results.size, count);
    assert.equal(results.has(999), false); assert.equal(results.has(888), false);
    assert.equal(results.get(1).label, "UP_CANDIDATE");
    assert.deepEqual(results.get(1).usedDates, ["2026-12-02", "2026-11-29", "2026-11-20"]);
    assert.equal(results.get(1).lastMetaSyncAt, "2026-12-03T01:00:00.000Z");
    assert.equal(results.get(1).campaignStatus, "ACTIVE"); assert.equal(results.get(1).wlStatus, "ACTIVE");
    assert.equal(results.get(1).historySyncedThrough, "2026-12-02");
    h.sql.exec("DELETE FROM ShopeeCommissionCoverage WHERE campaignId=1 AND date='2026-12-02'");
    const next = await api.readCampaignAnalyses(h.db, 7, "filter", [1], "2026-12-03T03:00:00Z");
    assert.equal(next.get(1).label, "INSUFFICIENT_DATA"); assert.equal(next.get(1).latestCommissionImport.covered, false);
  } finally { h.sql.close(); }
});
test("foreign account IDs never leak, empty page does no read, missing mapping and SQL rejection are technical unavailable", async () => {
  const h = fixture();
  try {
    assert.equal((await api.readCampaignAnalyses(h.db, 7, "filter", [], "2026-12-03T03:00:00Z")).size, 0); assert.equal(h.calls.length, 0);
    const results = await api.readCampaignAnalyses(h.db, 7, "off-filter", [1, 999, 777], "2026-12-03T03:00:00Z");
    assert.equal(results.get(999).label, "ANALYSIS_UNAVAILABLE"); assert.equal(results.get(999).totalSpend, null);
    assert.equal(results.get(777).campaignStatus, "PAUSED"); assert.equal(results.get(777).wlStatus, "INACTIVE");
    const failed = await api.readCampaignAnalyses({ $queryRaw: async () => { throw Error("secret SQL must not leak"); } }, 7, "filter", [1], "2026-12-03T03:00:00Z");
    assert.equal(failed.get(1).label, "ANALYSIS_UNAVAILABLE"); assert.doesNotMatch(JSON.stringify(failed.get(1)), /secret SQL/);
  } finally { h.sql.close(); }
});

test("workspace attaches results only after pagination, preserving the existing table SQL and query count", async () => {
  const calls = [], daily = ["2026-12-02", "2026-12-01", "2026-11-30"];
  const campaign = { id: 2, metaCampaignId: "meta-2", name: "Second page", metaAccountId: 1, metaStatus: "ACTIVE", firstDeliveryDate: null, startTime: null };
  const db = {
    shopeeAccount: { findUnique: async () => ({ id: 7, name: "Shopee", metaAccounts: [{ id: 1, name: "WL" }] }) },
    campaign: { count: async () => 26, findMany: async args => args.select.firstDeliveryDate ? [campaign] : [] },
    $queryRaw: async query => {
      calls.push(query);
      if (query.sql.includes("WITH ranked")) return daily.map(date => ({ id: 2, campaignStatus: "ACTIVE", wlStatus: "ACTIVE", historySyncedThrough: new Date("2026-12-02T00:00:00Z"), lastMetaSyncAt: new Date("2026-12-03T01:00:00Z"), date: new Date(date+"T00:00:00Z"), spend: "25000", commission: "31500", covered: 1 }));
      return [{ id: 2, name: "Second page", wlName: "WL", startTime: null, budget: "100000", days: 3, totalSpend: "75000", costWithFee: "78750", totalCommission: "94500", profit: "15750", profitPercent: "20", hasPendingNote: false }];
    },
  };
  const clock = new Proxy(Date, { construct: (Target, args) => new Target(...(args.length ? args : ["2026-12-03T03:00:00Z"])) });
  const queries = loadTs("lib/filter/queries.ts", { "@/lib/prisma": { prisma: db }, "@/lib/campaign-post-type/repository": { readPostTypeOverrides: async () => ({}) }, __date: clock });
  const result = await queries.getCampaignWorkspaceData(7, "filter", { q: "", wl: null, from: "", sort: "name", dir: "asc", page: 2, pageSize: 25 });
  assert.equal(calls.length, 2); assert.equal(result.campaigns[0].analysis.label, "UP_CANDIDATE");
  assert(calls[1].values.includes(2)); assert(!calls[1].values.includes(1));
  const before = execFileSync("git", ["show", "697d3f8478f9ba919f99b3920c7f77118e56f9ce:lib/filter/queries.ts"], { encoding: "utf8" });
  const after = await readFile(new URL("./queries.ts", import.meta.url), "utf8");
  const tableSql = source => source.slice(source.indexOf("const rows = await prisma.$queryRaw<FilterSqlRow[]>"), source.indexOf("const metaIds ="));
  assert.equal(tableSql(after).replaceAll("\r\n", "\n"), tableSql(before).replaceAll("\r\n", "\n"));
});
test("batch reads per-campaign checkpoint in the same SELECT; account timestamp cannot hide a stale/null checkpoint", async () => {
  const h = fixture(4);
  try {
    h.sql.exec("UPDATE Campaign SET historySyncedThrough='2026-12-03' WHERE id=2; UPDATE Campaign SET historySyncedThrough='2026-12-01' WHERE id=3; UPDATE Campaign SET historySyncedThrough=NULL WHERE id=4;");
    const result = await api.readCampaignAnalyses(h.db, 7, "filter", [1, 2, 3, 4], "2026-12-03T03:00:00Z");
    assert.equal(h.calls.length, 1);
    assert.deepEqual([1, 2, 3, 4].map(id => result.get(id).label), ["UP_CANDIDATE", "UP_CANDIDATE", "INSUFFICIENT_DATA", "INSUFFICIENT_DATA"]);
    assert.equal(result.get(3).historySyncedThrough, "2026-12-01"); assert.equal(result.get(4).historySyncedThrough, null);
  } finally { h.sql.close(); }
});
