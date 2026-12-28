import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { Script } from "node:vm";
import { readFileSync } from "node:fs";
import { loadTs } from "../../lib/filter/sync-baseline.test.mjs";

const require = createRequire(import.meta.url), React = require("react"), ts = require("typescript"), { renderToStaticMarkup } = require("react-dom/server");
const barra = "9756b7cb666d288983bec3a387a5d194f2118d70";
const base = "0048219f1546d3d725fff9c4ceeeeff550527a28";
function reference(file, stubs) {
  const source = execFileSync("git", ["show", `${barra}:${file}`], { encoding: "utf8" });
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Script(`(function(require,module,exports){${code}\n})`).runInThisContext()(name => Object.hasOwn(stubs, name) ? stubs[name] : require(name), module, module.exports);
  return module.exports;
}
const money = loadTs("lib/filter/table-utils.ts");
const headers = loadTs("components/filter/sortable-header.tsx");
const pager = loadTs("components/filter/table-pagination.tsx");
const props = { mode: "filter", shopeeAccountId: 7, campaignId: 41, pagination: { total: 1, page: 1, pageCount: 1, pageSize: 25 }, state: { sort: "date", dir: "asc", page: 1, pageSize: 25 }, compact: true };
const row = { id: 1, date: "2026-12-01", spend: 100, costWithFee: 105, commission: null, profit: null, profitPercent: null, clickFp: 10, shopeeClicks: null, clickPercent: null, cpcFp: 10, cpcShopee: null, note: "Keep note", completed: true, commissionImported: false };
const tableStubs = { "@/app/shopee/[id]/filter/adset-actions": {}, "next/navigation": { useRouter: () => ({ push() {}, refresh() {} }) }, "@/app/shopee/[id]/filter/actions": {}, "@/components/filter/sortable-header": headers, "@/components/filter/table-pagination": pager, "@/lib/filter/server-pagination": loadTs("lib/filter/server-pagination.ts"), "@/lib/filter/view-model": loadTs("lib/filter/view-model.ts"), "@/lib/filter/metrics": loadTs("lib/filter/metrics.ts"), "@/lib/filter/table-utils": money };

