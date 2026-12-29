import assert from "node:assert/strict";
import test from "node:test";
import { domainHarness, loadTs, fixedNow, day } from "./sync-baseline.test.mjs";
import { stateDb } from "./meta-sync-state.test.mjs";
import { adSetDb } from "./testing/adset-db.mjs";

export function batchHarness(options = {}) {
  const h = domainHarness(options), state = stateDb(h.wls), hierarchy = adSetDb();
  const db = Object.assign(state.db, hierarchy.db, { shopeeAccount: h.db.shopeeAccount, metaAccount: h.db.metaAccount, campaign: h.db.campaign, campaignDailyMetric: h.db.campaignDailyMetric, metaAccountDailySpend: h.db.metaAccountDailySpend, campaignDailyBudgetSnapshot: h.db.campaignDailyBudgetSnapshot, $executeRaw: h.db.$executeRaw });
  db.adSet.findMany = async args => [...hierarchy.sets.values()].filter(s => (!args.where.metaAdSetId || args.where.metaAdSetId.in.includes(s.metaAdSetId)) && [...h.campaigns.values()].some(c => c.id === s.campaignId && c.metaAccountId === args.where.campaign.metaAccountId)).map(s => ({ ...s, campaign: { metaCampaignId: [...h.campaigns.values()].find(c => c.id === s.campaignId).metaCampaignId } }));
  db.campaign.findUnique = async ({ where }) => [...h.campaigns.values()].find(c => c.metaCampaignId === where.metaCampaignId) ?? null;
  db.campaign.findMany = async ({ where }) => [...h.campaigns.values()].filter(c => (where.metaAccountId === undefined || c.metaAccountId === where.metaAccountId) && (!where.metaCampaignId || where.metaCampaignId.in.includes(c.metaCampaignId)));
  const oldUpsert = db.campaign.upsert;
  db.campaign.upsert = async args => { const old = h.campaigns.get(args.where.metaCampaignId); return old && !Object.keys(args.update).length ? old : oldUpsert(args); };
  const stateTransaction = db.$transaction;
  db.$transaction = async (fn, ...args) => {
    const before = new Map([...h.campaigns].map(([key, row]) => [key, { ...row }]));
    try { return await hierarchy.transaction(() => stateTransaction(fn, ...args)); }
    catch (error) { h.campaigns.clear(); for (const [key, row] of before) h.campaigns.set(key, row); throw error; }
  };
  let mode = options.mode, gate, fetches = 0, now = fixedNow;
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return Date.parse(now); } }
  class Client extends h.Client {
    usage=0;
    restoreSyncUsagePercent(value) { this.usage=value; }
    getSyncUsagePercent() { return this.usage; }
    async waitBetweenAccounts() { h.events.push({ name: "wait", usage: this.usage }); }
    async getSyncAccountStatus(id) { if (mode === "statusGate") await gate; if (mode === "reactivated") { h.events.push({ name: "status", id }); return 1; } return super.getAdAccountStatus(id); }
    async getSyncAdSetMetadata(id, opts) {
      h.events.push({ name: "recoverAdSet", id, deadline: opts.deadline });
      if (mode === "recoveryGate") await gate;
      if (mode === "recoveryRate") throw new h.MetaApiError("limit", 17);
      if (mode === "recoveryTimeout") throw new Pause("REQUEST_TIMEOUT");
      if (!mode?.startsWith("recovery")) throw new h.MetaApiError("denied", 200);
      return { id: mode === "recoveryWrongId" ? "999" : id, account_id: mode === "recoveryWrongAccount" ? "999" : "100", campaign_id: mode === "recoveryWrongParent" ? "wrong" : options.recoverySets?.find(row => row.id === id)?.campaignId ?? (options.missingParent ? "archived-parent" : "meta-100"), name: "Recovered", status: "ARCHIVED", effective_status: "ARCHIVED", ...(mode === "recoveryNoDates" ? {} : { created_time: (options.recoveryMetadataDate ?? "2026-11-01")+"T00:00:00Z" }) };
    }
    async getSyncCampaignMetadata(id, opts) {
      h.events.push({ name: "recoverCampaign", id, deadline: opts.deadline });
      if (mode === "recoveryParentGate") await gate;
      if (mode === "recoveryParentRate") throw new h.MetaApiError("limit", 17);
      if (mode === "recoveryParentTimeout") throw new Pause("REQUEST_TIMEOUT");
      if (mode === "recoveryParentDenied") throw Object.assign(new h.MetaApiError("secret response text", 100), { subcode: 33 });
      return { id: mode === "recoveryParentWrongId" ? "wrong" : id, account_id: mode === "recoveryParentWrongAccount" ? "999" : "100", name: mode === "recoveryParentMalformed" ? null : "Archived Campaign", status: "ARCHIVED", effective_status: "ARCHIVED", start_time: "2026-11-01T00:00:00Z" };
    }
    async getSyncMetadataBatch(kind, ids, opts) {
      h.events.push({ name: "metadataBatch", kind, ids: [...ids] });
      const result = {};
      for (const id of ids) result[id] = kind === "adSets" ? await this.getSyncAdSetMetadata(id, opts) : await this.getSyncCampaignMetadata(id, opts);
      if (options.metadataNode) for (const id of ids) result[id] = options.metadataNode(kind, id, result[id]);
      return result;
    }
    async getSyncPage(kind,id,range,opts) {
      fetches++;
      if (mode === "highUsage") this.usage=95;
      if (mode === "limit") throw new h.MetaApiError("limit",17);
      if (mode === "deny") throw new h.MetaApiError("denied",200);
      if (mode === "deadline") throw new Pause("DEADLINE");
      if (options.hierarchy && ["adSets", "ads", "adSetInsights"].includes(kind)) {
        h.events.push({ name: kind, id, range, after: opts.after });
        if (kind === "adSets") {
          const data = [{ id: "set-"+id+"-1", campaign_id: "meta-"+id, name: mode === "renamed" ? "Renamed" : "Set 1", start_time: (options.hierarchyStartDate ?? "2026-11-01")+"T00:00:00Z" }, { id: "set-"+id+"-2", campaign_id: "meta-"+id, name: "Set 2", start_time: (options.hierarchyStartDate ?? "2026-11-01")+"T00:00:00Z" }];
          if (mode === "missingDates") delete data[0].start_time;
          return mode === "hierarchyPages" ? { data: [data[opts.after ? 1 : 0]], ...(opts.after ? {} : { after: "metadata2" }) } : { data };
        }
        if (mode === "hierarchyGate" && kind === "adSetInsights") await gate;
        if (mode === "hierarchyLimit") throw new h.MetaApiError("limit", 17);
        if (mode === "hierarchyDeny") throw new h.MetaApiError("denied", 200);
        if (kind === "ads") return { data: [{ id: "ad-"+id+"-"+(opts.after ? 2 : 1), campaign_id: "meta-"+id, adset_id: "set-"+id+"-1", name: "Ad" }], ...(opts.after ? {} : { after: "ads2" }) };
        if (options.recoverySets && kind === "adSetInsights" && opts.after) {
          const offset = opts.after === "sets2" ? 0 : Number(opts.after.slice(9)), size = options.insightPageSize ?? 100;
          const data = options.recoverySets.slice(offset, offset+size).map(row => ({ campaign_id: row.campaignId, adset_id: row.id, date_start: range.until, date_stop: range.until, spend: "7", inline_link_clicks: "1" }));
          return { data, ...(offset+size < options.recoverySets.length ? { after: "archived-"+(offset+size) } : {}) };
        }
        const adset_id = (mode === "unknownAdSet" || mode?.startsWith("recovery")) && id === "100" && opts.after ? (mode === "unknownAdSet" ? "unknown-100" : "120251327431920220") : "set-"+id+"-"+(opts.after ? 2 : 1);
        return { data: [{ campaign_id: options.missingParent && adset_id === "120251327431920220" ? "archived-parent" : "meta-"+id, adset_id, date_start: range.until, date_stop: range.until, spend: opts.after ? "7" : "5", inline_link_clicks: "1" }], ...(opts.after ? {} : { after: "sets2" }) };
      }
      if (kind === "ads" || kind === "adSetInsights") { h.events.push({ name: kind, id, range }); return { data: [] }; }
      if (mode === "many" && (kind === "campaigns" || kind === "insights")) {
        const start = Number(opts.after ?? 0), end = Math.min(start+100,300);
        h.events.push({ name: kind, id, range });
        const data = Array.from({ length: end-start },(_,i) => kind === "campaigns" ? { id: id+"-many-"+(start+i), name: "Campaign "+(start+i), start_time: "2026-03-03T00:00:00Z", daily_budget: "500000", status: "ACTIVE", effective_status: "ACTIVE" } : { campaign_id: id+"-many-"+(start+i), date_start: range.until, date_stop: range.until, spend: "3", inline_link_clicks: "1", cost_per_inline_link_click: "3" });
        return { data, ...(end<300 ? { after: String(end) } : {}) };
      }
      if (mode === "pages" && kind === "insights") return opts.after ? { data: await super.getCampaignInsights(id,range) } : { data: await super.getCampaignInsights(id,range), after: "page2" };
      if (mode === "late" && kind === "insights") return { data: [...await super.getCampaignInsights(id,range),{ campaign_id: "late", date_start: range.until, date_stop: range.until, spend: "99" }] };
      return { data: kind === "campaigns" ? await super.getCampaigns(id) : kind === "adSets" ? await super.getAdSets(id) : kind === "spend" ? await super.getAccountDailySpend(id,range) : await super.getCampaignInsights(id,range) };
    }
  }
  class Pause extends Error { constructor(reason) { super(reason); this.reason = reason; } }
  const stubs = { ...h.stubs, __date: Clock, "@/lib/prisma": { prisma: db }, "@/lib/meta/client": { MetaGraphClient: Client, MetaApiError: h.MetaApiError, MetaSyncPauseError: Pause } };
  const fresh = () => loadTs("lib/filter/meta-sync-batch.ts",stubs);
  const step = () => fresh().runMetaSyncBatch({ shopeeAccountId: 7, owner: "owner-" + Math.random(), now: new Date(now) });
  return { ...h,...state, hierarchy, db, step, fetches: () => fetches, setNow: value => { now=value; }, setMode: value => { mode = value; }, setGate: value => { gate = value; } };
}

