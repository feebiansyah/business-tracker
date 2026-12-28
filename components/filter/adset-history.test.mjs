import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { loadTs } from "../../lib/filter/sync-baseline.test.mjs";

const require = createRequire(import.meta.url), React = require("react"), { renderToStaticMarkup } = require("react-dom/server");
const pagination = { page: 1, pageCount: 3, pageSize: 25, total: 61 };
const state = { sort: "date", dir: "asc", page: 1, pageSize: 25 };
const unknownTotals = { commission: null, shopeeClicks: null, profit: null, profitPercent: null, clickPercent: null, cpcShopee: null, spend: null, costWithFee: null, clickFp: null, cpcFp: null };
const adSets = [
  { id: 11, metaAdSetId: "set-11", campaignId: 41, name: "Set A", effectiveStatus: "ACTIVE", metaStatus: "ACTIVE", ads: [{ id: 1, name: "Ad A" }, { id: 2, name: "Ad B" }] },
  { id: 12, metaAdSetId: "set-12", campaignId: 41, name: "Set B", effectiveStatus: null, metaStatus: null, ads: [] },
];
const missingRow = { note: null, completed: false, id: 1, date: "2026-12-01", spend: null, costWithFee: null, commission: null, profit: null, profitPercent: null, clickFp: null, shopeeClicks: null, clickPercent: null, cpcFp: null, cpcShopee: null };

function nodes(tree, predicate) {
  if (!tree || typeof tree !== "object") return [];
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, predicate));
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}
function hooks() {
  const values = []; let cursor = 0;
  return { reset: () => { cursor = 0; }, react: { ...React, useState: init => {
    const index = cursor++;
    if (!(index in values)) values[index] = typeof init === "function" ? init() : init;
    return [values[index], value => { values[index] = typeof value === "function" ? value(values[index]) : value; }];
  } } };
}

test("Campaign click toggles child list in every mode; separate Campaign history action stays available", () => {
  for (const mode of ["filter", "fix", "off-filter", "off-fix"]) {
    const harness = hooks();
    const { FilterTable } = loadTs("components/filter/filter-table.tsx", {
      react: harness.react,
      "next/navigation": { useRouter: () => ({ push() {} }) },
      "@/components/filter/sortable-header": loadTs("components/filter/sortable-header.tsx"),
      "@/components/filter/table-pagination": loadTs("components/filter/table-pagination.tsx"),
      "@/components/filter/campaign-history-modal": { CampaignHistoryModal: () => null },
      "@/components/filter/adset-history-modal": { AdSetHistoryModal: () => null },
      "@/components/filter/campaign-adset-list": { CampaignAdSetList: () => null },
      "@/components/filter/post-type-select": { PostTypeSelect: () => null },
      "@/components/meta-campaign-controls/campaign-manager-modal": { CampaignManagerModal: () => null, createCampaignPreviewStore: () => new Map() },
    });
    const props = { mode, shopeeAccountId: 7, campaigns: [{ id: 41, name: "Campaign", metaCampaignId: "c41", wlName: "WL", budget: 100, days: 1, totalSpend: 10, costWithFee: 10.5, totalCommission: null, profit: null, profitPercent: null, startTime: null }],
      adSetsByCampaign: { 41: adSets }, pagination, state: { ...state, q: "", wl: null, from: "" } };
    const render = () => { harness.reset(); return FilterTable(props); };
    let tree = render();
    let toggle = nodes(tree, n => n.type === "button" && n.props["aria-expanded"] !== undefined)[0];
    assert(toggle, "Campaign name must be an accessible expansion toggle");
    assert.equal(toggle.props["aria-expanded"], false);
    assert.equal(toggle.props.children[0].props.children, "▸");
    toggle.props.onClick();
    tree = render();
    toggle = nodes(tree, n => n.type === "button" && n.props["aria-expanded"] !== undefined)[0];
    assert.equal(toggle.props["aria-expanded"], true);
    assert.equal(toggle.props.children[0].props.children, "▾");
    assert.equal(nodes(tree, n => n.props?.adSets === adSets).length, 1);
    const history = nodes(tree, n => n.type === "button" && n.props.children === "Histori Campaign")[0];
    assert(history, "old Campaign history needs an independent action");
    history.props.onClick();
    tree = render();
    const campaignModal = nodes(tree, n => n.props?.campaignId === 41 && n.props?.campaignName === "Campaign" && n.props?.onReviewed)[0];
    assert(campaignModal);
    assert.equal(campaignModal.props.includeMetaSettings, undefined, "legacy Campaign history must use the existing default Meta settings reader");
    toggle.props.onClick();
    assert.equal(nodes(render(), n => n.props?.adSets === adSets).length, 0);
  }
});

