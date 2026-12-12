import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "../filter/sync-baseline.test.mjs";

const api = () => loadTs("lib/dashboard/operational-expense.ts");
test("operational accepts nonnegative integer rupiah, trims empty to zero, enforces Decimal(15,0) boundary", () => {
  for (const [input, want] of [["", "0"], ["  ", "0"], ["00042", "42"], ["0", "0"], ["999999999999999", "999999999999999"]]) assert.equal(api().parseOperationalAmount(input), want);
  for (const bad of ["-1", "1.1", "1,5", "1e3", "NaN", "Infinity", "1000000000000000", 12, null, "Rp10", "1.000"]) assert.throws(() => api().parseOperationalAmount(bad));
});
test("safe account/date validation precedes persistence", async () => {
  const db = { shopeeAccount: { findUnique: () => { throw Error("must not query"); } } };
  for (const [id, date] of [[0, "2026-12-01"], [1, "2026-02-30"], [1, "invalid"], [1, "2026-12-01T00:00Z"]]) await assert.rejects(api().saveOperationalExpense(db, id, date, "1"));
});
test("upsert is per account/date, repeated save updates one row, readback survives replacement client", async () => {
  const stored = new Map();
  const db = {
    shopeeAccount: { findUnique: async ({ where }) => where.id === 99 ? null : { id: where.id } },
    shopeeDailyOperationalExpense: { upsert: async ({ where, create, update }) => {
      const { shopeeAccountId, date } = where.shopeeAccountId_date;
      const key = `${shopeeAccountId}:${date.toISOString().slice(0, 10)}`;
      const value = stored.has(key) ? { ...stored.get(key), ...update } : create;
      stored.set(key, value); return value;
    } },
  };
  await api().saveOperationalExpense(db, 1, "2026-12-01", "10");
  await api().saveOperationalExpense(db, 1, "2026-12-01", "20");
  await api().saveOperationalExpense(db, 2, "2026-12-01", "30");
  await api().saveOperationalExpense(db, 1, "2026-12-02", "");
  assert.equal(stored.size, 3); assert.equal(stored.get("1:2026-12-01").amount.toString(), "20"); assert.equal(stored.get("2:2026-12-01").amount.toString(), "30");
  assert.equal(stored.get("1:2026-12-02").amount.toString(), "0");
  await assert.rejects(api().saveOperationalExpense(db, 99, "2026-12-01", "10"), /Akun Shopee/);
  assert.equal(stored.size, 3);
});
test("action authenticates before writes and sanitizes database failures", async () => {
  let called = false;
  const deps = { "@/lib/auth/session": { requireUser: async () => { throw Error("login"); } }, "@/lib/prisma": { prisma: {} }, "@/lib/dashboard/operational-expense": { saveOperationalExpense: async () => { called = true; } }, "next/cache": { revalidatePath() {} } };
  const action = loadTs("app/shopee/[id]/operational-actions.ts", deps);
  await assert.rejects(action.saveOperationalExpenseAction(1, "2026-12-01", "10")); assert.equal(called, false);
  deps["@/lib/auth/session"] = { requireUser: async () => ({ id: 1 }) };
  deps["@/lib/dashboard/operational-expense"] = { saveOperationalExpense: async () => { throw Error("SQL secret"); }, OperationalValidationError: class extends Error {} };
  const result = await loadTs("app/shopee/[id]/operational-actions.ts", deps).saveOperationalExpenseAction(1, "2026-12-01", "10");
  assert.equal(result.success, false); assert.doesNotMatch(result.message, /SQL|secret/);
});
