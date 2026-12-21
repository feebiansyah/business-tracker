import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Clickadu overview sums available OLD and NEW campaign metrics per day", async () => {
  const source = await readFile(new URL("./clickadu-overview.ts", import.meta.url), "utf8");
  const view = await readFile(new URL("../../components/dashboard/shopee-clickadu-overview.tsx", import.meta.url), "utf8");

  assert.match(source, /summary_base AS \([\s\S]*SUM\(metric\.spendUsd\)[\s\S]*SUM\(metric\.commissionIdr\)/);
  assert.match(source, /\(SELECT spendUsd FROM summary_base\) AS spendUsd/);
  assert.match(source, /\(SELECT commissionIdr FROM summary_base\) AS commissionIdr/);
  assert.match(source, /SELECT metric\.date,[\s\S]*SUM\(metric\.spendUsd\) AS spendUsd,[\s\S]*SUM\(metric\.commissionIdr\) AS commissionIdr/);
  assert.doesNotMatch(source, /COUNT\(metric\.spendUsd\) = \(SELECT COUNT\(\*\) FROM scoped_configs\)/);
  assert.doesNotMatch(source, /COUNT\(metric\.commissionIdr\) = \(SELECT COUNT\(\*\) FROM scoped_configs\)/);
  assert.match(view, /nilai hanya kosong jika tidak tersedia pada semua campaign/);
});