async function finish(h,max=5000) {
  let result;
  for (let i=0;i<max;i++) { result = await h.step(); if (!result.shouldContinue) return result; }
  throw new Error("unbounded work loop");
}

test("unknown Ad Set spend on a later insight page records incomplete hierarchy and cannot finish COMPLETE", async () => {
  const h = batchHarness({ hierarchy: true, mode: "unknownAdSet", count: 2 });
  while (![...h.progress.values()].some(p => p.position === 0 && p.phase === "ADSET_INSIGHTS" && p.cursor.after === "sets2")) await h.step();
  const storedPlan = structuredClone([...h.progress.values()].find(p => p.position === 0).cursor.adSetHistory);
  assert.equal(storedPlan.adSets.length, 2);
  h.hierarchy.metrics.set("2:2026-11-06", { adSetId: 2, date: day("2026-11-06"), spend: "77", commission: "9" });
  assert.equal(h.hierarchy.coverages.size, 0);
  const result = await finish(h);
  assert.equal(result.progress.status, "PARTIAL");
  assert.equal(result.progress.summary.wlFailed, 1); assert.equal(result.progress.summary.wlSucceeded, 1);
  const failed = [...h.progress.values()].find(p => p.position === 0);
  assert.equal(failed.status, "FAILED");
  assert.match(failed.error, /hierarki Ad Set belum lengkap/i); assert.match(failed.error, /unknown-100/);
  assert.equal(h.hierarchy.metrics.get("1:2026-11-06").spend, "5", "earlier successful page remains stored");
  assert.equal(h.hierarchy.metrics.get("2:2026-11-06").spend, "77");
  assert.equal(h.hierarchy.metrics.get("2:2026-11-06").commission, "9");
  assert.equal(h.hierarchy.sets.get("set-100-1").historySyncedThrough, null);
  assert.equal([...h.hierarchy.coverages.values()].some(r => [1, 2].includes(r.adSetId)), false);
  assert.equal(h.hierarchy.sets.has("unknown-100"), false);
  assert.equal(h.events.filter(e => e.name === "adSets" && e.id === "100").length, 1, "no mid-run metadata refresh or scope expansion");
  assert.equal(storedPlan.adSets.length, 2);
  assert.equal(h.campaigns.get("meta-100").historySyncedThrough.toISOString().slice(0,10), "2026-11-06");
});

