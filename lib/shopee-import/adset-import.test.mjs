import assert from "node:assert/strict";
import test from "node:test";
import { day } from "../filter/sync-baseline.test.mjs";
import { importFixture, commissionCsv, clickCsv } from "./testing/adset-import-db.mjs";

const date = "2026-12-01";
async function commitCommission(h, rows, account = 7) {
  const input = { shopeeAccountId: account, originalFilename: "commission.csv", bytes: commissionCsv(rows) };
  const preview = await h.api.previewAdSetCommissions(input, h.db);
  return h.api.importAdSetCommissions({ ...input, confirmation: preview.confirmation }, h.deps);
}
async function commitClicks(h, tags) {
  const input = { shopeeAccountId: 7, originalFilename: "clicks.csv", bytes: clickCsv(tags) };
  const preview = await h.api.previewAdSetClicks(input, h.db);
  return h.api.importAdSetClicks({ ...input, confirmation: preview.confirmation }, h.deps);
}
test("re-import is idempotent, replacement retains sibling totals and commission/clicks never overwrite each other", async () => {
  const h = importFixture();
  await commitCommission(h, [[date, "seta", "1.12345"], [date, "SETB", "2.00001"]]);
  assert.equal(h.state.parents.get(`41:${date}`).commission, "3.12346");
  await commitCommission(h, [[date, "seta", "1.12345"], [date, "SETB", "2.00001"]]);
  assert.equal(h.state.metrics.size, 2); assert.equal(h.state.parents.size, 1);
  await commitClicks(h, ["SETA", "SETA", "SETB"]);
  assert.equal(h.state.parents.get(`41:${date}`).shopeeClicks, 3);
  await commitCommission(h, [[date, "SETA", "5"]]);
  const parent = h.state.parents.get(`41:${date}`);
  assert.equal(parent.commission, "7.00001"); assert.equal(parent.shopeeClicks, 3);
  assert.equal(parent.commissionSource, "ADSET_ROLLUP"); assert.equal(parent.shopeeClicksSource, "ADSET_ROLLUP");
  await commitClicks(h, ["SETB"]); assert.equal(h.state.parents.get(`41:${date}`).shopeeClicks, 3);
  assert.equal(h.state.metrics.get(`11:${date}`).commission, "5.00000");
  assert.equal(h.state.coverage.size, 1);
});

test("legacy zero on another Campaign blocks only that account/date/type and publishes no coverage/history", async () => {
  const h = importFixture();
  h.state.parents.set(`43:${date}`, { campaignId: 43, date: day(date), commission: "0.00000", commissionSource: null, note: "keep", completed: true });
  await assert.rejects(commitCommission(h, [[date, "SETA", "100"]]), e => e.code === "LEGACY_METRIC_CONFLICT");
  assert.equal(h.state.metrics.size, 0); assert.equal(h.state.commissions.length, 0); assert.equal(h.state.coverage.size, 0);
  await commitClicks(h, ["SETA"]);
  assert.equal(h.state.parents.get(`43:${date}`).commission, "0.00000");
  assert.equal(h.state.parents.get(`43:${date}`).note, "keep");
  await commitCommission(h, [[date, "OTHER", "20"]], 8);
  assert.equal(h.state.parents.get(`42:${date}`).commission, "20.00000");
});

test("ambiguous Ad Sets do not allocate to any Campaign, while missing names use existing unmatched preview", async () => {
  const h = importFixture(); h.sets.push({ ...h.sets[0], id: 15, campaignId: 43, metaAdSetId: "m15" });
  const input = { shopeeAccountId: 7, originalFilename: "x.csv", bytes: commissionCsv([[date, "SETA", "2"], [date, "MISSING", "3"]]) };
  const preview = await h.api.previewAdSetCommissions(input, h.db);
  assert.equal(preview.unmatchedCount, 2);
  assert.deepEqual(preview.unmatched.map(r => r.reason).sort(), ["AMBIGUOUS_CAMPAIGN_NAME", "CAMPAIGN_NOT_FOUND"].sort());
  await assert.rejects(h.api.importAdSetCommissions({ ...input, confirmation: preview.confirmation }, h.deps), e => e.code === "AMBIGUOUS_AD_SET");
  assert.equal(h.state.commissions.length, 0); assert.equal(h.state.metrics.size, 0); assert.equal(h.state.coverage.size, 0);
});

