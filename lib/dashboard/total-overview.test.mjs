import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "../filter/sync-baseline.test.mjs";

const api = () => loadTs("lib/dashboard/total-overview.ts");
const source = (name, spend, cost, commission, complete = true) => ({ name, spend, cost, commission, complete });
const row = (sources, operational = "0", date = "2026-12-01") => ({ date, sources, operational });

test("three sources sum Decimal money; Meta cost includes existing 5%, traffic no extra fee", () => {
  const value = api().calculateTotalDay(row([source("Meta", "100", "105", "150"), source("Clickadu", "19000", "19000", "21000"), source("Adsterra", "38000", "38000", "40000")], "1000"));
  assert.equal(value.spend, "57100"); assert.equal(value.cost, "57105"); assert.equal(value.commission, "61150");
  assert.equal(value.profit, "3045"); assert.equal(value.operational, "1000");
  assert.equal(value.profitPercent, "5.2405128646415971087");
});
test("zero denominator, zero and negative profit; exact small decimals", () => {
  assert.equal(api().calculateTotalDay(row([source("Meta", "0", "0", "0")])).profitPercent, null);
  assert.equal(api().calculateTotalDay(row([source("Meta", "100", "105", "105")])).profit, "0");
  assert.equal(api().calculateTotalDay(row([source("Meta", "100", "105", "0")])).profit, "-105");
  assert.equal(api().calculateTotalDay(row([source("A", ".1", ".1", ".3"), source("B", ".2", ".2", ".4")])).profit, "0.4");
});
test("summary ROI uses aggregate cost plus operational, never average daily percentages", () => {
  const days = [row([source("Meta", "100", "105", "210")], "0"), row([source("Meta", "900", "945", "945")], "50", "2026-12-02")].map(api().calculateTotalDay);
  const summary = api().summarizeTotalDays(days);
  assert.equal(summary.spend, "1000"); assert.equal(summary.cost, "1050"); assert.equal(summary.commission, "1155"); assert.equal(summary.operational, "50");
  assert.equal(summary.profit, "55"); assert.equal(summary.profitPercent, "5");
});
test("missing configured data keeps known sums and operational but never publishes final profit", () => {
  const day = api().calculateTotalDay(row([source("Meta", "100", "105", "150"), source("Clickadu", "19000", "19000", null, false)], "20"));
  assert.equal(day.spend, "19100"); assert.equal(day.commission, "150"); assert.equal(day.profit, null); assert.equal(day.profitPercent, null); assert.deepEqual(day.incompleteSources, ["Clickadu"]);
  const summary = api().summarizeTotalDays([day]);
  assert.equal(summary.profit, null); assert.equal(summary.operational, "20");
});
test("unconfigured source is omitted, all unknown amounts remain null, default operational is zero", () => {
  const known = api().calculateTotalDay(row([source("Meta", "1", "1.05", "2")]));
  assert.equal(known.profit, "0.95"); assert.deepEqual(known.incompleteSources, []);
  const missing = api().calculateTotalDay(row([source("Meta", null, null, null, false)]));
  assert.equal(missing.spend, null); assert.equal(missing.commission, null); assert.equal(missing.operational, "0");
  assert.equal(api().summarizeTotalDays([]).profit, null);
});