test("missing Ad Set start/creation dates report PARTIAL without coverage, checkpoint or historical data loss", async () => {
  const h = batchHarness({ hierarchy: true, mode: "missingDates" });
  while ([...h.progress.values()][0]?.cursor.hierarchy?.step !== "PLAN") await h.step();
  h.hierarchy.metrics.set("1:2026-10-01", { adSetId: 1, date: day("2026-10-01"), spend: "99", commission: "5" });
  await h.step();
  // A durable cursor produced before the explicit missing-date field must also fail visibly.
  delete [...h.progress.values()][0].cursor.adSetHistory.missingStartAdSetIds;
  const result = await finish(h);
  assert.equal(result.progress.status, "PARTIAL");
  assert.equal(result.progress.summary.wlFailed, 1);
  assert.match(result.progress.summary.failedWlNames[0], /tanggal awal/i);
  assert.match([...h.progress.values()][0].error, /tanggal awal/i);
  assert.equal(h.hierarchy.sets.get("set-100-1").historySyncedThrough, null);
  assert.equal([...h.hierarchy.coverages.values()].some(r => r.adSetId === 1), false);
  assert.equal(h.hierarchy.metrics.get("1:2026-10-01").spend, "99");
  assert.equal(h.hierarchy.sets.get("set-100-2").historySyncedThrough.toISOString().slice(0,10), "2026-11-06");
  assert.equal(h.campaigns.get("meta-100").historySyncedThrough.toISOString().slice(0,10), "2026-11-06");
  h.setMode(null);
  assert.equal((await finish(h)).progress.status, "COMPLETE", "a later valid metadata snapshot recovers initial history");
  assert.equal(h.hierarchy.metrics.get("1:2026-10-01").commission, "5");
});

test("hierarchy reuses Ad Set metadata, resumes Ads/insight pages and keeps Campaign financials unchanged", async () => {
  const h = batchHarness({ hierarchy: true });
  const result = await finish(h);
  assert.equal(result.progress.status, "COMPLETE");
  assert.equal(h.hierarchy.sets.size, 2); assert.equal(h.hierarchy.ads.size, 2); assert.equal(h.hierarchy.metrics.size, 2);
  assert.equal(h.hierarchy.coverages.size, 2);
  assert.equal(h.events.filter(e => e.name === "adSets").length, 1, "reuse original metadata read");
  assert.deepEqual(h.events.filter(e => e.name === "ads").map(e => e.after), [undefined, "ads2"]);
  assert.deepEqual(h.events.filter(e => e.name === "adSetInsights").map(e => e.after), [undefined, "sets2"]);
  assert.equal(h.metrics.get("1:2026-11-06").spend, "30.00");
  assert.equal(h.spends.get("1:2026-11-06").spend.toString(), "12");
  h.setMode("renamed"); await finish(h);
  assert.equal(h.hierarchy.sets.size, 2); assert.equal(h.hierarchy.sets.get("set-100-1").name, "Renamed");
  assert.equal(h.hierarchy.ads.size, 2); assert.equal(h.hierarchy.metrics.size, 2);
  assert.equal(h.hierarchy.coverages.size, 4, "initial history and D-3 refresh are distinct covered ranges");
  await finish(h); assert.equal(h.hierarchy.coverages.size, 4, "repeating the same range upserts coverage");
});

test("partial Ad Set insight pages and rate limit do not publish coverage or advance independent checkpoint", async () => {
  const h = batchHarness({ hierarchy: true });
  for (let i = 0; i < 50; i++) {
    await h.step(); const p = [...h.progress.values()][0];
    if (p.phase === "ADSET_INSIGHTS" && p.cursor.after === "sets2") break;
  }
  assert.equal(h.hierarchy.metrics.size, 1); assert.equal(h.hierarchy.coverages.size, 0);
  assert.equal(h.campaigns.get("meta-100").historySyncedThrough.toISOString().slice(0,10), "2026-11-06");
  assert.equal(h.hierarchy.sets.get("set-100-1").historySyncedThrough, null);
  h.setMode("hierarchyLimit"); const paused = await h.step();
  assert.equal(paused.progress.status, "PAUSED_RATE_LIMIT");
  assert.equal([...h.progress.values()][0].cursor.after, "sets2");
  assert.equal(h.hierarchy.coverages.size, 0);
  h.setMode("hierarchyDeny"); const failed = await h.step();
  assert.equal(failed.progress.status, "PARTIAL"); assert.equal(h.hierarchy.metrics.size, 1); assert.equal(h.hierarchy.coverages.size, 0);
  h.setMode(null); await finish(h);
  assert.equal(h.hierarchy.metrics.size, 2); assert.equal(h.hierarchy.coverages.size, 2);
});

test("Ad Set metadata pagination is reused once; old Campaign cursors rediscover hierarchy without replaying Campaign", async () => {
  const h = batchHarness({ hierarchy: true, mode: "hierarchyPages" });
  assert.equal((await finish(h)).progress.status, "COMPLETE");
  assert.deepEqual(h.events.filter(e => e.name === "adSets").map(e => e.after), [undefined, "metadata2"]);
  assert.equal(h.hierarchy.sets.size, 2);
  const legacy = batchHarness({ hierarchy: true });
  while ([...legacy.progress.values()][0]?.phase !== "CAMPAIGN_INSIGHTS") await legacy.step();
  delete [...legacy.progress.values()][0].cursor.hierarchy;
  legacy.events.length = 0;
  assert.equal((await finish(legacy)).progress.status, "COMPLETE");
  assert.equal(legacy.events.filter(e => e.name === "campaigns").length, 0);
  assert.equal(legacy.events.filter(e => e.name === "adSets").length, 1);
  assert.equal(legacy.hierarchy.sets.size, 2);
});

test("Ad Set insight writes are fenced against a stale owner and finalization retries only DB work", async () => {
  const h = batchHarness({ hierarchy: true });
  while ([...h.progress.values()][0]?.phase !== "ADSET_INSIGHTS") await h.step();
  let release;
  h.setGate(new Promise(resolve => { release = resolve; })); h.setMode("hierarchyGate");
  const pending = h.step(); await new Promise(resolve => setTimeout(resolve, 30));
  const run = [...h.runs.values()][0]; run.generation++; run.leaseOwner = "replacement";
  release(); await assert.rejects(pending);
  assert.equal(h.hierarchy.metrics.size, 0); assert.equal(h.hierarchy.coverages.size, 0);
  assert.equal([...h.progress.values()][0].cursor.after, undefined);

  const retry = batchHarness({ hierarchy: true });
  while (![...retry.progress.values()][0]?.cursor.adSetFinalizing) await retry.step();
  assert.equal(retry.hierarchy.coverages.size, 0);
  const update = retry.db.adSet.updateMany; let injected = false;
  retry.db.adSet.updateMany = async args => {
    if (!injected) { injected = true; throw Object.assign(new Error("deadlock"), { code: "P2034" }); }
    return update(args);
  };
  const before = retry.fetches(); await retry.step();
  assert.equal(retry.fetches(), before); assert.equal(retry.hierarchy.coverages.size, 2);
  assert.equal(retry.hierarchy.sets.get("set-100-1").historySyncedThrough.toISOString().slice(0,10), "2026-11-06");
});

