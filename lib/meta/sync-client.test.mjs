import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "../filter/sync-baseline.test.mjs";
const config = { apiVersion: "v23.0", accessToken: "fake-token-only" };
const api = () => loadTs("lib/meta/client.ts",{ __date: Date, "@/lib/meta/config": { getMetaConfig: () => config } });
const response = (data,after) => new Response(JSON.stringify({ data, ...(after ? { paging: { cursors: { after } } } : {}) }));

test("legacy methods preserve all-page order, request parameters and default absence of signal", async t => {
  const calls = [];
  t.mock.method(globalThis,"fetch",async (url,options) => { calls.push({ url: new URL(url), options }); return calls.length===1 ? response([{ id: "a" }],"cursor2") : response([{ id: "b" }]); });
  const client = new (api().MetaGraphClient)(config);
  assert.deepEqual(await client.getCampaigns("123"),[{ id: "a" },{ id: "b" }]);
  assert.equal(calls.length,2); assert.equal(calls[0].url.pathname,"/v23.0/act_123/campaigns");
  assert.equal(calls[1].url.searchParams.get("after"),"cursor2"); assert.equal(calls[0].url.searchParams.get("limit"),"100");
  assert.equal(calls[0].options.signal,undefined); assert.equal(calls[0].options.cache,"no-store");
});
test("resumable fetch hangs until abort and actually stops before the deadline", async t => {
  let alive = 0, aborted = false;
  t.mock.method(globalThis,"fetch",(_url,{ signal }) => new Promise((_resolve,reject) => {
    alive++; signal.addEventListener("abort",() => { alive--; aborted = true; reject(signal.reason); },{ once: true });
  }));
  const { MetaGraphClient, MetaSyncPauseError } = api();
  await assert.rejects(new MetaGraphClient(config).getSyncPage("campaigns","123",undefined,{ deadline: Date.now()+40 }),MetaSyncPauseError);
  assert.equal(alive,0); assert.equal(aborted,true);
});
test("one-page cursor resumes without repeating the first page and deadline prevents another GET", async t => {
  const cursors = [];
  t.mock.method(globalThis,"fetch",async url => { const after = new URL(url).searchParams.get("after"); cursors.push(after); return after ? response([{ id: "b" }]) : response([{ id: "a" }],"next"); });
  const client = new (api().MetaGraphClient)(config);
  const first = await client.getSyncPage("campaigns","123",undefined,{ deadline: Date.now()+1000 });
  assert.equal(first.after,"next"); assert.deepEqual(first.data,[{ id: "a" }]);
  await assert.rejects(client.getSyncPage("campaigns","123",undefined,{ after: first.after, deadline: Date.now()-1 }));
  const last = await client.getSyncPage("campaigns","123",undefined,{ after: first.after, deadline: Date.now()+1000 });
  assert.equal(last.after,undefined); assert.deepEqual(cursors,[null,"next"]);
});

test("new hierarchy reads route account-wide Ads and daily Ad Set insights through the bounded client", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => { calls.push({ url: new URL(url), options }); return response([]); });
  const client = new (api().MetaGraphClient)(config);
  await client.getSyncPage("ads", "123", undefined, { deadline: Date.now()+1000, after: "ads-next" });
  await client.getSyncPage("adSetInsights", "123", { since: "2026-12-01", until: "2026-12-02" }, { deadline: Date.now()+1000 });
  assert.equal(calls[0].url.pathname, "/v23.0/act_123/ads");
  assert.equal(calls[0].url.searchParams.get("after"), "ads-next");
  assert.equal(calls[1].url.searchParams.get("level"), "adset");
  assert.equal(calls[1].url.searchParams.get("time_increment"), "1");
  assert.equal(calls[1].url.searchParams.get("fields").includes("adset_id"), true);
  assert.equal(calls.every(c => c.options.signal instanceof AbortSignal), true);
  await assert.rejects(client.getSyncPage("adSetInsights", "123", undefined, { deadline: Date.now()+1000 }));
  assert.equal(calls.length, 2);
});

