import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "../filter/sync-baseline.test.mjs";
const api = () => loadTs("lib/dashboard/operational-expense.ts");
test("nonnegative whole rupiah and Decimal(15,0) boundary are validated; empty is zero", () => {
  for (const [input, want] of [["", "0"], ["  ", "0"], ["00042", "42"], ["999999999999999", "999999999999999"]]) assert.equal(api().parseOperationalAmount(input), want);
  for (const bad of ["-1", "1.1", "1,5", "1e3", "NaN", "Infinity", "1000000000000000", 12, null, "Rp10", "1.000"]) assert.throws(() => api().parseOperationalAmount(bad));
});
test("one update per save persists an account-global value without affecting another account", async () => {
  const stored = new Map([[1, "0"], [2, "30"]]); const updates = [];
  const db = { shopeeAccount: { update: async args => {
    updates.push(args); assert.deepEqual(Object.keys(args.where), ["id"]); assert.deepEqual(Object.keys(args.data), ["operationalAmount"]);
    if (!stored.has(args.where.id)) throw Object.assign(new Error("missing"), { code: "P2025" });
    stored.set(args.where.id, args.data.operationalAmount.toString()); return { operationalAmount: args.data.operationalAmount };
  } } };
  assert.equal(await api().saveOperationalExpense(db, 1, "10"), "10"); assert.equal(await api().saveOperationalExpense(db, 1, "20"), "20");
  assert.equal(stored.get(1), "20"); assert.equal(stored.get(2), "30"); assert.equal(updates.length, 2); assert.equal(stored.size, 2);
  assert.equal(await api().saveOperationalExpense(db, 1, ""), "0"); await assert.rejects(api().saveOperationalExpense(db, 99, "10"), /Akun Shopee/);
  const before = updates.length; for (const [id, value] of [[0, "1"], [1, "-1"], [1, "1.5"]]) await assert.rejects(api().saveOperationalExpense(db, id, value)); assert.equal(updates.length, before);
});
test("action authenticates first, forwards no date, returns saved value and sanitizes failures", async () => {
  let called = false;
  const deps = { "@/lib/auth/session": { requireUser: async () => { throw Error("login"); } }, "@/lib/prisma": { prisma: {} }, "@/lib/dashboard/operational-expense": { saveOperationalExpense: async (...args) => { called = true; assert.equal(args.length, 3); assert.equal(args[2], "10"); return "10"; } }, "next/cache": { revalidatePath() {} } };
  await assert.rejects(loadTs("app/shopee/[id]/operational-actions.ts", deps).saveOperationalExpenseAction(1, "10")); assert.equal(called, false);
  deps["@/lib/auth/session"] = { requireUser: async () => ({ id: 1 }) };
  assert.equal((await loadTs("app/shopee/[id]/operational-actions.ts", deps).saveOperationalExpenseAction(1, "10")).amount, "10");
  deps["@/lib/dashboard/operational-expense"] = { saveOperationalExpense: async () => { throw Error("SQL secret"); }, OperationalValidationError: class extends Error {} };
  const failed = await loadTs("app/shopee/[id]/operational-actions.ts", deps).saveOperationalExpenseAction(1, "10"); assert.equal(failed.success, false); assert.doesNotMatch(failed.message, /SQL|secret/);
});