test("coverage finalization for 120 Ad Sets uses bounded DB-only units after the final provider page", async () => {
  const h = batchHarness({ hierarchy: true });
  while ([...h.progress.values()][0]?.cursor.hierarchy?.step !== "PLAN") await h.step();
  for (let id = 3; id <= 120; id++) h.hierarchy.sets.set("set-100-"+id, {
    id, metaAdSetId: "set-100-"+id, campaignId: 1, name: "Set "+id,
    startTime: day("2026-11-01"), historySyncedThrough: null,
  });
  while (![...h.progress.values()][0]?.cursor.adSetFinalizing) await h.step();
  const before = h.fetches();
  assert.equal(h.hierarchy.coverages.size, 0);
  await h.step(); assert.equal(h.hierarchy.coverages.size, 50);
  assert.equal(h.hierarchy.sets.get("set-100-51").historySyncedThrough, null);
  await h.step(); assert.equal(h.hierarchy.coverages.size, 100);
  await h.step(); assert.equal(h.hierarchy.coverages.size, 120);
  assert.equal(h.fetches(), before);
  assert.equal(h.hierarchy.sets.get("set-100-120").historySyncedThrough.toISOString().slice(0,10), "2026-11-06");
});
for (const storedStatus of ["ACTIVE", "INACTIVE", "UNAVAILABLE"]) {
  test(`undefined account status preserves stored ${storedStatus} and continues campaign discovery`, async t => {
    const h = batchHarness();
    h.wls[0].status = storedStatus;
    t.mock.method(h.Client.prototype,"getAdAccountStatus",async () => undefined);
    await h.step();
    assert.equal(h.wls[0].status,storedStatus);
    assert.equal(h.events.filter(event => event.name === "wl.update").length,0);
    assert.equal([...h.progress.values()][0].phase,"METADATA");
    await h.step();
    assert.equal(h.events.filter(event => event.name === "campaigns").length,1);
    assert.equal(h.wls[0].status,storedStatus);
  });
}

test("61 WL run through bounded calls, durable resume after every phase, final summary and idempotence", async () => {
  const h = batchHarness({ count: 61 }); let calls = 0, result;
  do {
    const before = h.events.filter(e => ["status","campaigns","adSets","spend","insights"].includes(e.name)).length;
    result = await h.step(); calls++;
    const after = h.events.filter(e => ["status","campaigns","adSets","spend","insights"].includes(e.name)).length;
    assert(after-before <= 1,"one provider page/status per call");
  } while (result.shouldContinue && calls < 1000);
  assert.equal(result.progress.status,"COMPLETE"); assert.equal(result.progress.summary.wlSucceeded,61); assert(calls>61 && calls<1000);
  assert.equal(h.metrics.size,122); assert.equal(h.spends.size,61);
  Object.assign(h.metrics.get("1:2026-11-06"),{ note: "same-day manual", completed: true, commission: "321", shopeeClicks: 11 });
  await finish(h); assert.equal(h.metrics.size,122); assert.equal(h.spends.size,61);
  assert.equal(h.metrics.get("1:2026-11-05").note,"manual"); assert.equal(h.metrics.get("1:2026-11-05").completed,true);
  assert.equal(h.metrics.get("1:2026-11-06").note,"same-day manual"); assert.equal(h.metrics.get("1:2026-11-06").completed,true);
  assert.equal(h.metrics.get("1:2026-11-06").commission,"321"); assert.equal(h.metrics.get("1:2026-11-06").shopeeClicks,11);
});
test("small ACTIVE final domain results and GET order equal baseline except intentional D-3 ranges", async () => {
  for (const adSetBudget of [false,true]) {
    const baseline = domainHarness({ adSetBudget }); const before = await baseline.load("lib/filter/sync.ts",true).syncFilter(7);
    const h = batchHarness({ adSetBudget }); const after = (await finish(h)).progress.summary;
    assert.deepEqual(after,before);
    const stringify = map => JSON.stringify([...map]);
    assert.equal(stringify(h.metrics),stringify(baseline.metrics)); assert.equal(stringify(h.spends),stringify(baseline.spends)); assert.equal(stringify(h.snapshots),stringify(baseline.snapshots));
    const providerEvents = events => events.filter(e => ["status","campaigns","adSets","spend","insights"].includes(e.name));
    const withoutRange = events => events.map(event => event.range ? { ...event, range: undefined } : event);
    assert.deepEqual(withoutRange(providerEvents(h.events)),withoutRange(providerEvents(baseline.events)));
    for (const event of providerEvents(h.events).filter(event => event.range)) assert.deepEqual(event.range,{ since: "2026-11-03", until: "2026-11-06" });
  }
});

test("new campaign delivery waits for final insight page without extra Meta requests", async () => {
  const h = batchHarness({ mode: "pages", start: "2026-11-05" });
  h.campaigns.clear(); h.metrics.clear();
  let bulk = 0;
  const execute = h.db.$executeRaw;
  h.db.$executeRaw = async query => { bulk++; return execute(query); };
  for (let i=0; i<20 && [...h.progress.values()][0]?.phase !== "CAMPAIGN_INSIGHTS"; i++) await h.step();
  const campaign = h.campaigns.get("meta-100");
  assert.equal(campaign.firstDeliveryEligible,true);
  const before = h.fetches();
  await h.step();
  assert.equal(campaign.firstDeliveryDate,undefined);
  assert.equal(bulk,0);
  await h.step();
  assert.equal(campaign.firstDeliveryDate.toISOString(),"2026-11-06T00:00:00.000Z");
  assert.equal(bulk,1); assert.equal(h.fetches()-before,2);
});
test("March history, INACTIVE cap, UNAVAILABLE and reactivation retain baseline boundaries", async () => {
  const h = batchHarness({ inactive: true, checkpoint: null }); const result = await finish(h);
  assert.equal(result.progress.summary.wlSkipped,1); assert.equal(h.wls[0].status,"INACTIVE"); assert.equal(h.snapshots.size,0);
  const ranges = h.events.filter(e => e.name === "insights").map(e => e.range); assert.equal(ranges.length,9); assert.equal(ranges[0].since,"2026-03-03"); assert.equal(ranges.at(-1).until,"2026-11-05");
  for (const unavailable of [10,100,200]) {
    const denied = batchHarness({ unavailable }); const end = await finish(denied); assert.equal(end.progress.summary.wlSkipped,1); assert.equal(denied.wls[0].status,"UNAVAILABLE"); assert.equal(denied.fetches(),0);
  }
});
test("two callers issue one status request; live lease blocks expiry reclaim and stale generation writes", async () => {
  const h = batchHarness({ mode: "statusGate" }); let release;
  h.setGate(new Promise(resolve => { release = resolve; }));
  const first = h.step(); await new Promise(resolve => setTimeout(resolve,100));
  const second = await h.step(); assert.equal(second.blocked,true);
  const run = [...h.runs.values()][0]; assert.equal(run.leaseOwner !== null,true);
  release(); await first; assert.equal(run.leaseOwner,null);
});
test("code 17 pauses without advancing WL, final rejection yields PARTIAL and later run retries", async () => {
  const h = batchHarness({ count: 2 }); await h.step(); h.setMode("limit");
  const paused = await h.step(); assert.equal(paused.paused,true); assert.equal(paused.progress.status,"PAUSED_RATE_LIMIT"); assert.equal(h.events.filter(e => e.name === "status").length,1);
  h.setMode("deny"); await h.step(); h.setMode(null);
  const partial = await finish(h); assert.equal(partial.progress.status,"PARTIAL"); assert.equal(partial.progress.summary.wlFailed,1); assert.equal(partial.progress.summary.wlSucceeded,1);
  assert.equal((await finish(h)).progress.status,"COMPLETE");
});
test("page cursor commits without date checkpoint; replay is idempotent and last page advances", async () => {
  const h = batchHarness({ mode: "pages", checkpoint: "2026-11-04" });
  for (let i=0;i<20;i++) {
    await h.step(); const p = [...h.progress.values()][0];
    if (p.phase === "CAMPAIGN_INSIGHTS" && p.cursor.after === "page2") break;
  }
  assert.equal(h.campaigns.get("meta-100").historySyncedThrough.toISOString().slice(0,10),"2026-11-04");
  const size = h.metrics.size; const p = [...h.progress.values()][0]; p.cursor.after = undefined; p.cursor.seen = [];
  await h.step(); assert.equal(h.metrics.size,size); await h.step(); assert.equal(h.metrics.size,size);
  assert.equal(h.campaigns.get("meta-100").historySyncedThrough.toISOString().slice(0,10),"2026-11-06");
});
test("expired lease reruns only its unfinished unit; midnight resume keeps fixed target", async () => {
  const h = batchHarness(); await h.step();
  const run = [...h.runs.values()][0]; run.leaseOwner = "crashed"; run.leaseExpiresAt = day("2026-11-05");
  await h.step(); assert.equal([...h.runs.values()][0].targetDate.toISOString().slice(0,10),"2026-11-06");
  assert.equal(run.leaseOwner,null);
});

