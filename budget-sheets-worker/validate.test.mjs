import test from "node:test";
import assert from "node:assert/strict";
import {matchAccounts,validateSheet,jakartaToday,validateSpend} from "./validate.mjs";
const serial = day => (Date.parse(day+"T00:00:00Z")-Date.UTC(1899,11,30))/86400000;
const headers=["Tanggal","ABDAN","ABDAN2","ABDAN3"];
const accounts=matchAccounts([{id:1,name:"Abdan"},{id:2,name:"Abdan 2"},{id:3,name:"ABDAN3"}]);
test("exact account mapping; no guesses or duplicates",()=>{
  assert.deepEqual(accounts.map(a=>a.id),[1,2,3]);
  assert.throws(()=>matchAccounts([{id:1,name:"Abdan"}]));
  assert.throws(()=>matchAccounts([...accounts,{id:4,name:"Abdan"}]));
});
test("typed sheet dates and headers, no duplicate or gap",()=>{
  assert.equal(validateSheet([headers,[serial("2026-12-28")],[serial("2026-12-29"),0]])[1].date,"2026-12-29");
  assert.throws(()=>validateSheet([headers,[serial("2026-12-28")],[serial("2026-12-28")]]));
  assert.throws(()=>validateSheet([headers,[serial("2026-12-28")],[serial("2026-12-30")]]));
  assert.throws(()=>validateSheet([["Tanggal","AB","ABDAN2","ABDAN3"],[serial("2026-12-28")]]));
  assert.throws(()=>validateSheet([headers,[serial("2026-12-27")]]));
});
test("year change and Jakarta midnight",()=>{
  assert.equal(jakartaToday(new Date("2026-12-31T17:01:00Z")),"2027-01-01");
  const dates=["2026-12-28","2026-12-29","2026-12-30","2026-12-31","2027-01-01"];
  assert.equal(validateSheet([headers,...dates.map(d=>[serial(d)])]).at(-1).date,"2027-01-01");
});
test("spend validation preserves cents and zeros, rejects duplicates and out-of-range",()=>{
  const r={accountId:1,date:"2026-12-28",spend:"12.34"};
  assert.equal(validateSpend([r],accounts,"2027-01-01")[0].spend,12.34);
  assert.equal(validateSpend([{...r,spend:"0.00"}],accounts,"2027-01-01")[0].spend,0);
  assert.throws(()=>validateSpend([r,r],accounts,"2027-01-01"));
  assert.throws(()=>validateSpend([{...r,date:"2026-12-27"}],accounts,"2027-01-01"));
  assert.throws(()=>validateSpend([{...r,spend:null}],accounts,"2027-01-01"));
});
