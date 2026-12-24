import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { loadTs } from "../filter/sync-baseline.test.mjs";

test("bulk report aggregates before pagination, preserves member coverage, and avoids join fanout", async () => {
  const { getGroupPerformance, getGroupReminders } = loadTs("lib/overview-groups/report.ts");
  const sql=new DatabaseSync(":memory:");
  sql.exec(`
    CREATE TABLE ShopeeAccount(id INTEGER);
    INSERT INTO ShopeeAccount VALUES(1),(2),(3),(4);
    CREATE TABLE MetaAccount(id INTEGER,shopeeAccountId INTEGER,name TEXT,accountId TEXT,status TEXT);
    CREATE TABLE Campaign(id INTEGER,metaAccountId INTEGER,metaStatus TEXT);
    CREATE TABLE MetaAccountDailySpend(metaAccountId INTEGER,date TEXT,spend NUMERIC);
    CREATE TABLE CampaignDailyMetric(campaignId INTEGER,date TEXT,commission NUMERIC,note TEXT,completed INTEGER);
    CREATE TABLE ShopeeCommissionImport(shopeeAccountId INTEGER,dateFrom TEXT,dateTo TEXT);
    CREATE TABLE MetaSyncRun(id TEXT,shopeeAccountId INTEGER);
    CREATE TABLE MetaSyncWlProgress(runId TEXT,metaAccountId INTEGER,accountId TEXT,status TEXT,phase TEXT,error TEXT);
    INSERT INTO MetaAccount VALUES(10,1,'WL A','a','ACTIVE'),(20,2,'WL B','b','INACTIVE'),(30,3,'Other','c','ACTIVE');
    INSERT INTO Campaign VALUES(1,10,'ACTIVE'),(2,10,'PAUSED'),(3,20,'PAUSED'),(4,30,'ACTIVE');
    INSERT INTO CampaignDailyMetric VALUES(1,'2026-11-01',100,' pending ',0),(2,'2026-11-01',200,' ',0),(3,'2026-11-01',300,'done',1),(4,'2026-11-01',999,'other',0);
    INSERT INTO ShopeeCommissionImport VALUES(1,'2026-11-01','2026-11-30');
  `);
  for(let i=1;i<=28;i++)sql.prepare("INSERT INTO MetaAccountDailySpend VALUES(?,?,?)").run(10,`2026-11-${String(i).padStart(2,"0")}`,100);
  sql.prepare("INSERT INTO MetaAccountDailySpend VALUES(?,?,?)").run(20,"2026-11-01",200);
  let calls=0;
  const db={$queryRaw:async(q)=>{calls++;return sql.prepare(q.sql.replaceAll("JSON_ARRAYAGG(","json_group_array(")).all(...q.values);}};
  const result=await getGroupPerformance(db,{id:7,name:"Combined",members:[{shopeeAccountId:1},{shopeeAccountId:2}]},{sort_7:"date",dir_7:"asc",pageSize_7:"25"},2);
  assert.equal(calls,2);
  assert.equal(result.performance.pagination.total,28);
  assert.equal(result.performance.days.length,25);
  assert.equal(result.performance.days[0].date,"2026-11-01");
  assert.equal(result.performance.days[0].budget,300); // not multiplied by two campaign rows
  assert.equal(result.performance.days[0].commission,600);
  assert.equal(result.performance.days[1].commission,0); // known zero from member 1; unknown member 2 is omitted
  assert.equal(result.performance.days[1].budget,100); // sum the available member, not a fabricated zero
  assert.equal(result.performance.summary.profit,-2550);
  assert.ok(Math.abs(result.performance.summary.profitPercent-(-2550/3150*100))<0.00001);
  assert.equal(result.incompleteDays,0);
  const expanded=await getGroupPerformance(db,{id:7,name:"Combined",members:[{shopeeAccountId:1},{shopeeAccountId:2},{shopeeAccountId:4}]},{sort_7:"date",dir_7:"asc",pageSize_7:"25"},2);
  assert.deepEqual(expanded.performance,result.performance); // a new account without data cannot erase history
  assert.equal(expanded.incompleteDays,0);
  const second=await getGroupPerformance(db,{id:7,name:"Combined",members:[{shopeeAccountId:1},{shopeeAccountId:2}]},{sort_7:"date",dir_7:"asc",page_7:"2"},2);
  assert.equal(second.performance.days.length,3);
  assert.equal(second.performance.days[0].date,"2026-11-26");
  const reminders=await getGroupReminders(db,[1,2]);
  assert.equal(reminders.pendingNotes,1);
  assert.deepEqual(reminders.wls.map(w=>w.id),[20]);
  assert.equal(reminders.wls[0].shopeeAccountId,2);
  sql.close();
});

