import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "../filter/sync-baseline.test.mjs";
const api = () => loadTs("lib/dashboard/total-overview.ts");
const source = (name, spend, cost, commission) => ({ name, spend, cost, commission });
const row = (sources, operational = "0", date = "2026-12-01") => ({ date, sources, operational });
test("three sources sum Decimal money with Meta fee and daily operational", () => {
  const value = api().calculateTotalDay(row([source("Meta", "100", "105", "150"), source("Clickadu", "19000", "19000", "21000"), source("Adsterra", "38000", "38000", "40000")], "1000"));
  assert.equal(value.spend, "57100"); assert.equal(value.cost, "57105"); assert.equal(value.commission, "61150"); assert.equal(value.profit, "3045"); assert.equal(value.profitPercent, "5.2405128646415971087");
});
test("some commission available permits profit, all source commissions null do not create a loss", () => {
  const value = api().calculateTotalDay(row([source("Meta", "100", "105", "210"), source("Clickadu", null, null, null), source("Adsterra", null, null, null)], "50"));
  assert.equal(value.profit, "55"); assert.equal(value.profitPercent, "35.483870967741935484"); assert.equal("incompleteSources" in value, false);
  const unknown = api().calculateTotalDay(row([source("Meta", null, null, null)], "100"));
  assert.equal(unknown.spend, "0"); assert.equal(unknown.commission, null); assert.equal(unknown.profit, null); assert.equal(unknown.profitPercent, null);
});
test("same global amount applies to all dates; summary uses total cost plus operational, not average ROI", () => {
  const days = [row([source("Meta", "100", "105", "210")], "50"), row([source("Meta", "900", "945", "945")], "50", "2026-12-02")].map(api().calculateTotalDay);
  const total = api().summarizeTotalDays(days);
  assert.deepEqual(days.map(day => day.operational), ["50", "50"]); assert.equal(total.operational, "100"); assert.equal(total.profit, "5"); assert.equal(total.profitPercent, "0.43478260869565217391");
});
test("stored zero commission is valid, zero denominator has no percentage; small Decimal amounts remain exact", () => {
  const zero = api().calculateTotalDay(row([source("Meta", "100", "105", "0")], "50")); assert.equal(zero.commission, "0"); assert.equal(zero.profit, "-155"); assert.equal(zero.profitPercent, "-100");
  assert.equal(api().calculateTotalDay(row([source("Meta", "0", "0", "0")])).profitPercent, null); assert.equal(api().calculateTotalDay(row([source("Meta", "0", "0", "0")])).profit, "0");
  assert.equal(api().summarizeTotalDays([]).operational, "0"); assert.equal(api().summarizeTotalDays([]).profitPercent, null);
  assert.equal(api().calculateTotalDay(row([source("A", ".1", ".1", ".3"), source("B", ".2", ".2", ".4")])).profit, "0.4");
});
test("full-range summary includes all spend but only dates with commission in profit, operational and ROI denominator", () => {
  const days = [row([source("Meta", "100", "105", "210")], "50"), row([source("Meta", "1000", "1050", null)], "50", "2026-12-02")].map(api().calculateTotalDay);
  const total = api().summarizeTotalDays(days);
  assert.equal(total.spend, "1100"); assert.equal(total.cost, "1155"); assert.equal(total.commission, "210"); assert.equal(total.operational, "50"); assert.equal(total.profit, "55"); assert.equal(total.profitPercent, "35.483870967741935484");
  const none = api().summarizeTotalDays([days[1]]); assert.equal(none.spend, "1000"); assert.equal(none.operational, "0"); assert.equal(none.commission, null); assert.equal(none.profit, null); assert.equal(none.profitPercent, null);
});
