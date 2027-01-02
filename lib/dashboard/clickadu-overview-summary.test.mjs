import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Clickadu overview sums available OLD and NEW campaign metrics per day", async () => {
  const source = await readFile(new URL("./clickadu-overview.ts", import.meta.url), "utf8");
  const view = await readFile(new URL("../../components/dashboard/shopee-clickadu-overview.tsx", import.meta.url), "utf8");

  assert.match(source, /summary_base AS \([\s\S]*SUM\(metric\.spendUsd\)[\s\S]*SUM\(metric\.commissionIdr\)/);
  assert.match(source, /\(SELECT spendUsd FROM summary_base\) AS spendUsd/);
  assert.match(source, /\(SELECT commissionIdr FROM summary_base\) AS commissionIdr/);
  assert.match(source, /SELECT metric\.date,[\s\S]*SUM\(metric\.spendUsd\) AS spendUsd,[\s\S]*SUM\(metric\.commissionIdr\) AS commissionIdr/);
  assert.doesNotMatch(source, /COUNT\(metric\.spendUsd\) = \(SELECT COUNT\(\*\) FROM scoped_configs\)/);
  assert.doesNotMatch(source, /COUNT\(metric\.commissionIdr\) = \(SELECT COUNT\(\*\) FROM scoped_configs\)/);
  assert.match(view, /nilai hanya kosong jika tidak tersedia pada semua campaign/);
});

test("both provider SQL overview summaries use daily rates across the cutoff", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { getShopeeClickaduOverview } = await import("./clickadu-overview.ts");
  const { getShopeeAdsterraOverview } = await import("./adsterra-overview.ts");
  for (const [provider, getOverview] of [["Clickadu", getShopeeClickaduOverview], ["Adsterra", getShopeeAdsterraOverview]]) {
    const sql = new DatabaseSync(":memory:");
    sql.exec(`CREATE TABLE ${provider}CampaignConfig(id INTEGER, shopeeAccountId INTEGER);
      CREATE TABLE ${provider}CampaignDailyMetric(${provider.toLowerCase()}CampaignConfigId INTEGER,date TEXT,spendUsd NUMERIC,commissionIdr NUMERIC);
      INSERT INTO ${provider}CampaignConfig VALUES (1,1);
      INSERT INTO ${provider}CampaignDailyMetric VALUES (1,'2026-12-31',1,30000),(1,'2027-01-01',1,30000);`);
    const db = {$queryRaw: async query => sql.prepare(query.sql).all(...query.values).map(row => row.date ? {...row,date:new Date(row.date+"T00:00:00Z")} : row)};
    const result = await getOverview(db, 1, "", "", {sort:"spendIdr",dir:"desc",page:1,pageSize:25});
    assert.deepEqual(result.days.map(row => [row.date,row.spendIdr]), [["2027-01-01","20000"],["2026-12-31","19000"]]);
    assert.equal(result.summary.spendIdr,"39000");
    assert.equal(result.summary.profitIdr,"21000");
    sql.close();
  }
});
