import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "../filter/sync-baseline.test.mjs";
const api = () => loadTs("lib/dashboard/total-overview-params.ts");
const rows = () => Array.from({ length: 61 }, (_, i) => ({ date: new Date(Date.UTC(2026,9,i+1)).toISOString().slice(0,10), spend: String(i), cost: String(i), commission: i % 2 === 0 ? null : String(i), operational: "50", profit: i % 2 === 0 ? null : String(i), profitPercent: i % 2 === 0 ? null : String(i) }));
test("Total URL defaults/validation match Meta page sizes and reject unsafe values", () => {
  assert.deepEqual(api().parseTotalOverviewParams({}), { sort: "date", dir: "desc", page: 1, pageSize: 25 });
  assert.deepEqual(api().parseTotalOverviewParams({ totalSort: "DROP", totalDir: "bad", totalPage: "1.5", totalPageSize: "200" }), { sort: "date", dir: "desc", page: 1, pageSize: 25 });
  for (const size of [25,50,100]) assert.equal(api().parseTotalOverviewParams({ totalPageSize: String(size) }).pageSize,size);
});
test("all seven sort keys support stable date tie-break, nulls last in both directions, and no input mutation", () => {
  const data = rows(), snapshot = JSON.stringify(data);
  for (const sort of ["date","spend","cost","operational","commission","profit","profitPercent"]) for (const dir of ["asc","desc"]) {
    const result = api().getTotalOverviewPage(data, { sort, dir, page: 1, pageSize: 100 });
    const known = result.days.filter(row => row[sort] !== null), missing = result.days.filter(row => row[sort] === null);
    assert.deepEqual(result.days.slice(known.length), missing);
    if(sort === "operational") assert.equal(result.days[0].date,"2026-11-30");
    else { const first = known[0][sort], last = known.at(-1)[sort]; assert.equal(dir === "asc" ? first <= last : first >= last, true); }
  }
  assert.equal(JSON.stringify(data),snapshot);
});
test("sorting is numeric Decimal not lexicographic and equal values use descending dates", () => {
  const data = [{ ...rows()[0], date:"2026-12-01", spend:"100" },{ ...rows()[1], date:"2026-12-02", spend:"2" },{ ...rows()[2], date:"2026-12-03", spend:"2" }];
  assert.deepEqual(api().getTotalOverviewPage(data,{sort:"spend",dir:"asc",page:1,pageSize:25}).days.map(row=>row.date),["2026-12-03","2026-12-02","2026-12-01"]);
});
test("sort precedes slicing; clamp, page ranges and next/previous preserve all data", () => {
  const data = rows(); const result = api().getTotalOverviewPage(data, { sort:"spend", dir:"desc", page:2,pageSize:25 });
  assert.equal(result.days.length,25); assert.equal(result.days[0].spend,"35"); assert.deepEqual(result.pagination,{page:2,pageSize:25,total:61,pageCount:3,from:26,to:50});
  const clamped = api().getTotalOverviewPage(data,{sort:"date",dir:"desc",page:999,pageSize:25}); assert.equal(clamped.pagination.page,3); assert.equal(clamped.days.length,11);
  assert.equal(api().getTotalOverviewPage([],{sort:"date",dir:"desc",page:9,pageSize:25}).pagination.page,1);
});
test("Total changes preserve provider params/date filters, force Total tab, reset page only for sort/size", () => {
  const initial = {sort:"date",dir:"desc",page:3,pageSize:25};
  for(const change of [{sort:"profit",dir:"asc"},{pageSize:50}]) assert.equal(api().withTotalOverviewChange(initial,change).page,1);
  const state = api().withTotalOverviewChange(initial,{page:2}); assert.equal(state.page,2);
  const preserved = "from=2026-12-01&to=2026-12-31&sort_1=commission&dir_1=asc&page_1=2&clickaduPage=4&adsterraSort=profit&overviewTab=meta";
  const search = api().totalOverviewParamsToSearch(state,preserved);
  for(const [key,value] of new URLSearchParams(preserved)) if(key!=="overviewTab") assert.equal(search.get(key),value);
  assert.equal(search.get("overviewTab"),"total"); assert.equal(search.get("totalPage"),"2");
});