test("HTTP 429 without a numeric Meta error code remains a resumable rate limit", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response(JSON.stringify({ error: { message: "busy" } }), { status: 429 }); });
  const client = new (api().MetaGraphClient)(config);
  await assert.rejects(client.getSyncPage("adSetInsights", "123", { since: "2026-12-01", until: "2026-12-02" }, { deadline: Date.now()+1000 }), e => e.code === 4 || e.rateLimited === true);
  assert.equal(calls, 1);
});
test("excessive Retry-After pauses immediately and external abort stops backoff without retry", async t => {
  let calls = 0;
  t.mock.method(globalThis,"fetch",async () => { calls++; return new Response(JSON.stringify({ error: { code: 17, message: "limit" } }),{ status: 429, headers: { "retry-after": "1000" } }); });
  const client = new (api().MetaGraphClient)(config);
  const started = Date.now();
  await assert.rejects(client.getSyncPage("campaigns","123",undefined,{ deadline: Date.now()+500 }),error => error.reason === "RETRY_AFTER");
  assert(Date.now()-started < 500); assert.equal(calls,1);
  t.mock.restoreAll();
  t.mock.method(globalThis,"fetch",async () => { calls++; return new Response(JSON.stringify({ error: { code: 17, message: "limit" } }),{ status: 429 }); });
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(),30);
  await assert.rejects(client.getSyncPage("campaigns","123",undefined,{ deadline: Date.now()+5000, signal: controller.signal }));
  clearTimeout(timer); assert.equal(calls,2);
});
test("resumable status uses original fields and GET only, repeated cursor is rejected", async t => {
  const calls = [];
  t.mock.method(globalThis,"fetch",async (url,options) => { calls.push({ url: new URL(url), options }); return new Response(JSON.stringify({ account_status: 2 })); });
  const client = new (api().MetaGraphClient)(config);
  assert.equal(await client.getSyncAccountStatus("123",{ deadline: Date.now()+1000 }),2);
  assert.equal(calls[0].url.searchParams.get("fields"),"account_status"); assert.equal(calls[0].options.method,undefined);
  t.mock.restoreAll();
  t.mock.method(globalThis,"fetch",async () => response([],"same"));
  await assert.rejects(client.getSyncPage("campaigns","123",undefined,{ deadline: Date.now()+1000, after: "same" }));
});

test("HTTP-date Retry-After past the deadline pauses without another GET", async t => {
  let calls=0;
  t.mock.method(globalThis,"fetch",async () => ++calls===1 ? new Response(JSON.stringify({ error: { code: 17, message: "limit" } }),{ status: 429, headers: { "retry-after": new Date(Date.now()+60000).toUTCString() } }) : response([]));
  const client = new (api().MetaGraphClient)(config);
  await assert.rejects(client.getSyncPage("campaigns","123",undefined,{ deadline: Date.now()+4000 }),error => error.reason === "RETRY_AFTER" && error.rateLimited);
  assert.equal(calls,1);
});
test("resumable usage can be restored across units and retains the 3000ms inter-WL throttle", async t => {
  const first = new (api().MetaGraphClient)(config);
  t.mock.method(globalThis,"fetch",async () => new Response(JSON.stringify({ data: [] }),{ headers: { "x-app-usage": JSON.stringify({ call_count: 95 }) } }));
  await first.getSyncPage("campaigns","123",undefined,{ deadline: Date.now()+1000 });
  const next = new (api().MetaGraphClient)(config); next.restoreSyncUsagePercent(first.getSyncUsagePercent());
  assert.equal(next.getSyncUsagePercent(),95);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let done=false; const pending = next.waitBetweenAccounts().then(() => { done=true; });
  t.mock.timers.tick(2999); await Promise.resolve(); assert.equal(done,false);
  t.mock.timers.tick(1); await pending; assert.equal(done,true);
});

test("deadline aborts a stalled response body and closes the fake provider connection", async t => {
  const { createServer } = await import("node:http");
  let closed=false, onClose;
  const closeObserved = new Promise(resolve => { onClose=resolve; });
  const server = createServer((request,response) => {
    response.writeHead(200,{ "content-type": "application/json" }); response.write('{"data":[');
    request.on("close",() => { closed=true; onClose(); });
  });
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  const { createRequire } = await import("node:module");
  const { fetch: originalFetch } = createRequire(import.meta.url)("next/dist/compiled/@edge-runtime/primitives/fetch");
  t.mock.method(globalThis,"fetch",(_url,options) => originalFetch(`http://127.0.0.1:${server.address().port}`,options));
  try {
    const { MetaGraphClient, MetaSyncPauseError } = api();
    await assert.rejects(new MetaGraphClient(config).getSyncPage("campaigns","123",undefined,{ deadline: Date.now()+500 }),MetaSyncPauseError);
    let timer;
    try { await Promise.race([closeObserved,new Promise((_resolve,reject) => { timer=setTimeout(() => reject(new Error("connection remained open")),2000); })]); }
    finally { clearTimeout(timer); }
    assert.equal(closed,true);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test("bounded Ad Set direct lookup reuses Sync transport and requests account/parent identity", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => { calls.push({ url: new URL(url), options }); return new Response(JSON.stringify({ id: "120251327431920220", account_id: "7070", campaign_id: "41", name: "Set" })); });
  const client = new (api().MetaGraphClient)(config);
  const row = await client.getSyncAdSetMetadata("120251327431920220", { deadline: Date.now() + 1000, after: "unused" });
  assert.equal(row.id, "120251327431920220");
  assert.equal(calls.length, 1); assert.equal(calls[0].url.pathname, "/v23.0/120251327431920220");
  assert(calls[0].url.searchParams.get("fields").split(",").includes("account_id"));
  assert(calls[0].url.searchParams.get("fields").split(",").includes("campaign_id"));
  assert.equal(calls[0].url.searchParams.has("after"), false); assert.equal(calls[0].options.cache, "no-store");
});

test("parent Campaign direct lookup uses bounded GET and retains numeric API subcode", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: new URL(url), options });
    return calls.length === 1 ? new Response(JSON.stringify({ id: "12345", account_id: "100", name: "Archived", status: "ARCHIVED" })) : new Response(JSON.stringify({ error: { message: "denied", code: 100, error_subcode: 33 } }), { status: 400 });
  });
  const { MetaGraphClient } = api(), client = new MetaGraphClient(config);
  const parent = await client.getSyncCampaignMetadata("12345", { deadline: Date.now() + 1000 });
  assert.equal(parent.id, "12345"); assert.equal(calls[0].url.pathname, "/v23.0/12345");
  assert(calls[0].url.searchParams.get("fields").split(",").includes("account_id"));
  assert.equal(calls[0].url.searchParams.has("after"), false); assert.equal(calls[0].options.method, undefined);
  await assert.rejects(client.getSyncCampaignMetadata("12345", { deadline: Date.now() + 1000 }), error => error.code === 100 && error.subcode === 33);
});

