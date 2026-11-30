import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("WL daily Spend action is authenticated, strictly validated, read-only, and delegates to stored data", async () => {
  const source = await readFile(new URL("../../app/shopee/[id]/overview-actions.ts", import.meta.url), "utf8");
  assert.match(source, /"use server"/);
  assert.match(source, /requireUser\(\{ readOnly: true \}\)/);
  assert.match(source, /Object\.keys/);
  assert.match(source, /Number\.isSafeInteger/);
  assert.match(source, /parseIsoDate/);
  assert.match(source, /getWlDailySpend\(prisma/);
  assert.match(source, /Rincian Spend per WL gagal dimuat/);
  assert.doesNotMatch(source, /MetaGraph|MetaClient|syncMeta|\.create\(|\.update\(|\.upsert\(|\.delete\(/);
});
