import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { loadTs, day } from "./sync-baseline.test.mjs";
import { adSetDb } from "./testing/adset-db.mjs";

// Removing identity-based upserts, final-page gating, or nullable writes must break these tests.
const api = () => existsSync(new URL("./adset-sync.ts", import.meta.url)) ? loadTs("lib/filter/adset-sync.ts") : {};
const parents = new Map([["c1", 1], ["c2", 2]]);
const metadata = (id, campaign_id = "c1") => ({ id, campaign_id, name: "Set " + id, status: "ACTIVE", effective_status: "ACTIVE", start_time: "2026-11-01T00:00:00Z" });
const observedAt = day("2026-11-06");
const scope = [{ id: 1, metaAdSetId: "s1", metaCampaignId: "c1", startDate: "2026-11-01", historySyncedThrough: null }];
const range = { since: "2026-11-01", until: "2026-11-06", adSetIds: [1] };
const insight = overrides => ({ campaign_id: "c1", adset_id: "s1", date_start: "2026-11-05", date_stop: "2026-11-05", spend: "12.34", inline_link_clicks: "2", cost_per_inline_link_click: "6.17", ...overrides });

test("many Ad Sets and Ads keep Meta IDs across rename and refuse parent changes", async () => {
  const a = api(); assert.equal(typeof a.persistAdSetMetadata, "function");
  const h = adSetDb();
  await a.persistAdSetMetadata(h.db, [metadata("s1"), metadata("s2"), metadata("s3", "c2")], parents, observedAt);
  await a.persistAdSetMetadata(h.db, [{ ...metadata("s1"), name: "Renamed", daily_budget: "0" }], parents, observedAt);
  assert.equal(h.sets.size, 3); assert.equal(h.sets.get("s1").id, 1); assert.equal(h.sets.get("s1").name, "Renamed");
  assert.equal(h.sets.get("s1").dailyBudget, "0");
  const adSets = new Map([...h.sets.values()].map(s => [s.metaAdSetId, { ...s, metaCampaignId: s.campaignId === 1 ? "c1" : "c2" }]));
  const rows = [ ["a1", "s1"], ["a2", "s1"], ["a3", "s2"] ].map(([id,adset_id]) => ({ id, adset_id, campaign_id: "c1", name: id }));
  await a.persistAdMetadata(h.db, rows, adSets, observedAt);
  await a.persistAdMetadata(h.db, [{ ...rows[0], name: "Ad renamed" }], adSets, observedAt);
  assert.equal(h.ads.size, 3); assert.equal(h.ads.get("a1").id, 1); assert.equal(h.ads.get("a2").adSetId, 1);
  await assert.rejects(a.persistAdSetMetadata(h.db, [metadata("s1", "c2")], parents, observedAt));
  await assert.rejects(a.persistAdMetadata(h.db, [{ ...rows[0], campaign_id: "c2" }], adSets, observedAt));
  await assert.rejects(a.persistAdMetadata(h.db, [{ ...rows[0], adset_id: "missing" }], adSets, observedAt));
});

test("Ad Set planning uses its own checkpoint, includes no-budget sets and caps inactive history", () => {
  const a = api(); assert.equal(typeof a.planAdSetHistory, "function");
  const rows = [...scope, { id: 2, metaAdSetId: "s2", metaCampaignId: "c1", startDate: "2026-03-03", historySyncedThrough: "2026-11-05" }, { id: 3, metaAdSetId: "s3", metaCampaignId: "c1", startDate: null, historySyncedThrough: null }];
  const plan = a.planAdSetHistory(rows, "2026-11-06", false);
  assert.deepEqual(plan.missingStartAdSetIds, [3], "missing history boundaries must be explicit, not silently skipped");
  assert.deepEqual(plan.ranges, [{ since: "2026-11-01", until: "2026-11-06", adSetIds: [1, 2] }]);
  assert.equal(a.planAdSetHistory(rows, "2026-11-06", true).ranges[0].until, "2026-11-05");
  assert.deepEqual(a.planAdSetHistory([{ ...scope[0], startDate: "2026-11-07" }], "2026-11-06", false).ranges, []);
});

test("Ads persistence reads only referenced parents and existing Ads once per batch", async () => {
  const a = api(); assert.equal(typeof a.readAdParents, "function");
  const h = adSetDb();
  await a.persistAdSetMetadata(h.db, [metadata("s1"), metadata("s2")], parents, observedAt);
  let parentReads = 0, existingReads = 0;
  h.db.adSet.findMany = async args => {
    parentReads++;
    assert.deepEqual(args.where, { campaign: { metaAccountId: 9 }, metaAdSetId: { in: ["s1"] } });
    assert.deepEqual(Object.keys(args.select).sort(), ["campaign", "id", "metaAdSetId"]);
    return [{ ...h.sets.get("s1"), campaign: { metaCampaignId: "c1" } }];
  };
  h.db.ad.findMany = async args => {
    existingReads++;
    assert.equal(args.where.metaAdId.in.length, 50);
    return [...h.ads.values()];
  };
  h.db.ad.findUnique = async () => { throw new Error("unnecessary per-Ad read"); };
  const rows = Array.from({ length: 50 }, (_, i) => ({ id: "a"+i, name: "Ad "+i, campaign_id: "c1", adset_id: "s1" }));
  const selected = await a.readAdParents(h.db, 9, rows);
  await a.persistAdMetadata(h.db, rows, selected, observedAt);
  assert.equal(parentReads, 1); assert.equal(existingReads, 1); assert.equal(h.ads.size, 50);
  await a.persistAdMetadata(h.db, rows.map(r => ({ ...r, name: "Renamed" })), selected, observedAt);
  assert.equal(existingReads, 2); assert.equal(h.ads.size, 50);
  assert.equal((await a.readAdParents(h.db, 9, [])).size, 0);
  assert.equal(parentReads, 1, "empty batches need no parent query");
});

