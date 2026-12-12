import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { loadTs } from "../filter/sync-baseline.test.mjs";

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE MetaAccount(id INTEGER, shopeeAccountId INTEGER);
    CREATE TABLE Campaign(id INTEGER, metaAccountId INTEGER, firstDeliveryDate TEXT, startTime TEXT);
    CREATE TABLE MetaAccountDailySpend(metaAccountId INTEGER, date TEXT, spend DECIMAL);
    CREATE TABLE CampaignDailyMetric(campaignId INTEGER, date TEXT, commission DECIMAL, spend DECIMAL DEFAULT NULL);
    CREATE TABLE ShopeeCommissionImport(shopeeAccountId INTEGER, dateFrom TEXT, dateTo TEXT);
    CREATE TABLE ShopeeCommissionCoverage(campaignId INTEGER, date TEXT, UNIQUE(campaignId, date));
    CREATE TABLE ClickaduCampaignConfig(id INTEGER, shopeeAccountId INTEGER);
    CREATE TABLE AdsterraCampaignConfig(id INTEGER, shopeeAccountId INTEGER);
    CREATE TABLE ClickaduCampaignDailyMetric(clickaduCampaignConfigId INTEGER, date TEXT, spendUsd DECIMAL, commissionIdr DECIMAL);
    CREATE TABLE AdsterraCampaignDailyMetric(adsterraCampaignConfigId INTEGER, date TEXT, spendUsd DECIMAL, commissionIdr DECIMAL);
    CREATE TABLE ShopeeDailyOperationalExpense(shopeeAccountId INTEGER, date TEXT, amount DECIMAL);
  `);
  let selects = 0;
  const db = { $queryRaw: async query => {
    selects++;
    assert.match(query.sql, /^\s*WITH/); assert.doesNotMatch(query.sql, /INSERT|UPDATE|DELETE/i);
    return sqlite.prepare(query.sql).all(...query.values).map(row => ({ ...row, date: new Date(`${row.date}T00:00:00Z`) }));
  } };
  const load = async (id = 1, from = "", to = "") => loadTs("lib/dashboard/total-overview-query.ts").getShopeeTotalOverview(db, id, from, to);
  return { sqlite, load, selects: () => selects };
}
test("one bulk SELECT aggregates independent sources without fanout or account leakage", async () => {
  const h = fixture();
  h.sqlite.exec(`
    INSERT INTO MetaAccount VALUES (1,1),(2,1),(3,2);
    INSERT INTO Campaign(id,metaAccountId) VALUES (1,1),(2,1),(3,2),(4,3);
    INSERT INTO MetaAccountDailySpend VALUES (1,'2026-12-01',100),(2,'2026-12-01',200),(3,'2026-12-01',99999);
    INSERT INTO CampaignDailyMetric(campaignId,date,commission) VALUES (1,'2026-12-01',100),(2,'2026-12-01',200),(3,'2026-12-01',300),(4,'2026-12-01',99999);
    INSERT INTO ShopeeCommissionCoverage VALUES (1,'2026-12-01'),(2,'2026-12-01'),(3,'2026-12-01');
    INSERT INTO ClickaduCampaignConfig VALUES (1,1),(2,2);
    INSERT INTO ClickaduCampaignDailyMetric VALUES (1,'2026-12-01',1,20000),(2,'2026-12-01',100,99999);
    INSERT INTO AdsterraCampaignConfig VALUES (1,1);
    INSERT INTO AdsterraCampaignDailyMetric VALUES (1,'2026-12-01',2,40000);
    INSERT INTO ShopeeDailyOperationalExpense VALUES (1,'2026-12-01',100),(2,'2026-12-01',99999);
  `);
  const { days, summary } = await h.load();
  assert.equal(h.selects(), 1); assert.equal(days.length, 1);
  assert.equal(days[0].spend, "57300"); assert.equal(days[0].cost, "57315"); assert.equal(days[0].commission, "60600");
  assert.equal(days[0].profit, "3185"); assert.equal(summary.profit, "3185");
  h.sqlite.close();
});
test("campaign coverage distinguishes imported zero from a broad import range without campaign coverage", async () => {
  const h = fixture();
  h.sqlite.exec(`INSERT INTO MetaAccount VALUES (1,1); INSERT INTO Campaign(id,metaAccountId) VALUES (1,1); INSERT INTO MetaAccountDailySpend VALUES (1,'2026-12-01',100),(1,'2026-12-02',100); INSERT INTO ShopeeCommissionImport VALUES (1,'2026-12-01','2026-12-02'); INSERT INTO ShopeeCommissionCoverage VALUES (1,'2026-12-02');`);
  const { days } = await h.load();
  const missing = days.find(d => d.date === "2026-12-01"), zero = days.find(d => d.date === "2026-12-02");
  assert.equal(missing.commission, null); assert.equal(missing.profit, null); assert.deepEqual(missing.incompleteSources, ["Meta"]);
  assert.equal(zero.commission, "0"); assert.equal(zero.profit, "-105");
  h.sqlite.close();
});
test("missing daily spend for one configured WL cannot publish final Meta totals", async () => {
  const h = fixture();
  h.sqlite.exec(`INSERT INTO MetaAccount VALUES (1,1),(2,1); INSERT INTO Campaign(id,metaAccountId) VALUES (1,1); INSERT INTO ShopeeCommissionCoverage VALUES (1,'2026-12-01'); INSERT INTO MetaAccountDailySpend VALUES (1,'2026-12-01',100); INSERT INTO ShopeeCommissionImport VALUES (1,'2026-12-01','2026-12-01');`);
  const { days, summary } = await h.load();
  assert.equal(days[0].spend, "100"); assert.equal(days[0].commission, "0");
  assert.equal(days[0].profit, null); assert.equal(summary.profitPercent, null); assert.deepEqual(days[0].incompleteSources, ["Meta"]);
  h.sqlite.close();
});
test("partial campaign coverage shows commission but withholds profit until every relevant campaign is covered", async () => {
  const h = fixture();
  h.sqlite.exec(`INSERT INTO MetaAccount VALUES (1,1); INSERT INTO Campaign(id,metaAccountId) VALUES (1,1),(2,1);
    INSERT INTO MetaAccountDailySpend VALUES (1,'2026-12-01',100);
    INSERT INTO CampaignDailyMetric(campaignId,date,commission) VALUES (1,'2026-12-01',150),(2,'2026-12-01',NULL);
    INSERT INTO ShopeeCommissionImport VALUES (1,'2026-12-01','2026-12-01');
    INSERT INTO ShopeeCommissionCoverage VALUES (1,'2026-12-01');`);
  const partial = await h.load();
  assert.equal(partial.days[0].commission, "150"); assert.equal(partial.days[0].profit, null); assert.equal(partial.days[0].profitPercent, null); assert.equal(partial.summary.profit, null);
  assert.deepEqual(partial.days[0].incompleteSources, ["Meta"]); assert.equal(h.selects(), 1);
  h.sqlite.exec("INSERT INTO ShopeeCommissionCoverage VALUES (2,'2026-12-01')");
  const complete = await h.load(); assert.equal(complete.days[0].commission, "150"); assert.equal(complete.days[0].profit, "45"); assert.equal(complete.days[0].incompleteSources.length, 0);
  h.sqlite.exec("UPDATE CampaignDailyMetric SET commission=0 WHERE campaignId=2");
  assert.equal((await h.load()).days[0].profit, "45");
  h.sqlite.close();
});
test("future first delivery and fallback start dates do not invalidate older covered days; other accounts stay outside scope", async () => {
  const h = fixture();
  h.sqlite.exec(`INSERT INTO MetaAccount VALUES (1,1),(2,2);
    INSERT INTO Campaign VALUES (1,1,'2026-11-01',NULL),(2,1,'2026-12-02','2026-11-01 00:00:00'),(3,1,NULL,'2026-12-02 00:00:00'),(4,2,'2026-11-01',NULL);
    INSERT INTO MetaAccountDailySpend VALUES (1,'2026-12-01',100),(1,'2026-12-02',100);
    INSERT INTO CampaignDailyMetric(campaignId,date,commission) VALUES (1,'2026-12-01',210),(1,'2026-12-02',210),(4,'2026-12-01',99999);
    INSERT INTO CampaignDailyMetric VALUES (2,'2026-12-01',NULL,0),(3,'2026-12-01',0,0);
    INSERT INTO ShopeeCommissionCoverage VALUES (1,'2026-12-01'),(1,'2026-12-02');`);
  const { days } = await h.load();
  const old = days.find(day => day.date === "2026-12-01"), current = days.find(day => day.date === "2026-12-02");
  assert.equal(old.commission, "210"); assert.equal(old.profit, "105"); assert.equal(current.profit, null);
  assert.equal(h.selects(), 1);
  h.sqlite.close();
});
test("unknown start dates and real metric dates conservatively require exact campaign coverage", async () => {
  const h = fixture();
  h.sqlite.exec(`INSERT INTO MetaAccount VALUES (1,1);
    INSERT INTO Campaign VALUES (1,1,NULL,'2026-12-01 23:59:59'),(2,1,NULL,NULL),(3,1,'2026-12-10',NULL);
    INSERT INTO MetaAccountDailySpend VALUES (1,'2026-12-01',100);
    INSERT INTO CampaignDailyMetric(campaignId,date,commission) VALUES (3,'2026-12-01',210);
    INSERT INTO ShopeeCommissionCoverage VALUES (1,'2026-12-01');`);
  assert.equal((await h.load()).days[0].profit, null);
  h.sqlite.exec("INSERT INTO ShopeeCommissionCoverage VALUES (2,'2026-12-01'),(3,'2026-12-01')");
  assert.equal((await h.load()).days[0].profit, "105");
  h.sqlite.close();
});
test("configured missing traffic is incomplete; no config is not a problem; partial stored money stays visible", async () => {
  const h = fixture();
  h.sqlite.exec(`INSERT INTO ClickaduCampaignConfig VALUES (1,1),(2,1); INSERT INTO ClickaduCampaignDailyMetric VALUES (1,'2026-12-01',1,20000);`);
  const { days, summary } = await h.load();
  assert.equal(days[0].spend, "19000"); assert.equal(days[0].commission, "20000"); assert.equal(days[0].profit, null);
  assert.deepEqual(days[0].incompleteSources, ["Clickadu"]); assert.equal(summary.profit, null);
  h.sqlite.exec("INSERT INTO ClickaduCampaignDailyMetric VALUES (2,'2026-12-01',0,0)");
  assert.equal((await h.load()).days[0].profit, "1000");
  h.sqlite.close();
});
test("date filter includes stored operational-only dates, no invented zero spend, reread reflects saved amounts", async () => {
  const h = fixture();
  h.sqlite.exec(`INSERT INTO ShopeeDailyOperationalExpense VALUES (1,'2026-12-01',10),(1,'2026-12-02',20),(2,'2026-12-01',999);`);
  const { days } = await h.load(1, "2026-12-01", "2026-12-01");
  assert.equal(days.length, 1); assert.equal(days[0].operational, "10"); assert.equal(days[0].spend, null); assert.equal(days[0].profit, null);
  h.sqlite.exec("UPDATE ShopeeDailyOperationalExpense SET amount=30 WHERE shopeeAccountId=1 AND date='2026-12-01'");
  assert.equal((await h.load(1, "2026-12-01", "2026-12-01")).summary.operational, "30");
  assert.equal((await h.load(3)).days.length, 0);
  h.sqlite.close();
});
test("additive storage uses one account/date key and preserves existing financial tables", () => {
  const schema = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");
  assert.match(schema, /model ShopeeDailyOperationalExpense/); assert.match(schema, /@@id\(\[shopeeAccountId, date\]\)/);
  const migration = readFileSync(new URL("../../prisma/migrations/20261212000000_shopee_daily_operational_expense/migration.sql", import.meta.url), "utf8");
  assert.match(migration, /DECIMAL\(15,\s*0\)/); assert.match(migration, /FOREIGN KEY/); assert.doesNotMatch(migration, /(?:^|;)\s*(?:DROP|UPDATE|DELETE|TRUNCATE)\b/im);
});