test("legacy conflict arriving after Preview aborts final import before any writes", async () => {
  const h = importFixture(); const input = { shopeeAccountId: 7, originalFilename: "x.csv", bytes: commissionCsv([[date, "SETA", "2"]]) };
  const preview = await h.api.previewAdSetCommissions(input, h.db);
  h.state.parents.set(`43:${date}`, { campaignId: 43, date: day(date), commission: "9", commissionSource: "LEGACY" });
  await assert.rejects(h.api.importAdSetCommissions({ ...input, confirmation: preview.confirmation }, h.deps), e => e.code === "LEGACY_METRIC_CONFLICT");
  assert.equal(h.state.metrics.size, 0); assert.equal(h.state.commissions.length, 0);
  assert(!h.events.includes("set-write"));
});

test("rename/parent/identity/account changes invalidate Preview; file changes fail before transaction", async () => {
  for (const mutation of [h => { h.sets[0].name = "RENAMED"; }, h => { h.sets[0].campaignId = 43; }, h => { h.sets[0].metaAdSetId = "replacement"; }, h => { h.sets[0].accountId = 8; }]) {
    const h = importFixture(), input = { shopeeAccountId: 7, originalFilename: "x.csv", bytes: commissionCsv([[date, "SETA", "2"]]) };
    const preview = await h.api.previewAdSetCommissions(input, h.db); mutation(h);
    await assert.rejects(h.api.importAdSetCommissions({ ...input, confirmation: preview.confirmation }, h.deps), e => e.code === "PREVIEW_STALE");
    assert.equal(h.state.metrics.size, 0);
  }
  const h = importFixture(), input = { shopeeAccountId: 7, originalFilename: "x.csv", bytes: commissionCsv([[date, "SETA", "2"]]) };
  const preview = await h.api.previewAdSetCommissions(input, h.db); h.events.length = 0;
  await assert.rejects(h.api.importAdSetCommissions({ ...input, bytes: new TextEncoder().encode("changed"), confirmation: preview.confirmation }, h.deps), e => e.code === "FILE_CHANGED");
  assert(!h.events.includes("tx"));
});

test("transaction rolls back child, parent, history and coverage on a persistence failure", async () => {
  const h = importFixture(); h.setFail("parent");
  await assert.rejects(commitCommission(h, [[date, "SETA", "2"]]), /parent fail/);
  assert.equal(h.state.metrics.size, 0); assert.equal(h.state.parents.size, 0); assert.equal(h.state.commissions.length, 0); assert.equal(h.state.coverage.size, 0);
});

test("blank commission is invalid, blank TagLink publishes no coverage and real source zero stays zero", async () => {
  const h = importFixture();
  await assert.rejects(commitCommission(h, [[date, "SETA", ""]]), /tidak valid/);
  await assert.rejects(commitCommission(h, [[date, "", "99"]]), /TagLink/);
  assert.equal(h.state.commissions.length, 0);
  await commitCommission(h, [[date, "SETA", "0"]]);
  assert.equal(h.state.metrics.get(`11:${date}`).commission, "0.00000");
  assert.equal(h.state.metrics.get(`11:${date}`).shopeeClicks, null);
  assert.equal(h.state.parents.get(`41:${date}`).commission, "0.00000");
});

test("click conflicts and stale confirmations never publish history or allocate metrics", async () => {
  const h = importFixture();
  h.state.parents.set(`43:${date}`, { campaignId: 43, date: day(date), shopeeClicks: 0, shopeeClicksSource: null });
  await assert.rejects(commitClicks(h, ["SETA"]), e => e.code === "LEGACY_METRIC_CONFLICT");
  assert.equal(h.state.clicks.length, 0); assert.equal(h.state.metrics.size, 0);
  await commitCommission(h, [[date, "SETA", "2"]]);
  assert.equal(h.state.parents.get(`43:${date}`).shopeeClicks, 0);
  h.state.parents.delete(`43:${date}`);
  const input = { shopeeAccountId: 7, originalFilename: "clicks.csv", bytes: clickCsv(["SETA"]) };
  const preview = await h.api.previewAdSetClicks(input, h.db);
  h.sets[0].campaignId = 43;
  await assert.rejects(h.api.importAdSetClicks({ ...input, confirmation: preview.confirmation }, h.deps), e => e.code === "PREVIEW_STALE");
  h.sets.push({ ...h.sets[0], id: 50, metaAdSetId: "m50" });
  await assert.rejects(commitClicks(h, ["SETA"]), e => e.code === "AMBIGUOUS_AD_SET");
  assert.equal(h.state.clicks.length, 0);
});

