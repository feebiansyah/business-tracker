import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { Decimal, day, loadTs } from "../filter/sync-baseline.test.mjs";

const base = "390844cc6d93d5d26a4abed393233d0870e5fbe0";
test("migrations add only approved source fields and attribution table without changing existing records", () => {
  const original = execFileSync("git", ["show", `${base}:prisma/schema.prisma`], { encoding: "utf8" }).replaceAll("\r\n", "\n");
  const current = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.match(current, /commissionSource\s+String\?\s+@db.VarChar\(32\)/);
  assert.match(current, /shopeeClicksSource\s+String\?\s+@db.VarChar\(32\)/);
  const stage4Schema = current.replace(/(model AdSetDailyMetric \{[^]*?)(\n\})/, (_, fields, end) => fields.replace(/^.*(?:note|completed).*\n/gm, "") + end);
  assert.equal(stage4Schema.replace(/\n\/\/ Immutable import attribution snapshots;[^]*$/, "").replace(/^.*(?:commissionSource|shopeeClicksSource).*\n/gm, ""), original);
  const sql = readFileSync(new URL("../../prisma/migrations/20261228000000_add_campaign_shopee_sources/migration.sql", import.meta.url), "utf8");
  assert.equal((sql.match(/ADD COLUMN/g) ?? []).length, 2);
  assert.doesNotMatch(sql, /\b(?:UPDATE|DELETE|DROP|TRUNCATE|DEFAULT|INSERT|NOT NULL)\b/i);
  const attribution = readFileSync(new URL("../../prisma/migrations/20261228010000_add_shopee_adset_attribution/migration.sql", import.meta.url), "utf8");
  assert.equal((attribution.match(/CREATE TABLE/g) ?? []).length, 1);
  assert.match(attribution, /CREATE TABLE `ShopeeAdSetAttribution`/);
  assert.match(attribution, /UNIQUE INDEX `ShopeeAdSetAttribution_source_key`/);
  assert.match(attribution, /UNIQUE INDEX `ShopeeAdSetAttribution_target_key`/);
  assert.doesNotMatch(attribution, /\b(?:ALTER|UPDATE|DELETE|DROP|TRUNCATE|INSERT|FOREIGN KEY)\b/i);
});

test("Ad Set adapter preserves existing normalization, ambiguous/unmatched reporting and Meta identity", () => {
  const api = loadTs("lib/shopee-import/adset-attribution.ts");
  const rows = [{ date: "2026-12-01", tagLink2: " set a ", normalizedTagLink2: "SET A", commission: new Decimal("1.12345"), rowCount: 1 }, { date: "2026-12-01", tagLink2: "DUPE", normalizedTagLink2: "DUPE", commission: new Decimal(2), rowCount: 1 }, { date: "2026-12-01", tagLink2: "NONE", normalizedTagLink2: "NONE", commission: new Decimal(3), rowCount: 1 }];
  const candidates = [{ id: 11, name: "Set a", campaignId: 41, metaAdSetId: "m11" }, { id: 12, name: "dupe", campaignId: 41, metaAdSetId: "m12" }, { id: 13, name: "DUPE", campaignId: 42, metaAdSetId: "m13" }];
  const match = api.matchAdSetCommissions(rows, candidates);
  assert.equal(match.matched[0].adSetId, 11); assert.equal(match.matched[0].campaignId, 41);
  assert.deepEqual(match.unmatched.map(r => r.reason), ["AMBIGUOUS_CAMPAIGN_NAME", "CAMPAIGN_NOT_FOUND"]);
  assert.equal(match.matchedCommission.toFixed(5), "1.12345");
  const clicks = api.matchAdSetClicks(rows.map(r => ({ ...r, clickCount: 2 })), candidates);
  assert.equal(clicks.matched[0].adSetId, 11); assert.equal(clicks.matched[0].campaignId, 41);
  assert.equal(clicks.unmatched.length, 2);
});

