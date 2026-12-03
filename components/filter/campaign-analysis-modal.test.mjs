import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { loadTs } from "../../lib/filter/sync-baseline.test.mjs";
import { analyzeCampaign } from "../../lib/filter/campaign-analysis.ts";
const require = createRequire(import.meta.url), React = require("react"), { renderToStaticMarkup: render } = require("react-dom/server");
const path = "components/filter/campaign-analysis-modal.tsx";
const api = existsSync(new URL("./campaign-analysis-modal.tsx", import.meta.url)) ? loadTs(path) : {};
const result = analyzeCampaign({ mode: "filter", now: "2026-12-03T03:00:00Z", lastMetaSyncAt: "2026-12-03T01:00:00Z", historySyncedThrough: "2026-12-02", campaignStatus: "ACTIVE", wlStatus: "ACTIVE", daily: ["2026-12-02", "2026-12-01", "2026-11-30"].map(date => ({ date, spend: "25000", commission: "31500", commissionCovered: true })) });
test("analysis modal exists", () => assert.equal(typeof api.CampaignAnalysisModal, "function"));
test("modal exposes reasons, dates, sync WIB, exact totals and import state with only a close control", () => {
  const html = render(React.createElement(api.CampaignAnalysisModal, { campaignName: "Campaign One", wlName: "WL One", mode: "filter", result, onClose: () => {} }));
  for (const text of ["Campaign One", "WL One", "Kandidat UP", "2026-12-02", "2026-11-30", "08.00", "WIB", "Sudah diimpor", "75.000", "78.750", "94.500", "15.750", "20.00%", "Nilai dapat berubah", "Status campaign", "Status WL"]) assert(html.includes(text), text);
  assert.match(html, /role="dialog"/); assert.equal((html.match(/<button\b/g) || []).length, 1);
  assert.doesNotMatch(html, /<form|Kelola Iklan|>Simpan<|>UP<|>OFF<|>Aktifkan</);
  assert.match(html, /overscroll-contain/);
});
test("modal shows campaign checkpoint separately from account Sync timestamp, including missing and stale states", () => {
  for (const historySyncedThrough of [null, "2026-12-01", "2026-12-02"]) {
    const html = render(React.createElement(api.CampaignAnalysisModal, { campaignName: "Campaign", wlName: "WL", mode: "filter", result: { ...result, historySyncedThrough }, onClose: () => {} }));
    assert.match(html, /Checkpoint Sync Meta campaign/);
    assert(html.includes(historySyncedThrough ?? "Belum tersedia"));
    assert.match(html, /Sync Meta terakhir/);
  }
});
test("every badge has visible accessible text, never color alone", () => {
  for (const [label, text] of Object.entries({ UP_CANDIDATE: "Kandidat UP", REACTIVATION_CANDIDATE: "Kandidat Aktifkan", REVIEW_OFF: "Tinjau OFF", HOLD_OBSERVE: "Pantau", INSUFFICIENT_DATA: "Data Belum Cukup", ANALYSIS_UNAVAILABLE: "Analisis Tidak Tersedia" })) {
    const html = render(React.createElement(api.CampaignAnalysisBadge, { label, onClick: () => {} })); assert(html.includes(text)); assert.match(html, /<button/);
  }
});
test("analysis modal never mutates global scroll, calls an action/API, or records a review", async () => {
  const source = await readFile(new URL("./campaign-analysis-modal.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /document\.body|document\.documentElement|recordCampaignReview|fetch\(|-actions|use server/);
  assert.match(source, /Escape/); assert.match(source, /previousFocus/); assert.match(source, /lg:left-56/);
});
test("all four modes render nonsortable Analysis after profit and before existing actions; empty colspan matches", () => {
  const stubs = {
    "next/navigation": { useRouter: () => ({ push: () => {} }) },
    "@/components/filter/sortable-header": loadTs("components/filter/sortable-header.tsx"),
    "@/components/filter/table-pagination": loadTs("components/filter/table-pagination.tsx"),
    "@/components/filter/post-type-select": { PostTypeSelect: () => null },
    "@/components/filter/campaign-history-modal": { CampaignHistoryModal: () => null },
    "@/components/meta-campaign-controls/campaign-manager-modal": { CampaignManagerModal: () => null, createCampaignPreviewStore: () => new Map() },
    "@/components/filter/campaign-analysis-modal": api,
  };
  const { FilterTable } = loadTs("components/filter/filter-table.tsx", stubs);
  const row = { id: 1, metaCampaignId: "meta-1", manualPostType: null, name: "Campaign", wlName: "WL", startTime: null, budget: 100000, days: 3, totalSpend: 75000, costWithFee: 78750, totalCommission: 94500, profit: 15750, profitPercent: 20, hasPendingNote: false, analysis: result };
  for (const mode of ["filter", "fix", "off-filter", "off-fix"]) {
    const props = { mode, shopeeAccountId: 7, campaigns: [row], pagination: { page: 1, pageSize: 25, pageCount: 2, total: 26 }, state: { q: "", wl: null, from: "", sort: "name", dir: "asc", page: 1, pageSize: 25 } };
    const html = render(React.createElement(FilterTable, props)); const head = html.split("</thead>")[0];
    assert(head.indexOf("Analisis") > head.indexOf("% Profit")); if (head.includes("Aksi")) assert(head.indexOf("Analisis") < head.indexOf("Aksi"));
    assert.match(html, /Kandidat UP/); assert.match(html, /Berikutnya/);
    const headers = (html.match(/<th\b/g) || []).length;
    const empty = render(React.createElement(FilterTable, { ...props, campaigns: [], pagination: { ...props.pagination, total: 0 } }));
    assert.match(empty, new RegExp(`colSpan="${headers}"`, "i"));
  }
});