test("same name in another Shopee account is isolated and not an ambiguous match", async () => {
  const h = importFixture(); h.sets[2].name = "SETA";
  await commitCommission(h, [[date, "SETA", "5"]]);
  await commitCommission(h, [[date, "SETA", "9"]], 8);
  assert.equal(h.state.metrics.get(`11:${date}`).commission, "5.00000");
  assert.equal(h.state.metrics.get(`21:${date}`).commission, "9.00000");
  assert.equal(h.state.parents.get(`41:${date}`).commission, "5.00000");
  assert.equal(h.state.parents.get(`42:${date}`).commission, "9.00000");
});

test("transient retry reuses atomic import and does not add to existing parent values", async () => {
  const h = importFixture(), input = { shopeeAccountId: 7, originalFilename: "x.csv", bytes: commissionCsv([[date, "SETA", "-2.12345"]]) };
  const preview = await h.api.previewAdSetCommissions(input, h.db); let attempts = 0;
  const deps = { withTransaction: async work => { if (++attempts < 3) throw Object.assign(Error("deadlock"), { code: "P2034" }); return h.deps.withTransaction(work); } };
  await h.api.importAdSetCommissions({ ...input, confirmation: preview.confirmation }, deps);
  assert.equal(attempts, 3); assert.equal(h.state.parents.get(`41:${date}`).commission, "-2.12345");
  assert.equal(h.state.commissions.length, 1);
});

test("large batches use bounded scope checks/writes and a single parent aggregate", async () => {
  const h = importFixture(); h.sets.splice(0, h.sets.length, ...Array.from({ length: 1001 }, (_, i) => ({ id: i + 1, metaAdSetId: `m${i}`, name: `SET${i}`, campaignId: 41, accountId: 7 })));
  await commitCommission(h, h.sets.map(set => [date, set.name, "0.00001"]));
  assert.equal(h.state.metrics.size, 1001); assert.equal(h.state.parents.get(`41:${date}`).commission, "0.01001");
  assert.equal(h.events.filter(e => e === "set-write").length, 3);
  assert.equal(h.events.filter(e => e === "rollup").length, 1);
  assert.equal(h.events.filter(e => e === "sets").length, 5, "one Preview, one final match and three bounded scope reads");
  assert(h.events.indexOf("lock-account") < h.events.indexOf("lock-wl"));
});

test("existing spend, note, completion and the other source flag survive metric imports", async () => {
  const h = importFixture();
  h.state.parents.set(`41:${date}`, { campaignId: 41, date: day(date), spend: "50.00", clickFp: 123, cpcFp: "0.123456", note: "keep", completed: true, commission: null, commissionSource: null, shopeeClicks: 0, shopeeClicksSource: "ADSET_ROLLUP" });
  await commitCommission(h, [[date, "SETA", "1"]]);
  const parent = h.state.parents.get(`41:${date}`);
  for (const [key, value] of Object.entries({ spend: "50.00", clickFp: 123, cpcFp: "0.123456", note: "keep", completed: true, shopeeClicks: 0, shopeeClicksSource: "ADSET_ROLLUP" })) assert.equal(parent[key], value);
});

for (const metric of ["commission", "shopeeClicks"]) {
  for (const differentCampaign of [false, true]) {
    test(`fresh Preview after TagLink moves A to B must not double count ${metric} (${differentCampaign ? "different" : "same"} Campaign)`, async () => {
      const h = importFixture();
      if (differentCampaign) h.sets[1].campaignId = 43;
      const run = () => metric === "commission"
        ? commitCommission(h, [[date, "SETA", "5"]])
        : commitClicks(h, ["SETA", "SETA", "SETA", "SETA", "SETA"]);
      await run();
      h.sets[0].name = "RENAMED";
      h.sets[1].name = "SETA";
      // A new Preview is intentional. Safe rejection may preserve old attribution.
      const before = {
        metrics: new Map(h.state.metrics), parents: new Map(h.state.parents),
        commissions: [...h.state.commissions], clicks: [...h.state.clicks],
        coverage: new Set(h.state.coverage), attributions: [...h.state.attributions],
      };
      await assert.rejects(run(), error => error.code === "ATTRIBUTION_CONFLICT");
      assert.deepEqual(h.state, before, "conflict must preserve metrics, receipts and coverage");
      const total = map => [...map.values()].reduce((sum, row) => sum + Number(row[metric] ?? 0), 0);
      assert.equal(total(h.state.metrics), 5, "one source must contribute to only one Ad Set");
      assert.equal(total(h.state.parents), 5, "Campaign roll-ups must include the source exactly once");
    });
  }
}

