import test from "node:test";
import assert from "node:assert/strict";
import {headers,dateSerial,jakartaToday,yesterday,matchAccounts,validateSheet,plan,assertReadback} from "./validate.mjs";
const group="ABDAN",a=matchAccounts([{id:5,name:"Abdan"},{id:7,name:"Abdan 2"},{id:14,name:"ABdan3"}],group);
const template=[headers(group),...["2026-12-28","2026-12-29","2026-12-30","2026-12-31","2027-01-01","2027-01-02"].map(d=>[dateSerial(d)])];
const record=(date="2026-12-28",spend=123)=>({accountId:5,date,spend});
test("Jakarta yesterday across midnight and year",()=>{
 assert.equal(jakartaToday(new Date("2026-12-31T17:00:00Z")),"2027-01-01");
 assert.equal(yesterday(new Date("2026-12-31T17:00:00Z")),"2026-12-31");
 assert.equal(yesterday(new Date("2027-01-02T01:00:00Z")),"2027-01-01");
});
test("exact account names, no duplicates",()=>{assert.equal(a[2].id,14);assert.throws(()=>matchAccounts([{id:5,name:"Abdan"}],group));assert.throws(()=>matchAccounts([...a,{id:22,name:"Abdan"}],group));});
test("date and header mismatch stop writes",()=>{assert.throws(()=>validateSheet([headers(group),template[2]],group));assert.throws(()=>validateSheet(template,"NIPON"));});
test("write only H-1, clear only exact trial values",()=>{
 const input=structuredClone(template);input[6].push(600700,970509,48525);
 const p=plan(group,input,a,[record()], "2027-01-01");
 assert.equal(p.cells.filter(x=>x.clear).length,3);assert.equal(p.expected[6][1],"");assert.equal(p.expected[1][1],123);
 assert.throws(()=>plan(group,input,a,[record("2027-01-02")],"2027-01-01"));
 input[6][1]=1;assert.throws(()=>plan(group,input,a,[record()],"2027-01-01"));
});
test("write updates existing changed budget, preserve missing and genuine zero",()=>{
 const input=structuredClone(template);input[1].push(111,222);
 const p=plan(group,input,a,[record("2026-12-28",0)],"2027-01-01");
 assert.equal(p.expected[1][1],0);assert.equal(p.expected[1][2],222);
 assert.equal(plan(group,p.expected,a,[record("2026-12-28",0)],"2027-01-01").cells.length,0);
});
test("open-ended dates grow only as required",()=>{
 const p=plan(group,template,a,[record("2027-01-03")],"2027-01-03");
 assert.equal(p.expected.at(-1)[0],dateSerial("2027-01-03"));assert.equal(p.expected.at(-1)[1],123);assert.equal(p.cells.filter(x=>x.newDate).length,1);
 assertReadback(p.expected,p.expected,group);
 const bad=structuredClone(p.expected);bad[1][1]=3;assert.throws(()=>assertReadback(bad,p.expected,group));
});
