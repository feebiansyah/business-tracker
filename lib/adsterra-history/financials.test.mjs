import assert from "node:assert/strict";
import test from "node:test";
import { calculateAdsterraDailyFinancials } from "./financials.ts";

test("Adsterra daily financials use exact fixed 19000 rate", () => {
  assert.deepEqual(calculateAdsterraDailyFinancials("20.2542", "498581", "2026-12-31"), { spendIdr: "384829.8", profitIdr: "113751.2" });
  assert.deepEqual(calculateAdsterraDailyFinancials("2", "1000", "2026-12-31"), { spendIdr: "38000", profitIdr: "-37000" });
  assert.deepEqual(calculateAdsterraDailyFinancials(null, "100", "2026-12-31"), { spendIdr: null, profitIdr: null });
  assert.deepEqual(calculateAdsterraDailyFinancials("1", null, "2026-12-31"), { spendIdr: "19000", profitIdr: null });
});

test("Adsterra uses 20k starting Jan 1, keeping null and zero distinct", () => {
  assert.deepEqual(calculateAdsterraDailyFinancials("20.2542", "498581", "2027-01-01"), { spendIdr: "405084", profitIdr: "93497" });
  assert.deepEqual(calculateAdsterraDailyFinancials(null, "100", "2027-01-01"), { spendIdr: null, profitIdr: null });
  assert.deepEqual(calculateAdsterraDailyFinancials("0", "100", "2027-01-01"), { spendIdr: "0", profitIdr: "100" });
});
