import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { modalScrollLockStyles, modalShouldClose } from "./wl-daily-spend-modal-state.ts";

test("WL Spend modal closes only for its close controls", () => {
  assert.equal(modalShouldClose("overlay"), true);
  assert.equal(modalShouldClose("close-button"), true);
  assert.equal(modalShouldClose("keydown", "Escape"), true);
  assert.equal(modalShouldClose("content"), false);
  assert.equal(modalShouldClose("keydown", "Enter"), false);
});

test("WL Spend modal locks background scrolling without shifting the app or sidebar", () => {
  const styles = modalScrollLockStyles();
  assert.deepEqual(styles, { overflow: "hidden" });
  assert.equal("left" in styles, false);
  assert.equal("position" in styles, false);
});

test("Overview date is a button that opens the scoped WL Spend modal without changing table geometry", async () => {
  const source = await readFile(new URL("./shopee-performance-card.tsx", import.meta.url), "utf8");
  assert.match(source, /"use client"/);
  assert.match(source, /useState<string \| null>/);
  assert.match(source, /type="button"/);
  assert.match(source, /setSelectedDate\(row\.date\)/);
  assert.match(source, /WlDailySpendModal/);
  assert.match(source, /wlSpendAccountId\?: number/);
  assert.match(source, /shopeeAccountId=\{wlSpendAccountId\}/);
  assert.match(source, /wlSpendAccountId \? <button/);
  assert.match(source, /date=\{selectedDate\}/);
  assert.match(source, /key=\{selectedDate\}/);
  assert.match(source, /w-full min-w-175/);
});

test("WL Spend modal loads stored data on open and exposes loading, error, partial, missing and total states", async () => {
  const source = await readFile(new URL("./wl-daily-spend-modal.tsx", import.meta.url), "utf8");
  assert.match(source, /getWlDailySpendAction\(\{ shopeeAccountId, date \}\)/);
  assert.match(source, /let active = true/);
  assert.match(source, /active = false/);
  assert.match(source, /\.catch\(/);
  assert.match(source, /Memuat rincian/);
  assert.match(source, /role="alert"/);
  assert.match(source, /Data sebagian/);
  assert.match(source, /Tidak ada data/);
  assert.match(source, /Total Spend/);
  assert.match(source, />\+5%<\/th>/);
  assert.match(source, /Total \+5%/);
  assert.match(source, /role="dialog"/);
  assert.match(source, /aria-modal="true"/);
  assert.match(source, /modalShouldClose\("keydown", event\.key\)/);
  assert.match(source, /modalShouldClose\("overlay"\)/);
  assert.match(source, /document\.body/);
  assert.match(source, /previousFocus/);
  assert.match(source, /focusable/);
  assert.match(source, /event\.key === "Tab"/);
  assert.match(source, /\.focus\(\)/);
  assert.match(source, /hasStoredSpend/);
  assert.match(source, /hasStoredSpend \? money\(detail\.totalSpend\) : "Tidak ada data"/);
  assert.match(source, /hasStoredSpend \? money\(detail\.totalCostWithFee\) : "Tidak ada data"/);
  assert.doesNotMatch(source, /left: `-\$\{x\}px`/);
});

test("single-account page opts in to WL Spend while Overview Gabungan remains read-only", async () => {
  const [page, group] = await Promise.all([
    readFile(new URL("../../app/shopee/[id]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../overview-groups/group-report.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(page, /wlSpendAccountId=\{account\.id\}/);
  assert.doesNotMatch(group, /wlSpendAccountId/);
});