test("partial pages never advance Ad Set coverage; replay and completed empty range are idempotent", async () => {
  const a = api(); assert.equal(typeof a.persistAdSetInsightPage, "function");
  const h = adSetDb();
  await a.persistAdSetMetadata(h.db, [metadata("s1")], parents, observedAt);
  h.metrics.set("1:2026-11-05", { adSetId: 1, date: day("2026-11-05"), commission: "9.12345", shopeeClicks: 7, note: "keep note", completed: true });
  await a.persistAdSetInsightPage(h.db, scope, range, [insight()], false, observedAt);
  assert.equal(h.coverages.size, 0); assert.equal(h.sets.get("s1").historySyncedThrough, null);
  await a.persistAdSetInsightPage(h.db, scope, range, [insight()], false, observedAt);
  assert.equal(h.metrics.size, 1); assert.equal(h.metrics.get("1:2026-11-05").commission, "9.12345");
  await a.persistAdSetInsightPage(h.db, scope, range, [], true, observedAt);
  await a.persistAdSetInsightPage(h.db, scope, range, [], true, observedAt);
  assert.equal(h.metrics.get("1:2026-11-05").note, "keep note"); assert.equal(h.metrics.get("1:2026-11-05").completed, true);
  assert.equal(h.coverages.size, 1); assert.equal(h.sets.get("s1").historySyncedThrough.toISOString().slice(0,10), "2026-11-06");
});

test("known Ad Sets outside the requested range are skipped without expanding immutable scope", async () => {
  const a = api(), h = adSetDb();
  await a.persistAdSetMetadata(h.db, [metadata("s1"), metadata("s2")], parents, observedAt);
  const knownScope = Object.freeze([...scope, { ...scope[0], id: 2, metaAdSetId: "s2" }].map(s => Object.freeze(s)));
  const before = JSON.stringify(knownScope);
  await a.persistAdSetInsightPage(h.db, knownScope, range, [insight(), insight({ adset_id: "s2", spend: "999" })], true, observedAt);
  assert.equal(h.metrics.size, 1); assert.equal(h.metrics.get("1:2026-11-05").spend, "12.34");
  assert.equal(h.sets.get("s2").historySyncedThrough, null);
  assert.equal(h.coverages.size, 1); assert.equal(JSON.stringify(knownScope), before);
});

test("unknown Ad Set insights fail attribution instead of publishing pagination coverage or erasing old values", async () => {
  const a = api(), h = adSetDb();
  await a.persistAdSetMetadata(h.db, [metadata("s1")], parents, observedAt);
  await a.persistAdSetInsightPage(h.db, scope, range, [insight()], false, observedAt);
  const before = JSON.stringify(scope);
  for (const spend of ["500", "0", undefined]) {
    await assert.rejects(h.transaction(tx => a.persistAdSetInsightPage(tx, scope, range, [insight({ spend: "999" }), insight({ adset_id: "unknown-set", spend })], true, observedAt)),
      error => error.name === "AdSetHierarchyIncompleteError" && /unknown-set/.test(error.message));
    assert.equal(h.metrics.get("1:2026-11-05").spend, "12.34", "failed page must roll back known-row updates too");
    assert.equal(h.coverages.size, 0); assert.equal(h.sets.get("s1").historySyncedThrough, null);
    assert.equal(h.sets.has("unknown-set"), false); assert.equal(JSON.stringify(scope), before);
  }
});

test("missing fields preserve known values, explicit zero persists, invalid range/scope fails atomically", async () => {
  const a = api(); assert.equal(typeof a.persistAdSetInsightPage, "function");
  const h = adSetDb();
  await a.persistAdSetMetadata(h.db, [metadata("s1")], parents, observedAt);
  await a.persistAdSetInsightPage(h.db, scope, range, [insight()], false, observedAt);
  await a.persistAdSetInsightPage(h.db, scope, range, [insight({ spend: undefined, inline_link_clicks: "0", cost_per_inline_link_click: undefined })], false, observedAt);
  assert.equal(h.metrics.get("1:2026-11-05").spend, "12.34"); assert.equal(h.metrics.get("1:2026-11-05").clickFp, 0);
  await a.persistAdSetInsightPage(h.db, scope, range, [insight({ date_start: "2026-11-06", date_stop: "2026-11-06", spend: undefined, inline_link_clicks: undefined, cost_per_inline_link_click: undefined })], false, observedAt);
  assert.equal(h.metrics.get("1:2026-11-06").spend, null);
  await a.persistAdSetInsightPage(h.db, scope, range, [insight({ spend: null, inline_link_clicks: null, cost_per_inline_link_click: null })], false, observedAt);
  assert.equal(h.metrics.get("1:2026-11-05").spend, "12.34");
  assert.equal(h.metrics.get("1:2026-11-05").clickFp, 0);
  for (const bad of [{ campaign_id: "wrong" }, { date_start: "2026-10-31" }, { spend: "NaN" }, { inline_link_clicks: "-1" }]) {
    await assert.rejects(h.transaction(tx => a.persistAdSetInsightPage(tx, scope, range, [insight({ spend: "999" }), insight(bad)], true, observedAt)));
    assert.equal(h.coverages.size, 0); assert.equal(h.metrics.get("1:2026-11-05").spend, "12.34");
  }
  const knownScope = [...scope, { ...scope[0], id: 2, metaAdSetId: "known-outside-range" }];
  await a.persistAdSetInsightPage(h.db, knownScope, range, [insight({ adset_id: "known-outside-range" })], false, observedAt);
  assert.equal(h.metrics.size, 2); assert.equal(h.coverages.size, 0);
});