test("legacy guard is account/date/type scoped, detects zero and treats unknown sources conservatively", async () => {
  const api = loadTs("lib/shopee-import/adset-attribution.ts");
  const calls = [];
  const db = { campaignDailyMetric: { findMany: async args => { calls.push(args); return [{ campaignId: 99, date: day("2026-12-01") }]; } } };
  await assert.rejects(api.assertNoLegacy(db, 7, "commission", "2026-12-01", "2026-12-02"), e => e.code === "LEGACY_METRIC_CONFLICT" && /2026-12-01/.test(e.message));
  const where = calls[0].where;
  assert.equal(where.campaign.metaAccount.shopeeAccountId, 7);
  assert.deepEqual(where.commission, { not: null });
  assert.deepEqual(where.OR, [{ commissionSource: null }, { commissionSource: { not: "ADSET_ROLLUP" } }]);
  assert.equal(where.date.gte.toISOString().slice(0, 10), "2026-12-01");
  await assert.rejects(api.assertNoLegacy(db, 7, "shopeeClicks", "2026-12-01", "2026-12-02"));
  assert.deepEqual(calls[1].where.shopeeClicks, { not: null });
  assert(!Object.hasOwn(calls[1].where, "commission"));
});

test("Ad Set writes replace only their own metric and parent roll-up replaces rather than adds", async () => {
  const { writeAdSetMetric } = loadTs("lib/shopee-import/adset-persistence.ts");
  const calls = [];
  const tx = {
    adSet: { findMany: async () => [{ id: 11, campaignId: 41 }] },
    $executeRaw: async query => { calls.push(query); return 1; },
    $queryRaw: async query => { assert.equal(query.values[0], 7); return [{ campaignId: 41, date: day("2026-12-01"), value: query.sql.includes("SUM(m.`commission`)") ? new Decimal("5.12345") : 5 }]; },
  };
  await writeAdSetMetric(tx, 7, "commission", [{ campaignId: 41, adSetId: 11, metaAdSetId: "m11", date: "2026-12-01", commission: new Decimal("2.12345") }]);
  assert.match(calls[0].sql, /INSERT INTO `AdSetDailyMetric`/);
  assert.match(calls[1].sql, /INSERT INTO `CampaignDailyMetric`/);
  assert(calls[1].values.includes("ADSET_ROLLUP"));
  assert(calls[1].values.includes("5.12345"));
  for (const query of calls) {
    const update = query.sql.split("ON DUPLICATE KEY UPDATE")[1];
    assert.match(update, /`commission` = VALUES\(`commission`\)/);
    assert.doesNotMatch(update, /shopeeClicks|spend|clickFp|cpcFp|note|completed|commission`\s*\+/);
  }
  assert.match(calls[1].sql.split("ON DUPLICATE KEY UPDATE")[1], /commissionSource/);
  await writeAdSetMetric(tx, 7, "shopeeClicks", [{ campaignId: 41, adSetId: 11, metaAdSetId: "m11", date: "2026-12-01", clickCount: 2 }]);
  assert.match(calls[3].sql, /shopeeClicksSource/);
  assert.doesNotMatch(calls[3].sql.split("ON DUPLICATE KEY UPDATE")[1], /commission|note|completed|spend/);
});

test("parsing, source selection, Overview, Sync, notes, import UI and Traffic modules remain unchanged", () => {
  for (const path of ["lib/shopee-import/csv.ts", "lib/shopee-import/tags.ts", "lib/shopee-import/aggregate.ts", "lib/shopee-import/commission.ts", "lib/shopee-import/date.ts", "lib/shopee-click-import/csv.ts", "lib/shopee-click-import/aggregate.ts", "lib/dashboard", "lib/overview-groups", "lib/filter/metrics.ts", "lib/filter/meta-sync-batch.ts", "lib/filter/adset-sync.ts", "components/shopee-import", "components/filter/filter-table.tsx", "components/filter/campaign-daily-table.tsx", "lib/shopee-import/clickadu-commission.ts", "lib/shopee-import/adsterra-commission.ts", "lib/shopee-import/clickadu-persistence.ts", "lib/shopee-import/adsterra-persistence.ts"]) {
    assert.equal(execFileSync("git", ["diff", base, "--", path], { encoding: "utf8" }), "", path);
  }
});