test("hundreds of campaigns and March history paginate with bounded metadata groups and late discovery excluded", async () => {
  const h = batchHarness({ mode: "many", checkpoint: null, count: 2 });
  let result, calls=0;
  do {
    const before = h.fetches(), writes = h.events.filter(e => e.name === "campaign.upsert").length;
    result = await h.step(); calls++;
    assert(h.fetches()-before<=1);
    assert(h.events.filter(e => e.name === "campaign.upsert").length-writes<=50);
  } while (result.shouldContinue && calls<150);
  assert.equal(result.progress.status,"COMPLETE"); assert.equal(result.progress.summary.campaignsProcessed,600);
  assert.equal(h.metrics.size,5402); // Two WL × 300 campaigns × 9 dates plus two preserved manual rows.
  assert.equal(h.events.filter(e => e.name === "insights").length,54);
});

test("reactivation uses ACTIVE dates and snapshots on the next run", async () => {
  const h = batchHarness({ inactive: true }); await finish(h); h.setMode("reactivated"); h.events.length=0;
  const result = await finish(h);
  assert.equal(h.wls[0].status,"ACTIVE"); assert.equal(result.progress.summary.wlSucceeded,1);
  assert.equal(h.events.find(e => e.name === "insights").range.until,"2026-11-06"); assert.equal(h.snapshots.size,1);
});

test("P2034 replays only DB unit, never GET or previously counted summary", async () => {
  const h = batchHarness();
  for (let i=0;i<3;i++) await h.step();
  assert.equal([...h.progress.values()][0].cursor.step,"PERSIST");
  const original = h.db.$transaction; let injected=false;
  h.db.$transaction = (fn,...args) => original(async tx => {
    const result = await fn(tx);
    if (!injected) { injected=true; throw Object.assign(new Error("deadlock"),{ code: "P2034" }); }
    return result;
  },...args);
  const fetches = h.fetches(); await h.step();
  assert.equal(h.fetches(),fetches); assert.equal([...h.runs.values()][0].summary.campaignsProcessed,1);
});

test("a late old owner cannot publish or release a replacement generation", async () => {
  const h = batchHarness({ mode: "statusGate" }); let release;
  h.setGate(new Promise(resolve => { release=resolve; }));
  const pending = h.step(); await new Promise(resolve => setTimeout(resolve,100));
  const run = [...h.runs.values()][0]; run.generation++; run.leaseOwner="replacement";
  release(); await assert.rejects(pending);
  assert.equal(run.leaseOwner,"replacement"); assert.equal([...h.progress.values()][0].phase,"STATUS");
});

test("resume on a later day never backdates today's budget into the run target date", async () => {
  const h = batchHarness(); await h.step(); h.setNow("2026-11-07T05:00:00Z");
  await finish(h);
  assert.equal([...h.runs.values()][0].targetDate.toISOString().slice(0,10),"2026-11-06");
  assert.equal(h.snapshots.has("1:2026-11-06"),false); assert.equal(h.snapshots.has("1:2026-11-07"),true);
  assert.equal(h.events.find(e => e.name === "insights").range.until,"2026-11-06");
});
test("metadata observed before midnight is not presented as a current or backdated budget snapshot after resume", async () => {
  const h = batchHarness(); for (let i=0;i<3;i++) await h.step();
  h.setNow("2026-11-07T05:00:00Z"); await finish(h);
  assert.equal(h.snapshots.size,0); assert.equal(h.campaigns.get("meta-100").effectiveDailyBudget.toString(),"500000");
});
test("campaign arriving after the coverage snapshot waits until the next run", async () => {
  const h = batchHarness();
  while ([...h.progress.values()][0]?.phase !== "ACCOUNT_SPEND") await h.step();
  h.campaigns.set("late",{ ...h.campaigns.get("meta-100"), id: 999, metaCampaignId: "late", historySyncedThrough: null });
  h.setMode("late"); await finish(h);
  assert.equal(h.campaigns.get("late").historySyncedThrough,null); assert.equal([...h.metrics.values()].some(row => row.campaignId===999),false);
});

test("usage from a Meta page survives a fresh ADVANCE unit and the following WL", async () => {
  const h = batchHarness({ mode: "highUsage", count: 2 });
  await h.step(); await h.step(); h.setMode(null);
  await finish(h);
  const waits = h.events.filter(e => e.name === "wait"); assert.equal(waits.length,1); assert.equal(waits[0].usage,95);
  assert.equal([...h.runs.values()][0].usagePercent,95);
});

