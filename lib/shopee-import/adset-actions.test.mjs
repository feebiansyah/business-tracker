import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "../filter/sync-baseline.test.mjs";

test("the four existing authenticated import actions route to Ad Set services with unchanged upload and transaction limits", async () => {
  const events = [], form = new FormData(), confirmation = { fileSha256: "a".repeat(64), matchDigest: "b".repeat(64) };
  form.set("file", new File(["csv"], "data.csv", { type: "text/csv" }));
  const service = Object.fromEntries(["previewAdSetCommissions", "importAdSetCommissions", "previewAdSetClicks", "importAdSetClicks"].map(name => [name, async (input, deps) => {
    events.push(name); assert.equal(input.shopeeAccountId, 7); assert.equal(input.bytes.byteLength, 3);
    if (name.startsWith("import")) await deps.withTransaction(async tx => { assert.equal(tx, "tx"); });
    return { confirmation, importId: 1 };
  }]));
  const api = loadTs("app/shopee/[id]/import/actions.ts", {
    "../../../../lib/generated/prisma/client": { Prisma: { TransactionIsolationLevel: { ReadCommitted: "ReadCommitted" } } },
    "../../../../lib/prisma": { prisma: { $transaction: async (work, options) => { assert.equal(options.timeout, 30000); assert.equal(options.isolationLevel, "ReadCommitted"); return work("tx"); } } },
    "../../../../lib/auth/session": { requireUser: async () => { events.push("auth"); } },
    "../../../../lib/shopee-import/adset-import": service,
    "next/cache": { revalidatePath() {} },
  });
  assert.equal((await api.previewShopeeCommissionAction(7, form)).success, true);
  assert.equal((await api.importShopeeCommissionAction(7, confirmation, form)).success, true);
  assert.equal((await api.previewShopeeClickAction(7, form)).success, true);
  assert.equal((await api.importShopeeClickAction(7, confirmation, form)).success, true);
  assert.deepEqual(events, ["auth", "previewAdSetCommissions", "auth", "importAdSetCommissions", "auth", "previewAdSetClicks", "auth", "importAdSetClicks"]);
});