test("Ad Set table uses Barra table/header/footer/scroll styles and all thirteen column labels", () => {
  const { CampaignDailyTable } = reference("components/filter/campaign-daily-table.tsx", tableStubs);
  const { AdSetDailyTable } = loadTs("components/filter/adset-daily-table.tsx", tableStubs);
  const expected = renderToStaticMarkup(React.createElement(CampaignDailyTable, { ...props, rows: [row] }));
  const actual = renderToStaticMarkup(React.createElement(AdSetDailyTable, { ...props, rows: [row], totals: { commission: null, shopeeClicks: null, profit: null, profitPercent: null, clickPercent: null, cpcShopee: null, spend: 100, costWithFee: 105, clickFp: 10, cpcFp: 10 }, onChange() {} }));
  for (const tag of ["table", "thead", "tbody", "tfoot"]) {
    assert.equal(actual.match(new RegExp(`<${tag}\\b[^>]*class="([^"]*)"`))[1], expected.match(new RegExp(`<${tag}\\b[^>]*class="([^"]*)"`))[1], tag);
  }
  assert.equal(actual.match(/^<div class="([^"]*)"/)[1], expected.match(/^<div class="([^"]*)"/)[1]);
  assert.equal(actual.match(/<div class="([^"]*overflow-auto[^"]*)"/)[1], expected.match(/<div class="([^"]*overflow-auto[^"]*)"/)[1]);
  const labels = html => [...html.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map(m => m[1].replace(/<span[\s\S]*?<\/span>/g, "").replace(/<[^>]*>/g, ""));
  assert.deepEqual(labels(actual), labels(expected));
  assert.doesNotMatch(actual, /Belum tersedia|Belum Import|TOTAL HALAMAN|sticky left-0/);
  assert.match(actual, /<td class="px-4 py-3">—<\/td>/);
});

test("Ad Set detail renders both Barra summary rows, with only Ad Set values and unavailable metadata", () => {
  let tableProps;
  const { AdSetDailyDetail } = loadTs("components/filter/adset-daily-detail.tsx", { "@/components/filter/adset-daily-table": { AdSetDailyTable: value => { tableProps = value; return null; } } });
  const detail = { adSet: { id: 11, name: "Set", status: "ACTIVE", budget: 123456, startDate: "2026-12-03", totalSpend: 987 }, campaign: { id: 41, name: "Parent", wlName: "Own WL", budget: 999999, totalSpend: 999999 }, dailyMetrics: [], totals: { spend: 987, costWithFee: 1036.35, clickFp: 10, cpcFp: 98.7 }, pagination: props.pagination, state: props.state };
  const html = renderToStaticMarkup(React.createElement(AdSetDailyDetail, { detail, mode: props.mode, shopeeAccountId: props.shopeeAccountId, onChange() {} }));
  assert.equal(tableProps.mode, props.mode); assert.equal(tableProps.shopeeAccountId, props.shopeeAccountId);
  assert.equal(tableProps.campaignId, 41); assert.equal(tableProps.adSetId, 11);
  assert.equal(tableProps.totals, detail.totals, "all-history totals reach the footer without a page-local recomputation");
  const labels = [...html.matchAll(/<dt[^>]*>(.*?)<\/dt>/g)].map(m => m[1]);
  assert.deepEqual(labels, ["WL", "Budget", "Status", "Tanggal Mulai Tayang", "Total Spend", "Jenis konten", "Penempatan", "Umur", "Lokasi", "Gender"]);
  assert.match(html, /Own WL/); assert.match(html, /123.456/); assert.match(html, /2026-12-03/); assert.match(html, /987/);
  assert.doesNotMatch(html, /999.999|Parent|Note\/Selesai|Ad Set ID/);
  assert.equal((html.match(/<dd[^>]*>—<\/dd>/g) ?? []).length, 5);
  const missing = renderToStaticMarkup(React.createElement(AdSetDailyDetail, { detail: { ...detail, adSet: { ...detail.adSet, budget: null, startDate: null, totalSpend: null, status: null } }, onChange() {} }));
  assert.equal((missing.match(/<dd[^>]*>—<\/dd>/g) ?? []).length, 9);
});

test("Campaign summary rendering remains byte-identical to Barra in compact and full layouts", () => {
  const stubs = { "@/components/filter/campaign-daily-table": { CampaignDailyTable: () => null }, "@/lib/filter/table-utils": money };
  const old = reference("components/filter/campaign-daily-detail.tsx", stubs).CampaignDailyDetail;
  const current = loadTs("components/filter/campaign-daily-detail.tsx", stubs).CampaignDailyDetail;
  const detail = { campaign: { id: 41, wlName: "WL", budget: 100000, status: "ACTIVE", startDate: null, totalSpend: 987 }, dailyMetrics: [], pagination: props.pagination, state: props.state };
  for (const compact of [true, false]) assert.equal(renderToStaticMarkup(React.createElement(current, { ...props, compact, detail })), renderToStaticMarkup(React.createElement(old, { ...props, compact, detail })));
});

test("existing compact Meta information renders exactly as Barra, without altering its reader", () => {
  let state = 0;
  const result = { success: true, manualPostType: null, data: { reference: { contentType: "VIDEO", placements: "Feed", age: "18–65", locations: "Indonesia", gender: "Semua" }, warnings: [], partial: false } };
  const stubs = { react: { ...React, useState: () => [state++ === 0 ? result : false, () => {}] }, "@/app/shopee/[id]/filter/meta-settings-actions": {}, "./meta-campaign-settings-state": loadTs("components/filter/meta-campaign-settings-state.ts"), "@/lib/campaign-post-type/model": loadTs("lib/campaign-post-type/model.ts") };
  const old = reference("components/filter/meta-campaign-settings.tsx", stubs).MetaCampaignSettings;
  const current = loadTs("components/filter/meta-campaign-settings.tsx", stubs).MetaCampaignSettings;
  const expected = renderToStaticMarkup(React.createElement(old, { ...props, compact: true }));
  state = 0;
  assert.equal(renderToStaticMarkup(React.createElement(current, { ...props, compact: true })), expected);
});

test("Campaign dropdown only restores the default settings reader; note/completed, review and Meta read source stay unchanged", () => {
  const expectedTable = execFileSync("git", ["show", `${base}:components/filter/filter-table.tsx`], { encoding: "utf8" }).replace("includeMetaSettings={false} ", "");
  assert.equal(readFileSync(new URL("./filter-table.tsx", import.meta.url), "utf8").replaceAll("\r\n", "\n"), expectedTable);
  for (const file of ["components/filter/campaign-adset-list.tsx", "components/filter/campaign-history-modal.tsx", "components/filter/campaign-daily-table.tsx", "lib/filter/campaign-review.ts", "lib/filter/metrics.ts", "app/shopee/[id]/filter/actions.ts", "app/shopee/[id]/filter/meta-settings-actions.ts"]) {
    assert.equal(execFileSync("git", ["diff", base, "--", file], { encoding: "utf8" }), "", file);
  }
});
