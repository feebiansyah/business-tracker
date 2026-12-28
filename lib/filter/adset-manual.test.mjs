import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { loadTs } from "./sync-baseline.test.mjs";

function fixture() {
  const rows = [{ id: 1, adSetId: 11, campaignId: 41, accountId: 7, note: "old", completed: false, spend: 10 }, { id: 2, adSetId: 11, campaignId: 41, accountId: 7, note: "next date", completed: false }, { id: 3, adSetId: 12, campaignId: 41, accountId: 7, note: "sibling", completed: true }];
  const calls = []; let authenticated = true, fail = false;
  const api = loadTs("app/shopee/[id]/filter/adset-actions.ts", {
    "@/lib/auth/session": { requireUser: async () => { calls.push("auth"); if (!authenticated) throw Error("login"); } },
    "@/lib/prisma": { prisma: { adSetDailyMetric: { updateMany: async args => {
      calls.push(args); if (fail) throw Error("private DB detail");
      const { where, data } = args;
      const found = rows.filter(row => row.id === where.id && row.adSetId === where.adSetId && row.campaignId === where.adSet.campaignId && row.accountId === where.adSet.campaign.metaAccount.shopeeAccountId);
      for (const row of found) Object.assign(row, data);
      return { count: found.length };
    } } } },
    "@/lib/filter/adset-queries": {},
  });
  return { api, rows, calls, logout: () => { authenticated = false; }, fail: () => { fail = true; } };
}

test("Ad Set Note/Selesai uses authenticated atomic scoped updates in all four modes", async () => {
  for (const mode of ["filter", "fix", "off-filter", "off-fix"]) {
    const h = fixture();
    assert.equal((await h.api.updateAdSetDailyMetricManualAction(7, mode, 41, 11, 1, "  own note  ", true)).success, true);
    assert.equal(h.calls[0], "auth");
    assert.deepEqual(h.calls[1].data, { note: "own note", completed: true });
    const scope = h.calls[1].where.adSet.campaign;
    assert.deepEqual(scope.effectiveDailyBudget, mode.endsWith("fix") ? { not: null, gte: 200000 } : { not: null, lt: 200000 });
    if (mode.startsWith("off")) assert.equal(scope.OR[0].metaStatus.not, "ACTIVE");
    else { assert.equal(scope.metaStatus, "ACTIVE"); assert.equal(scope.AND[0].metaAccount.status, "ACTIVE"); }
    assert.deepEqual(h.calls[1].where.adSet.campaign.metaAccount, { shopeeAccountId: 7 });
    assert.equal(h.rows[0].note, "own note"); assert.equal(h.rows[0].completed, true);
    assert.equal(h.rows[0].spend, 10);
    assert.equal(h.rows[1].note, "next date"); assert.equal(h.rows[2].note, "sibling");
  }
});

test("manual Ad Set action rejects wrong account, parent, sibling and unknown daily row", async () => {
  for (const [account, campaign, adSet, metric] of [[8, 41, 11, 1], [7, 42, 11, 1], [7, 41, 12, 1], [7, 41, 11, 99]]) {
    const h = fixture(), before = structuredClone(h.rows);
    assert.equal((await h.api.updateAdSetDailyMetricManualAction(account, "filter", campaign, adSet, metric, "changed", true)).success, false);
    assert.deepEqual(h.rows, before);
  }
});

test("manual Ad Set action validates runtime input, requires auth and preserves existing normalization", async () => {
  for (const args of [[0, "filter", 41, 11, 1, "x", false], [7, "invalid", 41, 11, 1, "x", false], [7, "filter", 41, 11, 1.5, "x", false], [7, "filter", 41, 11, 1, null, false], [7, "filter", 41, 11, 1, "x", "false"]]) {
    const h = fixture(); assert.equal((await h.api.updateAdSetDailyMetricManualAction(...args)).success, false); assert.deepEqual(h.calls, ["auth"]);
  }
  const h = fixture(); h.logout();
  await assert.rejects(h.api.updateAdSetDailyMetricManualAction(7, "filter", 41, 11, 1, "x", true), /login/);
  assert.deepEqual(h.calls, ["auth"]);
  const active = fixture();
  await active.api.updateAdSetDailyMetricManualAction(7, "filter", 41, 11, 1, "x".repeat(2100), true);
  assert.equal(active.rows[0].note.length, 2000);
  await active.api.updateAdSetDailyMetricManualAction(7, "filter", 41, 11, 1, "   ", false);
  assert.equal(active.rows[0].note, null); assert.equal(active.rows[0].completed, false);
  active.fail(); const error = await active.api.updateAdSetDailyMetricManualAction(7, "filter", 41, 11, 1, "x", true);
  assert.equal(error.success, false); assert.doesNotMatch(error.message, /private DB detail/);
});

test("Stage 5 schema delta is exactly two approved manual fields with additive migration only", () => {
  const base = execFileSync("git", ["show", "92690fd15282707f62b7c42e6a43f375f622da2c:prisma/schema.prisma"], { encoding: "utf8" }).replaceAll("\r\n", "\n");
  const current = readFileSync("prisma/schema.prisma", "utf8").replaceAll("\r\n", "\n");
  const block = current.match(/model AdSetDailyMetric \{[^]*?\n\}/)[0];
  assert.match(block, /note\s+String\?\s+@db.Text/); assert.match(block, /completed\s+Boolean\s+@default\(false\)/);
  assert.equal(current.replace(block, block.replace(/^.*(?:note|completed).*\n/gm, "")), base);
  const sql = readFileSync("prisma/migrations/20261228020000_add_adset_manual_fields/migration.sql", "utf8");
  assert.equal((sql.match(/ADD COLUMN/g) ?? []).length, 2);
  assert.match(sql, /ALTER TABLE `AdSetDailyMetric`/);
  assert.doesNotMatch(sql, /\b(?:UPDATE|DELETE|INSERT|DROP|TRUNCATE|CREATE TABLE)\b/i);
});

test("Stage 5 preserves Campaign manual/review, Sync, import, financial and Overview source", () => {
  const base = "92690fd15282707f62b7c42e6a43f375f622da2c";
  for (const path of ["app/shopee/[id]/filter/actions.ts", "components/filter/campaign-daily-table.tsx", "components/filter/campaign-history-modal.tsx", "lib/filter/campaign-review.ts", "lib/filter/metrics.ts", "lib/filter/adset-sync.ts", "lib/filter/meta-sync-batch.ts", "lib/shopee-import/adset-import.ts", "lib/shopee-import/adset-persistence.ts", "lib/shopee-import/adset-ledger.ts", "lib/shopee-import/persistence.ts", "lib/shopee-click-import/persistence.ts", "lib/dashboard"]) {
    assert.equal(execFileSync("git", ["diff", base, "--", path], { encoding: "utf8" }), "", path);
  }
});
