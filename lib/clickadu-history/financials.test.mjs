import assert from "node:assert/strict";
import test from "node:test";
import { calculateClickaduDailyFinancials } from "./financials.ts";

test("fixed FX is exactly 19000 and decimal-safe", () => {
  assert.deepEqual(calculateClickaduDailyFinancials("20.2542", "498581", "2026-12-31"), { spendIdr: "384829.8", profitIdr: "113751.2" });
});

test("missing sources keep derived money unknown and negative profit is preserved", () => {
  assert.deepEqual(calculateClickaduDailyFinancials(null, "10", "2026-12-31"), { spendIdr: null, profitIdr: null });
  assert.deepEqual(calculateClickaduDailyFinancials("1", null, "2026-12-31"), { spendIdr: "19000", profitIdr: null });
  assert.deepEqual(calculateClickaduDailyFinancials("1", "10000", "2026-12-31"), { spendIdr: "19000", profitIdr: "-9000" });
});

test("Clickadu uses 20k starting Jan 1, keeping null and zero distinct", () => {
  assert.deepEqual(calculateClickaduDailyFinancials("20.2542", "498581", "2027-01-01"), { spendIdr: "405084", profitIdr: "93497" });
  assert.deepEqual(calculateClickaduDailyFinancials(null, "100", "2027-01-01"), { spendIdr: null, profitIdr: null });
  assert.deepEqual(calculateClickaduDailyFinancials("0", "100", "2027-01-01"), { spendIdr: "0", profitIdr: "100" });
});
