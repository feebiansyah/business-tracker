import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";

const api = existsSync(new URL("./campaign-analysis.ts", import.meta.url)) ? await import("./campaign-analysis.ts") : {};
const base = { mode: "filter", campaignStatus: "ACTIVE", wlStatus: "ACTIVE", now: "2026-12-03T03:00:00Z", lastMetaSyncAt: "2026-12-03T01:00:00Z", historySyncedThrough: "2026-12-02" };
const days = (n = 3, spend = "25000", commission = "31500") => Array.from({ length: n }, (_, i) => ({ date: `2026-12-${String(2 - i).padStart(2, "0")}`, spend, commission, commissionCovered: true })).map((row, i) => ({ ...row, date: ["2026-12-02", "2026-12-01", "2026-11-30", "2026-11-29", "2026-11-28"][i] }));
const run = (daily = days(), rest = {}) => api.analyzeCampaign({ ...base, daily, ...rest });

test("analysis engine exists as a callable pure function", () => assert.equal(typeof api.analyzeCampaign, "function"));
test("WIB cutoff changes at local midnight and never uses D-0", () => {
  assert.equal(api.getAnalysisCutoff("2026-12-02T16:59:59.999Z"), "2026-12-01");
  assert.equal(api.getAnalysisCutoff("2026-12-02T17:00:00Z"), "2026-12-02");
  const result = run([{ date: "2026-12-03", spend: "999999", commission: "9999999", commissionCovered: true }, ...days()]);
  assert.equal(result.label, "UP_CANDIDATE"); assert.equal(result.cutoffDate, "2026-12-02");
  assert.deepEqual(result.usedDates, ["2026-12-02", "2026-12-01", "2026-11-30"]);
  assert(result.skippedDates.some(d => d.date === "2026-12-03"));
});
test("latest spend day without exact coverage blocks stale profit even with stored commission", () => {
  const rows = days(5); rows[0].commissionCovered = false;
  const result = run(rows); assert.equal(result.label, "INSUFFICIENT_DATA"); assert.match(result.reasons.join(" "), /2026-12-02.*belum diimpor/);
  assert.equal(result.latestCommissionImport.covered, false);
});
test("uncovered null blocks; covered null is valid zero commission and real loss", () => {
  assert.equal(run(days().map(d => ({ ...d, commission: null, commissionCovered: false }))).label, "INSUFFICIENT_DATA");
  const result = run(days(5, "30000", null)); assert.equal(result.label, "REVIEW_OFF");
  assert.equal(result.totalCommission, "0"); assert.equal(result.profitPercent, "-100"); assert.equal(result.completeSpendDays, 5);
});
test("zero/missing spend and gaps may be skipped, but a spend day missing import cannot be skipped", () => {
  const rows = days().map((row, i) => ({ ...row, date: ["2026-12-01", "2026-11-29", "2026-11-20"][i] }));
  const result = run([{ date: "2026-12-02", spend: "0", commission: null, commissionCovered: false }, { date: "2026-11-30", spend: null, commission: null, commissionCovered: false }, ...rows]);
  assert.equal(result.label, "UP_CANDIDATE"); assert.equal(result.totalSpend, "75000"); assert.equal(result.usedDates.length, 3);
  rows[1].commissionCovered = false; assert.equal(run(rows).label, "INSUFFICIENT_DATA");
});
for (const [name, spend, commission, expected] of [
  ["UP exact spend and percent", "25000", "31500", "UP_CANDIDATE"],
  ["UP spend below boundary", "24999.99", "31500", "HOLD_OBSERVE"],
  ["UP percent below boundary", "25000", "31499.99999", "HOLD_OBSERVE"],
]) test(name, () => assert.equal(run(days(3, spend, commission)).label, expected));
for (const [name, spend, commission, expected] of [
  ["OFF exact spend and percent", "30000", "18900", "REVIEW_OFF"],
  ["OFF spend below boundary", "29999.99", "0", "HOLD_OBSERVE"],
  ["OFF percent above boundary", "30000", "18900.00001", "HOLD_OBSERVE"],
]) test(name, () => assert.equal(run(days(5, spend, commission)).label, expected));
test("five-day negative decision recomputes totals against fee and wins before candidates", () => {
  const result = run(days(5, "30000", "18900"));
  assert.equal(result.label, "REVIEW_OFF"); assert.equal(result.totalSpend, "150000"); assert.equal(result.costWithFee, "157500");
  assert.equal(result.totalCommission, "94500"); assert.equal(result.profit, "-63000"); assert.equal(result.profitPercent, "-40");
  assert.equal(run(days(5, "30000", "18900"), { mode: "off-filter", campaignStatus: "PAUSED" }).label, "REVIEW_OFF");
});
test("rule-specific sufficiency: three profitable days need no five-day window", () => {
  for (const mode of ["filter", "fix"]) assert.equal(run(days(), { mode }).label, "UP_CANDIDATE");
  for (const mode of ["off-filter", "off-fix"]) assert.equal(run(days(), { mode, campaignStatus: "PAUSED" }).label, "REACTIVATION_CANDIDATE");
});
test("Filter needs five only when latest three are all negative; mixed or zero-profit rules HOLD", () => {
  for (const count of [3, 4]) assert.equal(run(days(count, "30000", "1")).label, "INSUFFICIENT_DATA");
  const mixed = days(); mixed[0].commission = "1"; assert.equal(run(mixed).label, "HOLD_OBSERVE");
  assert.equal(run(days(3, "25000", "26250")).label, "HOLD_OBSERVE");
  const mixedFive = days(5, "30000", "1"); mixedFive[0].commission = "40000";
  assert.equal(run(mixedFive).label, "HOLD_OBSERVE");
});
test("Fix never evaluates Review OFF, including five losing days", () => {
  for (const mode of ["fix", "off-fix"]) for (const count of [3, 5]) assert.equal(run(days(count, "30000", "0"), { mode, campaignStatus: mode === "fix" ? "ACTIVE" : "PAUSED" }).label, "HOLD_OBSERVE");
});
test("older good signals never replace latest mixed or incomplete windows", () => {
  const rows = days(5); rows[0].commission = "1"; assert.equal(run(rows).label, "HOLD_OBSERVE");
  rows[0].commissionCovered = false; assert.equal(run(rows).label, "INSUFFICIENT_DATA");
});
test("missing fourth/fifth import blocks Review OFF but not an already-decided three-day candidate", () => {
  const rows = days(5, "30000", "0"); rows[3].commissionCovered = false;
  assert.equal(run(rows).label, "INSUFFICIENT_DATA");
  const positive = days(5); positive[3].commissionCovered = false; assert.equal(run(positive).label, "UP_CANDIDATE");
});
test("reactivation allowlist is PAUSED only; final statuses and inactive WL cannot qualify", () => {
  assert.deepEqual(api.recoverableCampaignStatuses, ["PAUSED"]);
  for (const campaignStatus of ["ARCHIVED", "DELETED", "DISAPPROVED", "WITH_ISSUES", "ACTIVE"]) {
    const result = run(days(), { mode: "off-filter", campaignStatus });
    assert.notEqual(result.label, "REACTIVATION_CANDIDATE"); assert.equal(result.reactivation.eligible, false);
  }
  assert.equal(run(days(), { mode: "off-filter", campaignStatus: "PAUSED", wlStatus: "INACTIVE" }).label, "HOLD_OBSERVE");
  for (const campaignStatus of [null, "UNKNOWN_FINAL"]) assert.equal(run(days(), { mode: "off-filter", campaignStatus }).label, "INSUFFICIENT_DATA");
});
test("fewer than three spend days or unknown important status yields insufficient", () => {
  for (const daily of [[], days(1), days(2)]) assert.equal(run(daily).label, "INSUFFICIENT_DATA");
  assert.equal(run(days(), { wlStatus: "UNKNOWN" }).label, "INSUFFICIENT_DATA");
});
test("invalid mapping is technical unavailable, not a business decision; input remains unchanged", () => {
  const input = { ...base, daily: days() }, before = JSON.stringify(input);
  assert.equal(api.analyzeCampaign(input).lastMetaSyncAt, base.lastMetaSyncAt); assert.equal(JSON.stringify(input), before);
  assert.equal(run([{ ...days()[0], spend: "bad" }]).label, "ANALYSIS_UNAVAILABLE");
  assert.equal(run([days()[0], days()[0]]).label, "ANALYSIS_UNAVAILABLE");
  assert.equal(run(days(), { now: "bad-date" }).label, "ANALYSIS_UNAVAILABLE");
});
for (const historySyncedThrough of ["2026-12-02", "2026-12-03"]) test(`campaign checkpoint ${historySyncedThrough} covers cutoff and permits analysis`, () => {
  const result = run(days(), { historySyncedThrough });
  assert.equal(result.label, "UP_CANDIDATE"); assert.equal(result.historySyncedThrough, historySyncedThrough);
});
for (const historySyncedThrough of [null, "2026-12-01"]) test(`campaign checkpoint ${historySyncedThrough} blocks old signals in every mode despite recent account sync`, () => {
  const old = days(5).map((row, i) => ({ ...row, date: ["2026-11-30", "2026-11-29", "2026-11-28", "2026-11-27", "2026-11-26"][i] }));
  for (const mode of ["filter", "fix", "off-filter", "off-fix"]) for (const daily of [old, old.map(row => ({ ...row, commission: "0" })), old.map((row, i) => ({ ...row, commission: i === 0 ? "0" : row.commission }))]) {
    const result = run(daily, { mode, campaignStatus: mode.startsWith("off") ? "PAUSED" : "ACTIVE", historySyncedThrough });
    assert.equal(result.label, "INSUFFICIENT_DATA"); assert.equal(result.historySyncedThrough, historySyncedThrough);
    assert.match(result.reasons.join(" "), /Sync Meta campaign belum mencakup D-1.*2026-12-02/);
    assert.deepEqual(result.usedDates, []); assert.equal(result.totalSpend, null);
  }
});
