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
function harness() {
  const slots = [], effects = [], requests = [], listeners = new Map();
  let cursor = 0, writes = 0, closed = 0;
  const original = { document: globalThis.document, window: globalThis.window, HTMLElement: globalThis.HTMLElement };
  class Element {
    isConnected = true;
    focus() { document.activeElement = this; }
  }
  const previousFocus = new Element(), first = new Element(), last = new Element();
  const panel = { contains: element => element === first || element === last, querySelectorAll: () => [first, last] };
  globalThis.HTMLElement = Element;
  globalThis.document = { body: { style: { overflow: "auto", position: "", top: "", left: "", width: "", paddingRight: "" } }, documentElement: { style: { overflow: "auto" }, clientWidth: 1000 }, activeElement: previousFocus,
    addEventListener: (name, handler) => listeners.set(name, handler), removeEventListener: name => listeners.delete(name) };
  globalThis.window = { scrollX: 20, scrollY: 100, innerWidth: 1015, getComputedStyle: () => ({ paddingRight: "0px" }), scrollTo: () => {} };
  const transition = callback => { void callback(); };
  const react = { ...React,
    useState: initial => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], value => { writes++; slots[index] = typeof value === "function" ? value(slots[index]) : value; }];
    },
    useRef: initial => { const index = cursor++; return slots[index] ??= { current: initial }; },
    useTransition: () => [false, transition],
    useEffect: (callback, deps) => {
      const index = cursor++, previous = slots[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) effects.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: callback() }; });
    },
  };
  const { AdSetHistoryModal } = loadTs("components/filter/adset-history-modal.tsx", {
    react,
    "@/app/shopee/[id]/filter/adset-actions": { getAdSetHistoryAction: (...args) => new Promise((resolve, reject) => requests.push({ args, resolve, reject })) },
    "./adset-daily-detail.tsx": { AdSetDailyDetail: () => null },
  });
  const props = { mode: "filter", shopeeAccountId: 7, campaignId: 41, adSetId: 11, adSetName: "Set 11", onClose: () => { closed++; } };
  return {
    props, requests, listeners, first, last, previousFocus,
    get writes() { return writes; }, get closed() { return closed; },
    render() {
      cursor = 0;
      const tree = AdSetHistoryModal(props);
      tree.props.children.props.ref.current = panel;
      nodes(tree, node => node.props?.["aria-label"] === "Tutup modal")[0].props.ref.current = first;
      effects.splice(0).forEach(run => run());
      return tree;
    },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
    restore() { Object.assign(globalThis, original); },
  };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const result = (id, page = 1) => ({ success: true, data: { adSet: { id, name: `Set ${id}`, metaAdSetId: `set-${id}`, status: null, budget: null, startDate: null, totalSpend: null }, campaign: { id: 41, name: "Campaign", wlName: "WL" }, dailyMetrics: [{ id, date: "2026-12-01", spend: null }], state: { sort: "date", dir: "asc", page, pageSize: 25 }, pagination: { total: 61, page, pageCount: 3, pageSize: 25 } } });

test("modal paginates on the server, hides stale data and ignores superseded/unmounted responses", async () => {
  const h = harness();
  try {
    let tree = h.render();
    assert(nodes(tree, node => node.props?.role === "status").length);
    assert.deepEqual(h.requests[0].args.slice(0, 4), [7, "filter", 41, 11]);
    h.requests[0].resolve(result(11)); await tick();
    tree = h.render();
    let table = nodes(tree, node => node.props?.detail)[0];
    assert.equal(table.props.detail.dailyMetrics[0].id, 11);
    table.props.onChange({ page: 2 });
    tree = h.render();
    assert.equal(nodes(tree, node => node.props?.detail).length, 0, "old page hidden while next page loads");
    assert.equal(h.requests[1].args[4].page, 2);
    h.props.adSetId = 12; h.props.adSetName = "Set 12";
    h.render();
    h.requests[2].resolve(result(12)); await tick();
    h.requests[1].resolve(result(11, 2)); await tick();
    tree = h.render();
    table = nodes(tree, node => node.props?.detail)[0];
    assert.equal(table.props.detail.dailyMetrics[0].id, 12);
    table.props.onChange({ page: 3 }); h.render();
    const before = h.writes;
    h.unmount();
    h.requests[3].resolve(result(12, 3)); await tick();
    assert.equal(h.writes, before);
  } finally { h.unmount(); h.restore(); }
});

test("modal restores focus/scroll lock, traps Tab, closes on Escape/overlay and reports read failures", async () => {
  const h = harness();
  try {
    const tree = h.render();
    assert.equal(document.body.style.position, "fixed");
    assert.equal(document.activeElement, h.first);
    let prevented = 0;
    h.listeners.get("keydown")({ key: "Tab", shiftKey: true, preventDefault() { prevented++; } });
    assert.equal(document.activeElement, h.last);
    h.listeners.get("keydown")({ key: "Tab", shiftKey: false, preventDefault() { prevented++; } });
    assert.equal(document.activeElement, h.first);
    assert.equal(prevented, 2);
    tree.props.children.props.onClick({ stopPropagation() { prevented++; } });
    assert.equal(h.closed, 0);
    tree.props.onClick();
    h.listeners.get("keydown")({ key: "Escape", preventDefault() {} });
    assert.equal(h.closed, 2);
    h.requests[0].reject(new Error("network")); await tick();
    assert(nodes(h.render(), node => node.props?.role === "alert").length);
    h.unmount();
    assert.equal(document.body.style.position, "");
    assert.equal(document.body.style.overflow, "auto");
    assert.equal(document.documentElement.style.overflow, "auto");
    assert.equal(document.activeElement, h.previousFocus);
    assert.equal(h.listeners.size, 0);
  } finally { h.restore(); }
});
