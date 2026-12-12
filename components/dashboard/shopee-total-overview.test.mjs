import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { loadTs } from "../../lib/filter/sync-baseline.test.mjs";

const params = () => loadTs("lib/dashboard/shopee-overview-params.ts");
test("Total is the default first tab, explicit provider links and keyboard navigation remain available", () => {
  assert.deepEqual(params().shopeeOverviewReportTabs, ["total", "meta", "clickadu", "adsterra"]);
  assert.deepEqual(params().shopeeOverviewTabs, ["meta", "clickadu", "adsterra"]);
  assert.equal(params().parseShopeeOverviewTab(undefined), "total"); assert.equal(params().parseShopeeOverviewTab("bad"), "total");
  for (const name of ["meta", "clickadu", "adsterra"]) assert.equal(params().parseShopeeOverviewTab(name), name);
  const { ShopeeOverviewTabs } = loadTs("components/dashboard/shopee-overview-tabs.tsx", { "next/navigation": { useRouter: () => ({ push() {} }) } });
  const html = renderToStaticMarkup(React.createElement(ShopeeOverviewTabs, { accountId: 1, activeTab: "total", hrefs: Object.fromEntries(params().shopeeOverviewReportTabs.map(tab => [tab, `?overviewTab=${tab}`])), panels: { total: "Total panel", meta: "Meta panel", clickadu: "Clickadu panel", adsterra: "Adsterra panel" } }));
  assert.match(html, /aria-selected="true"[^>]*>Total</); assert.match(html, /Meta panel/); assert.match(html, /Clickadu panel/); assert.match(html, /Adsterra panel/);
});
test("Total renders six summaries, bounded input and missing warning; only profit text is colored", () => {
  const { calculateTotalDay } = loadTs("lib/dashboard/total-overview.ts");
  const { ShopeeTotalOverview } = loadTs("components/dashboard/shopee-total-overview.tsx", { "@/app/shopee/[id]/operational-actions": { saveOperationalExpenseAction() {} } });
  const days = [calculateTotalDay({ date: "2026-12-01", operational: "0", sources: [{ name: "Meta", spend: "100", cost: "105", commission: "210", complete: true }] }), calculateTotalDay({ date: "2026-12-02", operational: "0", sources: [{ name: "Meta", spend: "100", cost: "105", commission: null, complete: false }] })];
  const html = renderToStaticMarkup(React.createElement(ShopeeTotalOverview, { accountId: 1, initialDays: days }));
  for (const label of ["Total Spend", "Total Biaya Iklan", "Total Komisi", "Total Operasional", "Total Profit", "% Profit Total"]) assert.ok(html.includes(label), label);
  assert.match(html, /Data belum lengkap/); assert.match(html, /Meta/); assert.match(html, /inputmode="numeric"/i); assert.match(html, /maxLength="15"/);
  assert.match(html, /text-emerald-600/); assert.match(html, /overflow-x-auto/);
  assert.doesNotMatch(html, /Infinity|NaN/);
});
test("Total integration leaves existing provider panels, queries and scroll shell intact", () => {
  const page = readFileSync(new URL("../../app/shopee/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /total: <ShopeeTotalOverview/);
  for (const name of ["ShopeePerformanceCard", "ShopeeClickaduOverview", "ShopeeAdsterraOverview"]) assert.ok(page.includes(`<${name}`));
  const component = readFileSync(new URL("./shopee-total-overview.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(component, /document\.(body|documentElement)|MetaGraph|fetch\(/);
});
test("fresh server data supersedes a local save while preserving only unsaved input edits", () => {
  let current;
  const fakeReact = { ...React, useState(initial) {
    const owner = current, index = owner.cursor++;
    if (!(index in owner.slots)) owner.slots[index] = typeof initial === "function" ? initial() : initial;
    return [owner.slots[index], value => { owner.slots[index] = typeof value === "function" ? value(owner.slots[index]) : value; owner.dirty = true; }];
  }, useRef(value) { return fakeReact.useState({ current: value })[0]; } };
  const harness = component => {
    const state = { slots: [], render(props) { let result; do { state.dirty = false; state.cursor = 0; current = state; result = component(props); } while (state.dirty); return result; } };
    return state;
  };
  const find = (node, predicate) => Array.isArray(node) ? node.map(child => find(child, predicate)).find(Boolean) : node && typeof node === "object" ? predicate(node) ? node : find(node.props?.children, predicate) : null;
  const { ShopeeTotalOverview } = loadTs("components/dashboard/shopee-total-overview.tsx", { react: fakeReact, "@/app/shopee/[id]/operational-actions": {} });
  const { calculateTotalDay } = loadTs("lib/dashboard/total-overview.ts");
  const day = amount => calculateTotalDay({ date: "2026-12-01", operational: amount, sources: [{ name: "Meta", spend: "100", cost: "105", commission: "210", complete: true }] });
  const total = harness(ShopeeTotalOverview), props = { accountId: 1, initialDays: [day("0")] };
  const editor = tree => find(tree, node => typeof node.type === "function" && node.type.name === "OperationalInput");
  const first = editor(total.render(props)); first.props.onSaved("100");
  const saved = editor(total.render(props)); assert.equal(saved.props.amount, "100");
  const input = harness(saved.type); input.render(saved.props);
  const refreshed = editor(total.render({ ...props, initialDays: [day("200")] }));
  assert.equal(refreshed.props.amount, "200");
  let inputTree = input.render(refreshed.props);
  assert.equal(find(inputTree, node => node.type === "input").props.value, "200");
  find(inputTree, node => node.type === "input").props.onChange({ target: { value: "888" } });
  inputTree = input.render({ ...refreshed.props, amount: "90" });
  assert.equal(find(inputTree, node => node.type === "input").props.value, "888");
});