for (const metric of ["commission", "shopeeClicks"]) {
  test(`pre-ledger ${metric} including zero blocks import without receipts or coverage`, async () => {
    const h = importFixture();
    h.state.metrics.set(`12:${date}`, { adSetId: 12, date: day(date), [metric]: 0 });
    const run = () => metric === "commission" ? commitCommission(h, [[date, "SETA", "5"]]) : commitClicks(h, ["SETA"]);
    await assert.rejects(run(), e => e.code === "ATTRIBUTION_CONFLICT");
    assert.equal(h.state.metrics.size, 1); assert.equal(h.state.parents.size, 0);
    assert.equal(h.state.commissions.length + h.state.clicks.length, 0);
    assert.equal(h.state.coverage.size, 0); assert.equal(h.state.attributions.length, 0);
  });
  test(`renamed TagLink cannot replace another source at the same ${metric} destination`, async () => {
    const h = importFixture();
    const run = tag => metric === "commission" ? commitCommission(h, [[date, tag, "5"]]) : commitClicks(h, [tag]);
    await run("SETA"); h.sets[0].name = "RENAMED";
    await assert.rejects(run("RENAMED"), e => e.code === "ATTRIBUTION_CONFLICT");
    assert.equal(h.state.metrics.size, 1); assert.equal(h.state.attributions.length, 1);
    assert.equal(h.state.commissions.length + h.state.clicks.length, 1);
  });
}

test("failed persistence rolls back attribution reservations as well as financial writes", async () => {
  const h = importFixture(); h.setFail("parent");
  await assert.rejects(commitCommission(h, [[date, "SETA", "5"]]), /parent fail/);
  assert.equal(h.state.attributions.length, 0);
  h.setFail(""); await commitCommission(h, [[date, "SETA", "5"]]);
  assert.equal(h.state.attributions.length, 1);
  assert.equal(h.state.parents.get(`41:${date}`).commission, "5.00000");
});

test("fresh Preview cannot move recorded parent or reuse attribution after WL account transfer", async () => {
  for (const transfer of [false, true]) {
    const h = importFixture();
    await commitCommission(h, [[date, "SETA", "5"]]);
    h.sets[0].campaignId = transfer ? 42 : 43;
    if (transfer) h.sets[0].accountId = 8;
    await assert.rejects(commitCommission(h, [[date, "SETA", "5"]], transfer ? 8 : 7), e => e.code === "ATTRIBUTION_CONFLICT");
    assert.equal(h.state.commissions.length, 1); assert.equal(h.state.attributions.length, 1);
    assert.equal(h.state.parents.get(`41:${date}`).commission, "5.00000");
  }
});

test("one conflicting group rejects the whole file including new valid groups", async () => {
  const h = importFixture(); await commitCommission(h, [[date, "SETA", "5"]]);
  h.sets[0].name = "RENAMED"; h.sets[1].name = "SETA";
  await assert.rejects(commitCommission(h, [[date, "SETA", "5"], ["2026-12-02", "SETA", "9"]]), e => e.code === "ATTRIBUTION_CONFLICT");
  assert.equal(h.state.metrics.size, 1); assert.equal(h.state.parents.size, 1);
  assert.equal(h.state.commissions.length, 1); assert.equal(h.state.attributions.length, 1);
  assert.equal(h.state.coverage.size, 1);
});

test("pre-ledger Campaign roll-up without children is not silently adopted", async () => {
  const h = importFixture();
  h.state.parents.set(`43:${date}`, { campaignId: 43, date: day(date), commission: "5", commissionSource: "ADSET_ROLLUP" });
  await assert.rejects(commitCommission(h, [[date, "SETA", "5"]]), e => e.code === "ATTRIBUTION_CONFLICT");
  assert.equal(h.state.commissions.length, 0); assert.equal(h.state.attributions.length, 0);
  assert.equal(h.state.parents.get(`43:${date}`).commission, "5");
});

test("repeated commission and click imports preserve Ad Set Note/Selesai independently", async () => {
  const h = importFixture();
  await commitCommission(h, [[date, "SETA", "5"], [date, "SETB", "2"]]);
  Object.assign(h.state.metrics.get(`11:${date}`), { note: "A note", completed: true });
  Object.assign(h.state.metrics.get(`12:${date}`), { note: "B note", completed: false });
  await commitClicks(h, ["SETA", "SETB"]);
  await commitCommission(h, [[date, "SETA", "9"], [date, "SETB", "3"]]);
  await commitClicks(h, ["SETA", "SETA"]);
  assert.equal(h.state.metrics.get(`11:${date}`).note, "A note");
  assert.equal(h.state.metrics.get(`11:${date}`).completed, true);
  assert.equal(h.state.metrics.get(`12:${date}`).note, "B note");
  assert.equal(h.state.metrics.get(`12:${date}`).completed, false);
});
