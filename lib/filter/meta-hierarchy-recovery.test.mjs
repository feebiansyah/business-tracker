import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { loadTs } from "./sync-baseline.test.mjs";

test("create-only recovery preserves normal Campaign persistence and cannot update a competing row", async () => {
  const { upsertCampaignMetadata } = loadTs("lib/filter/persistence.ts", { "@/lib/prisma": { prisma: {} } });
  const calls = [], db = { campaign: { upsert: async args => { calls.push(args); return { id: 9, ...args.create }; } } };
  const input = { metaCampaignId: "123", name: "Archived", metaAccountId: 25, startTime: null, metaStatus: "ARCHIVED", effectiveStatus: "ARCHIVED", effectiveDailyBudget: null, budgetSource: "UNRESOLVED" };
  await upsertCampaignMetadata(input, db);
  assert.equal(calls[0].update.metaAccountId, 25); assert.equal(calls[0].update.name, "Archived");
  await upsertCampaignMetadata(input, db, { createOnly: true });
  assert.deepEqual(calls[1].update, {});
  assert.deepEqual(calls[1].create, calls[0].create);
  assert.equal(calls[1].create.effectiveDailyBudget, null);
  assert.equal(calls[1].create.firstDeliveryEligible, true);
});

test("recovery failure reasons keep stage and numeric codes without raw messages or unsafe IDs", () => {
  const { MetaHierarchyRecoveryError } = loadTs("lib/filter/meta-hierarchy-recovery.ts");
  const error = new MetaHierarchyRecoveryError("PARENT_LOOKUP", "123", "456", { code: 100, subcode: 33, message: "secret token https://private" });
  assert.match(error.message, /PARENT_LOOKUP.*456.*100.*33/);
  assert.doesNotMatch(error.message, /secret|token|private/);
  const invalid = new MetaHierarchyRecoveryError("PARENT_IDENTITY", "https://private", "https://private", { code: "token", subcode: "secret" });
  assert.doesNotMatch(invalid.message, /https|private|token|secret/);
});

test("parent recovery leaves schema, UI, Overview, financial formulas, importer and scheduler unchanged", () => {
  for (const path of ["prisma", "app", "components", "lib/dashboard", "lib/overview-groups", "lib/filter/metrics.ts", "lib/filter/rules.ts", "lib/filter/campaign-modes.ts", "lib/filter/meta-sync-scheduler.ts", "lib/shopee-import", "lib/shopee-click-import"]) {
    assert.equal(execFileSync("git", ["diff", "f0217733e4281cc79cd8be17fc94c47ea59df4e8", "--", path], { encoding: "utf8" }), "", path);
  }
});