test("metadata batches use only GET subrequests without deprecated ids and share Sync transport", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: new URL(url), options });
    return new Response(JSON.stringify(["123", "456"].map(id => ({ code: 200, headers: [{ name: "x-app-usage", value: JSON.stringify({ call_count: 91 }) }], body: JSON.stringify({ id, account_id: "100", campaign_id: "7", name: "Set" }) }))));
  });
  const { MetaGraphClient } = api(), client = new MetaGraphClient({ ...config, apiVersion: "v26.0" });
  const rows = await client.getSyncMetadataBatch("adSets", ["123", "456"], { deadline: Date.now()+1000 });
  assert.equal(rows["123"].id, "123"); assert.equal(calls.length, 1);
  assert.equal(calls[0].options.method, "POST"); assert.equal(calls[0].url.searchParams.has("ids"), false);
  assert.equal(calls[0].options.cache, "no-store");
  const batch = JSON.parse(calls[0].options.body.get("batch"));
  assert.deepEqual(batch.map(row => row.method), ["GET", "GET"]);
  assert.deepEqual(batch.map(row => new URL(row.relative_url, "https://graph.facebook.com/").pathname), ["/123", "/456"]);
  assert(batch.every(row => new URL(row.relative_url, "https://graph.facebook.com/").searchParams.get("fields").split(",").includes("account_id")));
  assert.equal(client.getSyncUsagePercent(), 91);
  await assert.rejects(client.getSyncMetadataBatch("adSets", Array.from({length:11},(_,i)=>String(i+1)), { deadline: Date.now()+1000 }));
  assert.equal(calls.length, 1);
});

test("metadata batch preserves per-node errors and fails closed on missing or malformed subresponses", async t => {
  let payload, calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response(JSON.stringify(payload)); });
  const client = new (api().MetaGraphClient)(config);
  payload = [{ code: 200, body: JSON.stringify({ id: "123" }) }, { code: 400, body: JSON.stringify({ error: { code: 17, error_subcode: 99 } }) }];
  const rows = await client.getSyncMetadataBatch("campaigns", ["123", "456"], { deadline: Date.now()+1000 });
  assert.equal(rows["123"].id, "123"); assert.equal(rows["456"].error.code, 17);
  for (const bad of [[], [null, null], [{ code: 200, body: "{}" }], [{ code: 200, body: "not json" }, { code: 200, body: "{}" }], [{ code: 503, body: "{}" }, { code: 200, body: "{}" }]]) {
    payload = bad;
    await assert.rejects(client.getSyncMetadataBatch("campaigns", ["123", "456"], { deadline: Date.now()+1000 }));
  }
  assert.equal(calls, 6);
});

test("metadata batch keeps HTTP-only subrequest rate limits resumable", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify([{ code: 429, body: JSON.stringify({ error: { message: "limit" } }) }])));
  const client = new (api().MetaGraphClient)(config);
  const nodes = await client.getSyncMetadataBatch("adSets", ["123"], { deadline: Date.now()+1000 });
  assert.equal(nodes["123"].error.code, 4);
});

test("metadata batch preserves shared abort/deadline and issues no request after deadline", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", (_url, { signal }) => new Promise((_resolve, reject) => {
    calls++; signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }));
  const { MetaGraphClient, MetaSyncPauseError } = api(), client = new MetaGraphClient(config);
  await assert.rejects(client.getSyncMetadataBatch("adSets", ["123"], { deadline: Date.now()+40 }), MetaSyncPauseError);
  assert.equal(calls, 1);
  await assert.rejects(client.getSyncMetadataBatch("adSets", ["123"], { deadline: Date.now()-1 }), MetaSyncPauseError);
  assert.equal(calls, 1);
});