test("omitted historic Ad Set recovery preserves old snapshot until validated replan then completes same run", async () => {
  const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1 });
  while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "REPLAN")) await h.step();
  const oldScope = structuredClone([...h.progress.values()][0].cursor.adSetHistory);
  assert.equal(oldScope.adSets.length, 2);
  assert.equal(h.hierarchy.sets.get("120251327431920220")?.name, "Recovered");
  assert.equal(h.hierarchy.sets.get("120251327431920220").historySyncedThrough, null);
  assert.equal(h.hierarchy.metrics.has("3:2026-11-06"), false);
  assert.equal(h.hierarchy.coverages.size, 0);
  assert.equal(h.events.filter(e => e.name === "recoverAdSet").length, 1);
  const second = await finish(h);
  assert.equal(second.progress.status, "COMPLETE");
  assert.equal(h.runs.size, 1); assert.equal(oldScope.adSets.length, 2);
  assert.equal(h.hierarchy.metrics.get("3:2026-11-06").spend, "7");
  assert.equal(h.events.filter(e => e.name === "recoverAdSet").length, 1);
});

test("recovery refuses wrong ID/account/parent and missing dates never gain complete history", async () => {
  for (const mode of ["recoveryWrongId", "recoveryWrongAccount", "recoveryWrongParent", "recoveryNoDates"]) {
    const h = batchHarness({ hierarchy: true, mode, count: 1 });
    assert.equal((await finish(h)).progress.status, "PARTIAL");
    if (mode !== "recoveryNoDates") assert.equal(h.hierarchy.coverages.size, 0);
    else { const child = h.hierarchy.sets.get("120251327431920220"); assert.equal(child.historySyncedThrough, null); assert(![...h.hierarchy.coverages.values()].some(row => row.adSetId === child.id)); }
    if (mode !== "recoveryNoDates") assert.equal(h.hierarchy.sets.has("120251327431920220"), false);
    else assert.equal((await finish(h)).progress.status, "PARTIAL");
  }
});

test("recovery rate limit and timeout pause without publishing metadata or coverage", async () => {
  for (const mode of ["recoveryRate", "recoveryTimeout"]) {
    const h = batchHarness({ hierarchy: true, mode, count: 1 });
    const result = await finish(h);
    assert.equal(result.paused, true);
    assert.equal(h.hierarchy.sets.has("120251327431920220"), false);
    assert.equal(h.hierarchy.coverages.size, 0);
    assert([...h.progress.values()][0].cursor.after === "sets2");
  }
});

test("a stale recovery owner cannot store metadata or alter immutable history progress", async () => {
  const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1 });
  while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "ADSETS")) await h.step();
  let release; h.setGate(new Promise(resolve => { release = resolve; })); h.setMode("recoveryGate");
  const pending = h.step();
  while (!h.events.some(e => e.name === "recoverAdSet")) await new Promise(resolve => setImmediate(resolve));
  const run = [...h.runs.values()][0]; run.generation++; run.leaseOwner = "replacement";
  release(); await assert.rejects(pending);
  assert.equal(h.hierarchy.sets.has("120251327431920220"), false);
  assert.equal(h.hierarchy.coverages.size, 0);
  assert.equal([...h.progress.values()][0].cursor.after, "sets2");
});

test("recovery metadata rolls back if the fenced progress write fails", async () => {
  const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1 });
  while (![...h.progress.values()].some(p => p.phase === "ADSET_INSIGHTS" && p.cursor.after === "sets2")) await h.step();
  const update = h.db.metaSyncWlProgress.update;
  h.db.metaSyncWlProgress.update = async args => { if (args.data.cursor?.recovery?.stage === "REPLAN") throw Error("save failed"); return update.call(h.db.metaSyncWlProgress, args); };
  assert.equal((await finish(h)).progress.status, "PARTIAL");
  assert.equal(h.hierarchy.sets.has("120251327431920220"), false);
  assert.equal(h.hierarchy.coverages.size, 0);
});

test("missing archived parent and child persist atomically before fresh snapshot completes same run", async () => {
  const h = batchHarness({ hierarchy: true, mode: "recovery", missingParent: true, count: 1 });
  while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "REPLAN")) await h.step();
  const parent = h.campaigns.get("archived-parent"), child = h.hierarchy.sets.get("120251327431920220");
  assert(parent); assert.equal(parent.metaAccountId, h.wls[0].id); assert.equal(parent.metaStatus, "ARCHIVED");
  assert.equal(parent.effectiveDailyBudget, null); assert.equal(parent.budgetSource, "UNRESOLVED");
  assert.equal(child.campaignId, parent.id); assert.equal(child.historySyncedThrough, null);
  assert.equal(h.hierarchy.coverages.size, 0);
  assert.equal(h.events.filter(e => e.name === "recoverCampaign").length, 1);
  assert.equal((await finish(h)).progress.status, "COMPLETE");
  assert.equal(h.events.filter(e => e.name === "recoverCampaign").length, 1);
  assert.equal(h.hierarchy.metrics.get(child.id+":2026-11-06").spend, "7");
});

test("parent recovery rejects wrong identity/account and reports safe stage/code/subcode", async () => {
  for (const mode of ["recoveryParentWrongId", "recoveryParentWrongAccount", "recoveryParentDenied", "recoveryParentMalformed"]) {
    const h = batchHarness({ hierarchy: true, mode, missingParent: true, count: 1 });
    assert.equal((await finish(h)).progress.status, "PARTIAL");
    assert.equal(h.campaigns.has("archived-parent"), false); assert.equal(h.hierarchy.sets.has("120251327431920220"), false);
    const error = [...h.progress.values()][0].error;
    assert.match(error, /PARENT_(IDENTITY|LOOKUP|METADATA)/);
    assert.doesNotMatch(error, /secret response text/);
    if (mode === "recoveryParentDenied") { assert.match(error, /100/); assert.match(error, /33/); }
  }
});

test("parent rate limit or timeout pauses with no parent/child writes and resumes safely", async () => {
  for (const mode of ["recoveryParentRate", "recoveryParentTimeout"]) {
    const h = batchHarness({ hierarchy: true, mode, missingParent: true, count: 1 });
    assert.equal((await finish(h)).paused, true);
    assert.equal(h.campaigns.has("archived-parent"), false); assert.equal(h.hierarchy.coverages.size, 0);
    h.setMode("recovery"); assert.equal((await finish(h)).progress.status, "COMPLETE");
    assert.equal(h.events.filter(e => e.name === "recoverAdSet").length, 1);
    assert(h.campaigns.has("archived-parent"));
  }
});

