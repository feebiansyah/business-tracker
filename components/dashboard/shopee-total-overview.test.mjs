import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { loadTs } from "../../lib/filter/sync-baseline.test.mjs";
const deps = { "@/app/shopee/[id]/operational-actions": { saveOperationalExpenseAction() {} } };
const day = (date, operational = "0") => loadTs("lib/dashboard/total-overview.ts").calculateTotalDay({ date, operational, sources: [{ name: "Meta", spend: "100", cost: "105", commission: "210" }, { name: "Clickadu", spend: null, cost: null, commission: null }] });
test("Total stays default first, old tabs and three existing Sync providers remain separate", () => {
  const params = loadTs("lib/dashboard/shopee-overview-params.ts");
  assert.deepEqual(params.shopeeOverviewReportTabs, ["total", "meta", "clickadu", "adsterra"]); assert.deepEqual(params.shopeeOverviewTabs, ["meta", "clickadu", "adsterra"]); assert.equal(params.parseShopeeOverviewTab(undefined), "total");
});
test("one global input above table; rows are text amounts, no missing warnings, six summaries", () => {
  const { ShopeeTotalOverview } = loadTs("components/dashboard/shopee-total-overview.tsx", deps);
  const html = renderToStaticMarkup(React.createElement(ShopeeTotalOverview, { accountId: 1, initialOperationalAmount: "50", initialDays: [day("2026-12-01"), day("2026-12-02")] }));
  assert.equal((html.match(/<input /g) ?? []).length, 1); assert.ok(html.indexOf("<input ") < html.indexOf("<table")); assert.doesNotMatch(html.split("<tbody")[1], /<input|<form/);
  assert.doesNotMatch(html, /Data belum lengkap|Belum lengkap|Infinity|NaN/); assert.match(html, /Operasional harian/); assert.match(html, /maxLength="15"/); assert.match(html, /overflow-x-auto/);
  for (const label of ["Total Spend", "Total Biaya Iklan", "Total Komisi", "Total Operasional", "Total Profit", "% Profit Total"]) assert.ok(html.includes(label));
  assert.match(html, /text-emerald-600/); assert.match(html, /Rp.100/); assert.match(html, /Rp.110/);
});
test("fresh server amount replaces successful local value, but not an active unsaved draft", () => {
  let current;
  const fake = { ...React, useState(initial) { const owner = current, index = owner.cursor++; if (!(index in owner.slots)) owner.slots[index] = typeof initial === "function" ? initial() : initial; return [owner.slots[index], value => { owner.slots[index] = typeof value === "function" ? value(owner.slots[index]) : value; owner.dirty = true; }]; }, useRef(value) { return fake.useState({ current: value })[0]; } };
  const harness = component => { const state = { slots: [], render(props) { let result; do { state.dirty = false; state.cursor = 0; current = state; result = component(props); } while (state.dirty); return result; } }; return state; };
  const find = (node, predicate) => Array.isArray(node) ? node.map(child => find(child, predicate)).find(Boolean) : node && typeof node === "object" ? predicate(node) ? node : find(node.props?.children, predicate) : null;
  const { ShopeeTotalOverview } = loadTs("components/dashboard/shopee-total-overview.tsx", { ...deps, react: fake });
  const total = harness(ShopeeTotalOverview), props = { accountId: 1, initialOperationalAmount: "0", initialDays: [day("2026-12-01")] };
  const editor = tree => find(tree, node => typeof node.type === "function" && node.type.name === "OperationalInput");
  editor(total.render(props)).props.onSaved("100"); const saved = editor(total.render(props)); assert.equal(saved.props.amount, "100");
  const input = harness(saved.type); input.render(saved.props);
  const fresh = editor(total.render({ ...props, initialOperationalAmount: "200", initialDays: [day("2026-12-01")] })); assert.equal(fresh.props.amount, "200");
  const field = find(input.render(fresh.props), node => node.type === "input"); assert.equal(field.props.value, "200"); field.props.onChange({ target: { value: "888" } });
  assert.equal(find(input.render({ ...fresh.props, amount: "90" }), node => node.type === "input").props.value, "888");
});
test("Overview keeps legacy panels, scoped data and global layout untouched", () => {
  const page = readFileSync(new URL("../../app/shopee/[id]/page.tsx", import.meta.url), "utf8"); assert.match(page, /initialOperationalAmount=\{account.operationalAmount.toString\(\)\}/);
  for (const name of ["ShopeePerformanceCard", "ShopeeClickaduOverview", "ShopeeAdsterraOverview"]) assert.ok(page.includes(`<${name}`));
  const component = readFileSync(new URL("./shopee-total-overview.tsx", import.meta.url), "utf8"); assert.doesNotMatch(component, /document\.(body|documentElement)|MetaGraph|fetch\(/);
});