test("child list renders empty state, all Ad Sets and multiple Ads without assuming one Ad per set", () => {
  const { CampaignAdSetList } = loadTs("components/filter/campaign-adset-list.tsx");
  let selected;
  const tree = CampaignAdSetList({ campaignId: 41, adSets, onSelect: set => { selected = set; } });
  const html = renderToStaticMarkup(tree);
  for (const name of ["Set A", "Set B", "Ad A", "Ad B"]) assert(html.includes(name));
  const buttons = nodes(tree, n => n.type === "button");
  assert.equal(buttons.length, 2);
  buttons[1].props.onClick();
  assert.equal(selected.id, 12);
  const empty = renderToStaticMarkup(React.createElement(CampaignAdSetList, { campaignId: 41, adSets: [], onSelect() {} }));
  assert(empty.includes("Belum ada Ad Set"));
});

test("Ad Set history preserves daily columns, explicit missing values, sticky scrolling and paginated controls", () => {
  const { AdSetDailyTable } = loadTs("components/filter/adset-daily-table.tsx", {
    "@/app/shopee/[id]/filter/adset-actions": {},
    "next/navigation": { useRouter: () => ({ refresh() {} }) },
    "@/components/filter/sortable-header": loadTs("components/filter/sortable-header.tsx"),
    "@/components/filter/table-pagination": loadTs("components/filter/table-pagination.tsx"),
  });
  const changes = [];
  const rows = [missingRow, { ...missingRow, id: 2, date: "2026-12-02", spend: 0, costWithFee: 0, clickFp: 0, cpcFp: 0 }];
  const tree = AdSetDailyTable({ rows, totals: unknownTotals, pagination, state, onChange: change => changes.push(change) });
  const html = renderToStaticMarkup(tree);
  const body = html.split("<tbody")[1].split("</tbody>")[0];
  assert.equal((body.match(/<tr/g) ?? []).length, 2);
  assert.equal((body.match(/>—<\/td>/g) ?? []).length, 16);
  assert.match(body, /Rp(?:&#x27;|\u00a0| )0/);
  assert.match(html, /Klik Shopee/);
  assert.match(html, /sticky top-0/);
  assert.doesNotMatch(html, /sticky left-0/);
  assert.match(html, /overflow-auto/);
  assert.match(html, />TOTAL<\/td>/);
  assert.match(html, /Berikutnya/);
  assert.match(html, /Tambahkan note/);
  assert.match(html, /type="checkbox"/);
  assert.doesNotMatch(html, /Belum Import|NaN|Infinity/);
  const pager = nodes(tree, n => n.props?.onPageChange)[0];
  pager.props.onPageChange(2);
  assert.deepEqual(changes.at(-1), { page: 2 });
  pager.props.onPageSizeChange(50);
  assert.deepEqual(changes.at(-1), { pageSize: 50 });
  const empty = renderToStaticMarkup(React.createElement(AdSetDailyTable, { rows: [], totals: unknownTotals, pagination: { ...pagination, total: 0, pageCount: 1 }, state, onChange() {} }));
  assert.match(empty, /Belum ada histori harian Ad Set/);
  assert.match(empty, /<tfoot/);
  assert.doesNotMatch(empty, /Rp(?:&#x27;|\u00a0| )0/);
});

test("Ad Set read path contains no Meta calls, Campaign fallback or manual-note mutation", async () => {
  for (const file of ["components/filter/adset-history-modal.tsx", "components/filter/adset-daily-detail.tsx", "components/filter/adset-daily-table.tsx", "components/filter/campaign-adset-list.tsx", "app/shopee/[id]/filter/adset-actions.ts", "lib/filter/adset-queries.ts"]) {
    const source = await readFile(new URL(`../../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /MetaApiClient|syncFilterAction|runMetaSyncBatch|updateDailyMetricManualAction|CampaignDailyMetric|campaignDailyMetric/);
  }
});

test("legacy Campaign modal retains Note/completed detail and the existing Meta reader by default", () => {
  let metaReads = 0, detailProps;
  const { CampaignHistoryModal } = loadTs("components/filter/campaign-history-modal.tsx", {
    react: { ...React, useState: initial => [initial === null ? { campaign: { id: 41 }, dailyMetrics: [] } : initial, () => {}], useRef: initial => ({ current: initial }), useEffect: () => {} },
    "@/app/shopee/[id]/filter/actions": {},
    "@/components/filter/campaign-daily-detail": { CampaignDailyDetail: props => { detailProps = props; return React.createElement("div", null, props.metaSettings); } },
    "./meta-campaign-settings": { MetaCampaignSettings: () => { metaReads++; return null; } },
  });
  const props = { mode: "filter", shopeeAccountId: 7, campaignId: 41, campaignName: "Legacy", onClose() {} };
  renderToStaticMarkup(React.createElement(CampaignHistoryModal, { ...props, includeMetaSettings: false }));
  assert.equal(metaReads, 0);
  assert.equal(detailProps.detail.campaign.id, 41);
  assert.equal(detailProps.metaSettings, undefined);
  renderToStaticMarkup(React.createElement(CampaignHistoryModal, props));
  assert.equal(metaReads, 1, "existing default behavior remains available to other callers");
});

test("shared workspace batches hierarchy only for Campaign IDs on the current page after authentication", async () => {
  const events = [], hierarchy = { 41: adSets };
  const { CampaignWorkspacePage } = loadTs("components/filter/campaign-workspace-page.tsx", {
    "next/link": { default: () => null },
    "next/navigation": { notFound: () => { throw Error("not found"); } },
    "@/lib/auth/session": { requireUser: async () => { events.push("auth"); return { id: 1 }; } },
    "@/lib/filter/campaign-review": { readCampaignReviewsForToday: async () => null },
    "@/lib/filter/queries": { getCampaignWorkspaceData: async (account, mode, state) => {
      events.push([account, mode, state.page]);
      return { shopeeAccount: { id: 7, name: "Shop" }, campaigns: [{ id: 41 }, { id: 42 }], metaAccounts: [], unresolvedBudgets: 0, duplicateCampaignNames: [], pagination };
    } },
    "@/lib/filter/adset-queries": { getCampaignAdSets: async (...args) => { events.push(args); return hierarchy; } },
    "@/components/filter/filter-table": { FilterTable: () => null },
  });
  const tree = await CampaignWorkspacePage({ mode: "off-fix", params: Promise.resolve({ id: "7" }), searchParams: Promise.resolve({ page: "2", q: "same" }) });
  assert.equal(events[0], "auth");
  assert.deepEqual(events[1], [7, "off-fix", 2]);
  assert.deepEqual(events[2], [7, "off-fix", [41, 42]]);
  assert.equal(nodes(tree, node => node.props?.adSetsByCampaign)[0].props.adSetsByCampaign, hierarchy);
});

test("footer displays server all-history totals rather than recomputing from the current page", () => {
  const { AdSetDailyTable } = loadTs("components/filter/adset-daily-table.tsx", {
    "@/app/shopee/[id]/filter/adset-actions": {},
    "next/navigation": { useRouter: () => ({ refresh() {} }) },
    "@/components/filter/sortable-header": loadTs("components/filter/sortable-header.tsx"),
    "@/components/filter/table-pagination": loadTs("components/filter/table-pagination.tsx"),
  });
  const totals = { commission: null, shopeeClicks: null, profit: null, profitPercent: null, clickPercent: null, cpcShopee: null, spend: 1000, costWithFee: 1050, clickFp: 100, cpcFp: 10 };
  const footer = rows => renderToStaticMarkup(React.createElement(AdSetDailyTable, { rows, totals, pagination, state, onChange() {} })).match(/<tfoot[\s\S]*?<\/tfoot>/)[0];
  const first = footer([{ ...missingRow, spend: 100, costWithFee: 105, clickFp: 20 }]);
  const last = footer([{ ...missingRow, spend: 900, costWithFee: 945, clickFp: 80 }]);
  assert.equal(first, last);
  const cells = [...first.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(m => m[1].replace(/\u00a0/g, " "));
  assert.deepEqual(cells, ["TOTAL", "Rp 1.000", "Rp 1.050", "—", "—", "—", "100", "—", "—", "Rp 10", "—", "", ""]);
});

test("Shopee financial footer displays stored all-history metrics in the existing eleven columns", () => {
  const { AdSetDailyTable } = loadTs("components/filter/adset-daily-table.tsx", {
    "@/app/shopee/[id]/filter/adset-actions": {},
    "next/navigation": { useRouter: () => ({ refresh() {} }) },
    "@/components/filter/sortable-header": loadTs("components/filter/sortable-header.tsx"),
    "@/components/filter/table-pagination": loadTs("components/filter/table-pagination.tsx"),
  });
  const totals = { spend: 100, costWithFee: 105, commission: 210, profit: 105, profitPercent: 100, clickFp: 10, shopeeClicks: 2, clickPercent: 20, cpcFp: 10, cpcShopee: 105 };
  const html = renderToStaticMarkup(React.createElement(AdSetDailyTable, { rows: [missingRow], totals, pagination, state, onChange() {} }));
  const footer = html.match(/<tfoot[\s\S]*?<\/tfoot>/)[0];
  const cells = [...footer.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(m => m[1].replace(/\u00a0/g, " "));
  assert.deepEqual(cells, ["TOTAL", "Rp 100", "Rp 105", "Rp 210", "Rp 105", "100.00%", "10", "2", "20.00%", "Rp 10", "Rp 105", "", ""]);
});
