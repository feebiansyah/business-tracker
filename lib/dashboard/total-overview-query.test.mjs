import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { loadTs } from "../filter/sync-baseline.test.mjs";
function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE MetaAccount(id INTEGER, shopeeAccountId INTEGER); CREATE TABLE Campaign(id INTEGER, metaAccountId INTEGER);
    CREATE TABLE MetaAccountDailySpend(metaAccountId INTEGER,date TEXT,spend DECIMAL); CREATE TABLE CampaignDailyMetric(campaignId INTEGER,date TEXT,commission DECIMAL);
    CREATE TABLE ClickaduCampaignConfig(id INTEGER,shopeeAccountId INTEGER); CREATE TABLE AdsterraCampaignConfig(id INTEGER,shopeeAccountId INTEGER);
    CREATE TABLE ClickaduCampaignDailyMetric(clickaduCampaignConfigId INTEGER,date TEXT,spendUsd DECIMAL,commissionIdr DECIMAL);
    CREATE TABLE AdsterraCampaignDailyMetric(adsterraCampaignConfigId INTEGER,date TEXT,spendUsd DECIMAL,commissionIdr DECIMAL);`);
  let selects = 0;
  const db = { $queryRaw: async query => { selects++; assert.doesNotMatch(query.sql, /coverage|ShopeeCommissionImport|OperationalExpense|INSERT|UPDATE|DELETE/i); return sqlite.prepare(query.sql).all(...query.values).map(row => ({ ...row, date: new Date(`${row.date}T00:00:00Z`) })); } };
  const load = (id = 1, from = "", to = "", operational = "0") => loadTs("lib/dashboard/total-overview-query.ts").getShopeeTotalOverview(db, id, from, to, operational);
  return { sqlite, load, selects: () => selects };
}
test("one bulk SELECT sums independent stored sources without fanout or account leakage", async () => {
  const h = fixture(); h.sqlite.exec(`INSERT INTO MetaAccount VALUES (1,1),(2,1),(3,2); INSERT INTO Campaign VALUES (1,1),(2,1),(3,2),(4,3);
    INSERT INTO MetaAccountDailySpend VALUES (1,'2026-12-01',100),(2,'2026-12-01',200),(3,'2026-12-01',99999);
    INSERT INTO CampaignDailyMetric VALUES (1,'2026-12-01',100),(2,'2026-12-01',200),(3,'2026-12-01',300),(4,'2026-12-01',99999);
    INSERT INTO ClickaduCampaignConfig VALUES (1,1),(2,2); INSERT INTO ClickaduCampaignDailyMetric VALUES (1,'2026-12-01',1,20000),(2,'2026-12-01',100,99999);
    INSERT INTO AdsterraCampaignConfig VALUES (1,1); INSERT INTO AdsterraCampaignDailyMetric VALUES (1,'2026-12-01',2,40000);`);
  const { days, summary } = await h.load(1, "", "", "100"); assert.equal(h.selects(), 1); assert.equal(days.length, 1);
  assert.equal(days[0].spend, "57300"); assert.equal(days[0].cost, "57315"); assert.equal(days[0].commission, "60600"); assert.equal(days[0].profit, "3185"); assert.equal(summary.profit, "3185"); h.sqlite.close();
});
test("stored commission count distinguishes all-null from real zero, without coverage or import ranges", async () => {
  const h = fixture(); h.sqlite.exec(`INSERT INTO MetaAccount VALUES (1,1),(2,1); INSERT INTO Campaign VALUES (1,1),(2,1);
    INSERT INTO ClickaduCampaignConfig VALUES (1,1); INSERT INTO AdsterraCampaignConfig VALUES (1,1);
    INSERT INTO MetaAccountDailySpend VALUES (1,'2026-12-01',100),(1,'2026-12-02',200);
    INSERT INTO CampaignDailyMetric VALUES (1,'2026-12-01',210),(2,'2026-12-01',NULL),(1,'2026-12-02',NULL);`);
  const result = await h.load(1, "", "", "50"); const first = result.days.find(day => day.date === "2026-12-01"), second = result.days.find(day => day.date === "2026-12-02");
  assert.equal(first.profit, "55"); assert.equal(second.profit, null); assert.equal(second.commission, null); assert.equal(second.profitPercent, null); assert.equal(result.summary.operational, "50"); assert.equal(result.summary.profit, "55"); assert.equal(h.selects(), 1);
  h.sqlite.exec("UPDATE CampaignDailyMetric SET commission=0 WHERE date='2026-12-02'");
  const storedZero = (await h.load(1, "", "", "50")).days.find(day => day.date === "2026-12-02"); assert.equal(storedZero.commission, "0"); assert.equal(storedZero.profit, "-260");
  assert.deepEqual((await h.load(1, "2026-12-01", "2026-12-01", "50")).days.map(day => day.date), ["2026-12-01"]);
  const empty = await h.load(3); assert.equal(empty.days.length, 0); assert.equal(empty.summary.spend, "0"); h.sqlite.close();
});
test("each provider independently distinguishes commission null, zero and positive without additional SELECTs", async () => {
  for (const provider of ["Clickadu", "Adsterra"]) {
    const h = fixture(); const fk = provider === "Clickadu" ? "clickaduCampaignConfigId" : "adsterraCampaignConfigId";
    h.sqlite.exec(`INSERT INTO ${provider}CampaignConfig VALUES (1,1); INSERT INTO ${provider}CampaignDailyMetric(${fk},date,spendUsd,commissionIdr) VALUES (1,'2026-12-01',1,NULL),(1,'2026-12-02',1,0),(1,'2026-12-03',1,20000);`);
    const { days } = await h.load(); assert.equal(h.selects(), 1);
    assert.deepEqual(days.map(day => [day.commission,day.profit]), [["20000","1000"],["0","-19000"],[null,null]]); h.sqlite.close();
  }
});
test("migration selects latest saved account value deterministically before dropping only old daily table", () => {
  const sql = readFileSync(new URL("../../prisma/migrations/20261213000000_shopee_global_operational_amount/migration.sql", import.meta.url), "utf8");
  assert.match(sql, /ADD COLUMN `operationalAmount` DECIMAL\(15, 0\) NOT NULL DEFAULT 0/); assert.ok(sql.indexOf("UPDATE") < sql.indexOf("DROP TABLE"));
  assert.deepEqual([...sql.matchAll(/DROP TABLE `([^`]+)`/g)].map(match => match[1]), ["ShopeeDailyOperationalExpense"]);
  const selection = sql.match(/JOIN \(([\s\S]+)\) AS latest ON/)[1];
  const db = new DatabaseSync(":memory:"); db.exec(`CREATE TABLE ShopeeDailyOperationalExpense(shopeeAccountId INTEGER,date TEXT,amount DECIMAL,createdAt TEXT,updatedAt TEXT);
    INSERT INTO ShopeeDailyOperationalExpense VALUES (1,'2026-12-01',100,'2026-12-01','2026-12-05'),(1,'2026-12-03',300,'2026-12-03','2026-12-04'),(2,'2026-12-01',50,'2026-12-01','2026-12-05'),(2,'2026-12-02',60,'2026-12-02','2026-12-05');`);
  const latest = db.prepare(`SELECT shopeeAccountId,amount FROM (${selection}) WHERE position=1 ORDER BY shopeeAccountId`).all(); assert.deepEqual(latest.map(row => [row.shopeeAccountId,row.amount]), [[1,100],[2,60]]); db.close();
  const schema = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8"); assert.match(schema, /operationalAmount\s+Decimal\s+@default\(0\) @db.Decimal\(15, 0\)/); assert.doesNotMatch(schema, /model ShopeeDailyOperationalExpense/);
});

test("traffic conversion follows each stored date in combined overview", async () => {
  const h = fixture();
  for (const provider of ["Clickadu", "Adsterra"]) {
    h.sqlite.exec(`INSERT INTO ${provider}CampaignConfig VALUES (1,1);
      INSERT INTO ${provider}CampaignDailyMetric VALUES (1,'2026-12-31',1,30000),(1,'2027-01-01',1,30000);`);
  }
  const { days, summary } = await h.load();
  assert.deepEqual(days.map(row => [row.date,row.spend,row.profit]), [["2027-01-01","40000","20000"],["2026-12-31","38000","22000"]]);
  assert.equal(summary.spend,"78000");
  assert.equal(summary.profit,"42000");
  h.sqlite.close();
});
