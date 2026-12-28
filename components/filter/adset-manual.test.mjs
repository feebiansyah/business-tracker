import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { loadTs } from "../../lib/filter/sync-baseline.test.mjs";

const require = createRequire(import.meta.url), React = require("react");
function nodes(tree, predicate) {
  if (!tree || typeof tree !== "object") return [];
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, predicate));
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}
function fixture(success = true) {
  const values = [], calls = []; let cursor = 0, task;
  const { AdSetManualCells } = loadTs("components/filter/adset-manual-cells.tsx", {
    react: { ...React, useState: initial => { const i = cursor++; if (!(i in values)) values[i] = initial; return [values[i], value => { values[i] = value; }]; }, useTransition: () => [false, work => { task = work(); }] },
    "next/navigation": { useRouter: () => ({ refresh() { calls.push("refresh"); } }) },
    "@/app/shopee/[id]/filter/adset-actions": { updateAdSetDailyMetricManualAction: async (...args) => { calls.push(args); return { success, message: success ? "Tersimpan" : "Gagal menyimpan" }; } },
  });
  const row = { id: 5, date: "2026-12-01", note: "old note", completed: false };
  return { calls, row, render: () => { cursor = 0; return AdSetManualCells({ mode: "off-fix", shopeeAccountId: 7, campaignId: 41, adSetId: 11, row }); }, wait: () => task };
}

test("compact Ad Set note saves on blur and completion saves on checkbox using only the Ad Set action", async () => {
  const h = fixture(); let tree = h.render();
  let input = nodes(tree, n => n.type === "input" && n.props.type !== "checkbox")[0];
  assert.equal(input.props.placeholder, "Tambahkan note"); assert.equal(input.props.maxLength, 2000);
  assert.match(input.props.className, /min-w-28 max-w-44/);
  input.props.onChange({ target: { value: "new note" } });
  tree = h.render(); input = nodes(tree, n => n.type === "input" && n.props.type !== "checkbox")[0];
  input.props.onBlur({ currentTarget: { value: "new note" } }); await h.wait();
  assert.deepEqual(h.calls[0], [7, "off-fix", 41, 11, 5, "new note", false]);
  tree = h.render();
  const checkbox = nodes(tree, n => n.props?.type === "checkbox")[0];
  assert.equal(checkbox.props["aria-label"], "Selesai 2026-12-01");
  checkbox.props.onChange({ target: { checked: true } }); await h.wait();
  assert.deepEqual(h.calls[2], [7, "off-fix", 41, 11, 5, "new note", true]);
  assert.equal(nodes(h.render(), n => n.props?.type === "checkbox")[0].props.checked, true);
});

test("manual save failure displays existing error feedback without refreshing", async () => {
  const h = fixture(false);
  nodes(h.render(), n => n.type === "input" && n.props.type !== "checkbox")[0].props.onBlur({ currentTarget: { value: "retry note" } });
  await h.wait();
  assert.equal(h.calls.length, 1);
  assert.equal(nodes(h.render(), n => n.type === "span")[0].props.children, "Gagal menyimpan");
});