test("parent recovery rechecks ownership after HTTP and never reparents a foreign Campaign", async () => {
  const h = batchHarness({ hierarchy: true, mode: "recovery", missingParent: true, count: 1 });
  while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "PARENTS")) await h.step();
  let release; h.setGate(new Promise(resolve => { release = resolve; })); h.setMode("recoveryParentGate");
  const pending = h.step(); while (!h.events.some(e => e.name === "recoverCampaign")) await new Promise(resolve => setImmediate(resolve));
  h.campaigns.set("archived-parent", { id: 999, metaCampaignId: "archived-parent", metaAccountId: 999, name: "foreign" });
  release(); await pending; assert.equal((await finish(h)).progress.status, "PARTIAL");
  assert.equal(h.campaigns.get("archived-parent").metaAccountId, 999); assert.equal(h.campaigns.get("archived-parent").name, "foreign");
  assert.equal(h.hierarchy.sets.has("120251327431920220"), false);
  assert.match([...h.progress.values()][0].error, /PARENT_OWNERSHIP/);
});

test("create-only parent upsert cannot move a competing identity and child failure rolls parent back", async () => {
  for (const collision of [false, true]) {
    const h = batchHarness({ hierarchy: true, mode: "recovery", missingParent: true, count: 1 });
    while (![...h.progress.values()].some(p => p.phase === "ADSET_INSIGHTS" && p.cursor.after === "sets2")) await h.step();
    if (collision) {
      const original = h.db.campaign.upsert;
      h.db.campaign.upsert = async args => {
        if (args.where.metaCampaignId !== "archived-parent") return original(args);
        assert.deepEqual(args.update, {});
        return { id: 999, metaAccountId: 999 };
      };
    } else {
      const original = h.db.adSet.upsert;
      h.db.adSet.upsert = async args => { if (args.where.metaAdSetId === "120251327431920220") throw Error("secret DB detail"); return original(args); };
    }
    assert.equal((await finish(h)).progress.status, "PARTIAL");
    assert.equal(h.campaigns.has("archived-parent"), false); assert.equal(h.hierarchy.sets.has("120251327431920220"), false);
    assert.equal(h.hierarchy.coverages.size, 0);
    const error = [...h.progress.values()][0].error;
    assert.match(error, collision ? /PARENT_OWNERSHIP/ : /ADSET_PERSISTENCE/); assert.doesNotMatch(error, /secret DB detail/);
  }
});

test("existing scoped parent needs no Campaign GET and parent recovery remains fenced", async () => {
  const existing = batchHarness({ hierarchy: true, mode: "recovery", count: 1 });
  assert.equal((await finish(existing)).progress.status, "COMPLETE");
  assert.equal(existing.events.filter(e => e.name === "recoverCampaign").length, 0);
  const h = batchHarness({ hierarchy: true, mode: "recovery", missingParent: true, count: 1 });
  while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "PARENTS")) await h.step();
  let release; h.setGate(new Promise(resolve => { release = resolve; })); h.setMode("recoveryParentGate");
  const pending = h.step(); while (!h.events.some(e => e.name === "recoverCampaign")) await new Promise(resolve => setImmediate(resolve));
  const run = [...h.runs.values()][0]; run.generation++; run.leaseOwner = "replacement";
  release(); await assert.rejects(pending);
  assert.equal(h.campaigns.has("archived-parent"), false); assert.equal(h.hierarchy.coverages.size, 0);
  assert.equal([...h.progress.values()][0].cursor.after, "sets2");
});

test("bounded recovery completes many archived children under one or multiple parents in one run", async () => {
  for (const shared of [false, true]) {
    const recoverySets = Array.from({ length: 23 }, (_, i) => ({ id: String(900000+i), campaignId: shared ? "archived-shared" : "archived-"+(i%3) }));
    const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1, recoverySets });
    const result = await finish(h);
    assert.equal(result.progress.status, "COMPLETE"); assert.equal(h.runs.size, 1);
    assert.equal(h.hierarchy.sets.size, 25);
    const batches = h.events.filter(e => e.name === "metadataBatch");
    assert(batches.every(e => e.ids.length > 0 && e.ids.length <= 10));
    assert.equal(batches.filter(e => e.kind === "adSets").length, 3);
    assert.equal(h.events.filter(e => e.name === "recoverCampaign").length, shared ? 1 : 3);
    for (const row of recoverySets) {
      const stored = h.hierarchy.sets.get(row.id);
      assert.equal(h.hierarchy.metrics.get(stored.id+":2026-11-06").spend, "7");
      assert.equal(stored.historySyncedThrough.toISOString().slice(0,10), "2026-11-06");
    }
  }
});

test("bounded recovery rebuilds new snapshots for later-page discoveries without losing old data", async () => {
  const recoverySets = Array.from({ length: 4 }, (_, i) => ({ id: String(910000+i), campaignId: "archived-shared" }));
  const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1, recoverySets, insightPageSize: 2 });
  while (![...h.progress.values()].some(p => p.phase === "ADSET_INSIGHTS" && p.cursor.after === "sets2")) await h.step();
  const oldScope = structuredClone([...h.progress.values()][0].cursor.adSetHistory);
  h.hierarchy.metrics.set("1:2026-10-01", { adSetId: 1, date: day("2026-10-01"), spend: "99", note: "keep", completed: true, commission: "3" });
  assert.equal((await finish(h)).progress.status, "COMPLETE");
  assert.equal(h.runs.size, 1); assert.equal(oldScope.adSets.length, 2);
  assert.equal(h.hierarchy.metrics.get("1:2026-10-01").note, "keep");
  assert.equal(h.hierarchy.metrics.get("1:2026-10-01").commission, "3");
  assert.equal(h.events.filter(e => e.name === "recoverAdSet").length, 4);
});

test("recovery attempts survive fresh invocations and terminate repeated rate/timeout pauses", async () => {
  for (const mode of ["recoveryRate", "recoveryTimeout", "recoveryParentRate", "recoveryParentTimeout"]) {
    const h = batchHarness({ hierarchy: true, mode, missingParent: true, count: 1 });
    for (let attempt = 1; attempt <= 3; attempt++) {
      assert.equal((await finish(h)).paused, true);
      const cursor = [...h.progress.values()][0].cursor;
      assert.equal(cursor.recovery.attempts, attempt);
      assert.equal(cursor.recoveryBudget.requests, attempt + (mode.includes("Parent") ? 1 : 0));
    }
    const requests = h.events.filter(e => e.name === "metadataBatch").length;
    assert.equal((await finish(h)).progress.status, "PARTIAL");
    assert.equal(h.events.filter(e => e.name === "metadataBatch").length, requests);
    assert.match([...h.progress.values()][0].error, /RECOVERY_LIMIT/);
    assert.equal(h.campaigns.has("archived-parent"), false);
    assert.equal(h.hierarchy.sets.has("120251327431920220"), false);
    assert.equal(h.hierarchy.coverages.size, 0); assert.equal(h.runs.size, 1);
  }
});