test("available member spend survives missing members, all-null stays null, and summary uses existing formulas", async () => {
  const { getGroupPerformance } = loadTs("lib/overview-groups/report.ts");
  const sql=new DatabaseSync(":memory:");
  sql.exec(`
    CREATE TABLE ShopeeAccount(id INTEGER);
    INSERT INTO ShopeeAccount VALUES(1),(2),(3),(4);
    CREATE TABLE MetaAccount(id INTEGER,shopeeAccountId INTEGER);
    INSERT INTO MetaAccount VALUES(10,1),(20,2),(30,3);
    CREATE TABLE Campaign(id INTEGER,metaAccountId INTEGER);
    INSERT INTO Campaign VALUES(1,10),(2,10),(3,20),(4,30);
    CREATE TABLE MetaAccountDailySpend(metaAccountId INTEGER,date TEXT,spend NUMERIC);
    INSERT INTO MetaAccountDailySpend VALUES(10,'2026-11-13',100),(10,'2026-11-15',100),(20,'2026-11-15',200),(30,'2026-11-13',999);
    CREATE TABLE CampaignDailyMetric(campaignId INTEGER,date TEXT,commission NUMERIC);
    INSERT INTO CampaignDailyMetric VALUES(1,'2026-11-13',100),(2,'2026-11-13',100),(3,'2026-11-13',100),(1,'2026-11-14',100),(3,'2026-11-14',100),(1,'2026-11-15',300),(3,'2026-11-15',300);
    CREATE TABLE ShopeeCommissionImport(shopeeAccountId INTEGER,dateFrom TEXT,dateTo TEXT);
  `);
  let calls=0;
  const db={$queryRaw:async(q)=>{calls++;return sql.prepare(q.sql.replaceAll("JSON_ARRAYAGG(","json_group_array(")).all(...q.values);}};
  const group={id:7,name:"Combined",members:[{shopeeAccountId:1,shopeeAccount:{name:"Mira"}},{shopeeAccountId:2,shopeeAccount:{name:"Mira2"}}]};
  const result=await getGroupPerformance(db,group,{from:"2026-11-13",to:"2026-11-15",sort_7:"date",dir_7:"asc"},2);
  assert.equal(calls,2); // no extra per-member/day query
  const [partial,empty,complete]=result.performance.days;
  assert.equal(partial.budget,100);
  assert.equal(partial.costWithFee,105);
  assert.equal(partial.commission,300);
  assert.equal(partial.profit,195);
  assert.ok(Math.abs(partial.profitPercent-195/105*100)<1e-8);
  assert.equal(empty.budget,null);assert.equal(empty.costWithFee,null);assert.equal(empty.profit,null);assert.equal(empty.profitPercent,null);
  assert.equal(complete.budget,300);assert.equal(complete.commission,600);
  assert.equal(result.incompleteDays,1);
  assert.deepEqual(result.performance.summary,{budget:400,costWithFee:420,commission:900,profit:480,profitPercent:480/420*100});
  const single=await getGroupPerformance(db,group,{from:"2026-11-13",to:"2026-11-13"},2);
  assert.equal(single.performance.summary.budget,100);
  const none=await getGroupPerformance(db,group,{from:"2026-11-14",to:"2026-11-14"},2);
  assert.equal(none.performance.summary.budget,null);
  sql.close();
});

test("group sums each available metric; unknown is not zero; profit needs both totals on the same date", async () => {
  const {getGroupPerformance}=loadTs("lib/overview-groups/report.ts");
  const sql=new DatabaseSync(":memory:");
  sql.exec(`
    CREATE TABLE ShopeeAccount(id INTEGER);
    INSERT INTO ShopeeAccount VALUES(1),(2),(3);
    CREATE TABLE MetaAccount(id INTEGER,shopeeAccountId INTEGER);
    INSERT INTO MetaAccount VALUES(10,1),(20,2);
    CREATE TABLE Campaign(id INTEGER,metaAccountId INTEGER);
    INSERT INTO Campaign VALUES(1,10),(2,20);
    CREATE TABLE MetaAccountDailySpend(metaAccountId INTEGER,date TEXT,spend NUMERIC);
    INSERT INTO MetaAccountDailySpend VALUES(10,'2026-12-20',100),(20,'2026-12-20',50),(10,'2026-12-21',75),(10,'2026-12-23',0);
    CREATE TABLE CampaignDailyMetric(campaignId INTEGER,date TEXT,commission NUMERIC);
    INSERT INTO CampaignDailyMetric VALUES(1,'2026-12-20',200),(2,'2026-12-22',80),(1,'2026-12-23',0),(1,'2026-12-24',NULL);
    CREATE TABLE ShopeeCommissionImport(shopeeAccountId INTEGER,dateFrom TEXT,dateTo TEXT);
  `);
  const db={$queryRaw:async q=>sql.prepare(q.sql).all(...q.values)};
  const group={id:7,name:"Nipon",members:[1,2,3].map(shopeeAccountId=>({shopeeAccountId}))};
  const {performance,incompleteDays}=await getGroupPerformance(db,group,{sort_7:"date",dir_7:"asc"},2);
  const [partial,spendOnly,commissionOnly,zero,empty]=performance.days;
  assert.equal(partial.budget,150);assert.equal(partial.commission,200);assert.equal(partial.profit,42.5);
  assert.equal(spendOnly.budget,75);assert.equal(spendOnly.commission,null);assert.equal(spendOnly.profit,null);
  assert.equal(commissionOnly.budget,null);assert.equal(commissionOnly.commission,80);assert.equal(commissionOnly.profit,null);
  assert.equal(zero.budget,0);assert.equal(zero.commission,0);assert.equal(zero.profit,0);assert.equal(zero.profitPercent,null);
  assert.equal(empty.budget,null);assert.equal(empty.commission,null);assert.equal(empty.profit,null);
  assert.equal(incompleteDays,3);
  assert.deepEqual(performance.summary,{budget:150,costWithFee:157.5,commission:200,profit:42.5,profitPercent:42.5/157.5*100});
  sql.close();
});