test("recovery identity, snapshot-round and total request limits cannot claim complete coverage", async () => {
  for (const limit of ["identities", "rounds", "requests"]) {
    const recoverySets = Array.from({ length: limit === "identities" ? 101 : 11 }, (_, i) => ({ id: String(920000+i), campaignId: "archived-shared" }));
    const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1, recoverySets, insightPageSize: limit === "rounds" ? 1 : 100 });
    if (limit === "requests") {
      while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "ADSETS")) await h.step();
      [...h.progress.values()][0].cursor.recoveryBudget.requests = 40;
    }
    assert.equal((await finish(h)).progress.status, "PARTIAL");
    assert.match([...h.progress.values()][0].error, /RECOVERY_LIMIT/);
    assert.equal(h.hierarchy.coverages.size, 0); assert.equal(h.runs.size, 1);
    assert(h.events.filter(e => e.name === "recoverAdSet").length <= 100);
    if (limit === "rounds") assert.equal(h.events.filter(e => e.name === "recoverAdSet").length, 10);
    if (limit === "requests") assert.equal(h.events.filter(e => e.name === "metadataBatch").length, 0);
  }
});

test("a failed node in a later batch preserves prior metadata and old metrics without false coverage", async () => {
  for (const missing of [false, true]) {
    const recoverySets = Array.from({ length: 12 }, (_, i) => ({ id: String(930000+i), campaignId: "archived-shared" }));
    const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1, recoverySets,
      metadataNode: (kind, id, node) => kind === "adSets" && id === "930010" ? missing ? undefined : { error: { code: 100, error_subcode: 33, message: "secret" } } : node });
    while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "ADSETS")) await h.step();
    h.hierarchy.metrics.set("1:2026-10-01", { spend: "99", note: "keep", completed: true, commission: "3" });
    assert.equal((await finish(h)).progress.status, "PARTIAL");
    assert.equal(h.hierarchy.sets.size, 12); // two known plus ten verified
    assert.equal(h.hierarchy.sets.has("930010"), false);
    assert.equal(h.hierarchy.sets.has("930011"), false);
    assert.equal(h.hierarchy.metrics.get("1:2026-10-01").commission, "3");
    assert.equal(h.hierarchy.coverages.size, 0);
    assert([...h.hierarchy.sets.values()].every(row => row.historySyncedThrough === null));
    const error = [...h.progress.values()][0].error;
    assert.match(error, /930010/); assert.doesNotMatch(error, /secret/);
  }
});

test("fresh recovery snapshot refuses a removed old identity or moved recovered parent", async () => {
  for (const movedParent of [false, true]) {
    const h = batchHarness({ hierarchy: true, mode: "recovery", missingParent: true, count: 1 });
    while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "REPLAN")) await h.step();
    const scope = structuredClone([...h.progress.values()][0].cursor.adSetHistory);
    assert.equal(scope.adSets.length, 2);
    if (movedParent) h.campaigns.get("archived-parent").metaAccountId = 999;
    else h.hierarchy.sets.delete("set-100-1");
    assert.equal((await finish(h)).progress.status, "PARTIAL");
    assert.match([...h.progress.values()][0].error, /RECOVERY_SNAPSHOT/);
    assert.equal(h.hierarchy.coverages.size, 0);
    assert.equal(h.hierarchy.sets.get("120251327431920220").historySyncedThrough, null);
  }
});

test("recovery persistence retries only DB work and replay preserves unique daily rows", async () => {
  const h = batchHarness({ hierarchy: true, mode: "recovery", missingParent: true, count: 1 });
  while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "PERSIST")) await h.step();
  const original = h.db.adSet.upsert; let conflict = true;
  h.db.adSet.upsert = async args => { if (conflict) { conflict = false; throw Object.assign(Error("retry"), { code: "P2034" }); } return original(args); };
  assert.equal((await finish(h)).progress.status, "COMPLETE");
  assert.equal(h.events.filter(e => e.name === "recoverAdSet").length, 1);
  assert.equal(h.events.filter(e => e.name === "recoverCampaign").length, 1);
  const keys = [...h.hierarchy.metrics.keys()], size = keys.length;
  assert.equal((await finish(h)).progress.status, "COMPLETE");
  assert.equal(h.hierarchy.metrics.size, size);
  assert.deepEqual([...h.hierarchy.metrics.keys()], keys);
});

test("recovery must replay observed history before metadata start, including earlier months and future metadata", async () => {
  for (const [hierarchyStartDate, recoveryMetadataDate, observedDate] of [
    ["2026-10-01", "2026-11-01", "2026-10-31"],
    ["2026-11-01", "2026-11-07", "2026-11-06"],
  ]) {
    const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1, hierarchyStartDate, recoveryMetadataDate });
    while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "REPLAN")) await h.step();
    const child = h.hierarchy.sets.get("120251327431920220");
    // A stored checkpoint does not prove coverage before the newly observed date.
    child.historySyncedThrough = day("2026-11-06");
    await h.step();
    const plan = [...h.progress.values()][0].cursor.adSetHistory;
    assert(plan.ranges.some(range => range.adSetIds.includes(child.id) && range.since <= observedDate && range.until >= observedDate), "replan omitted observed insight date");
    assert.equal(plan.adSets.find(row => row.id === child.id).startDate, recoveryMetadataDate);
    assert.equal((await finish(h)).progress.status, "COMPLETE");
    assert.equal(h.hierarchy.metrics.get(child.id+":"+observedDate)?.spend, "7");
    assert.equal(h.hierarchy.sets.get(child.metaAdSetId).metaCreatedAt.toISOString().slice(0,10), recoveryMetadataDate);
    assert.equal(h.events.filter(e => e.name === "recoverAdSet").length, 1);
  }
});

test("recovery replay cannot advance checkpoint or coverage after an early-history page fails", async () => {
  const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1, hierarchyStartDate: "2026-10-01", recoveryMetadataDate: "2026-11-01" });
  while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "REPLAN")) await h.step();
  await h.step();
  h.setMode("hierarchyDeny");
  assert.equal((await finish(h)).progress.status, "PARTIAL");
  assert.equal(h.hierarchy.sets.get("120251327431920220").historySyncedThrough, null);
  assert.equal(h.hierarchy.coverages.size, 0);
});

test("an old recovery cursor without query-range evidence fails closed instead of trusting metadata dates", async () => {
  const h = batchHarness({ hierarchy: true, mode: "recovery", count: 1 });
  while (![...h.progress.values()].some(p => p.cursor.recovery?.stage === "REPLAN")) await h.step();
  for (const ref of [...h.progress.values()][0].cursor.recoveryBudget.identities) delete ref.historySince;
  assert.equal((await finish(h)).progress.status, "PARTIAL");
  assert.match([...h.progress.values()][0].error, /RECOVERY_SNAPSHOT/);
  assert.equal(h.hierarchy.coverages.size, 0);
});
