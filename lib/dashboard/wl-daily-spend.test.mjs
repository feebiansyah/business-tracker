import assert from "node:assert/strict";
import test from "node:test";
import { getWlDailySpend, parseIsoDate } from "./wl-daily-spend.ts";
import { DatabaseSync } from "node:sqlite";
import { loadTs } from "../filter/sync-baseline.test.mjs";

function fixture() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`
    CREATE TABLE MetaAccount(id INTEGER PRIMARY KEY,name TEXT,status TEXT,shopeeAccountId INTEGER);
    CREATE TABLE Campaign(id INTEGER PRIMARY KEY,metaAccountId INTEGER);
    CREATE TABLE MetaAccountDailySpend(metaAccountId INTEGER,date TEXT,spend NUMERIC);
    CREATE TABLE CampaignDailyMetric(campaignId INTEGER,date TEXT,commission NUMERIC);
    CREATE TABLE ShopeeCommissionImport(shopeeAccountId INTEGER,dateFrom TEXT,dateTo TEXT);
    INSERT INTO MetaAccount VALUES(1,'A','ACTIVE',7),(2,'B','INACTIVE',7),(3,'C','ACTIVE',7),(4,'D','UNAVAILABLE',7),(5,'E','ACTIVE',7),(6,'F','ACTIVE',7),(99,'Other','ACTIVE',8);
    INSERT INTO Campaign VALUES(1,1),(2,1),(3,2),(4,3),(5,4),(6,5),(99,99);
    INSERT INTO MetaAccountDailySpend VALUES(1,'2026-11-30',100),(2,'2026-11-30',300),(3,'2026-11-30',0),(5,'2026-11-30',100),(99,'2026-11-30',999);
    INSERT INTO CampaignDailyMetric VALUES(1,'2026-11-30',80),(2,'2026-11-30',130),(3,'2026-11-30',100),(4,'2026-11-30',0),(5,'2026-11-30',50),(6,'2026-11-30',105),(99,'2026-11-30',999),(4,'2026-11-29',0);
    INSERT INTO ShopeeCommissionImport VALUES(7,'2026-11-30','2026-11-30'),(8,'2026-11-29','2026-11-30');
  `);
  const calls = [];
  const db = {
    $queryRaw: async query => {
      calls.push(query);
      return sql.prepare(query.sql).all(...query.values.map(value => value instanceof Date ? value.toISOString().slice(0,10) : value));
    },
  };
  return { sql, db, calls };
}

test("WL commission sums its campaigns once, keeps all WL statuses and isolates Shopee/date scope",async()=>{
  const h=fixture();
  try {
    const result=await getWlDailySpend(h.db,7,"2026-11-30");
    assert.deepEqual(result.rows.map(row=>row.metaAccountId),[1,2,3,4,5,6]);
    assert.equal(result.rows[0].commission,"210");
    assert.equal(result.rows[1].commission,"100");
    assert.equal(result.rows[0].spend,"100");
    assert.equal(result.rows[0].costWithFee,"105");
    assert.equal(result.rows[0].profit,"105");
    assert.equal(result.rows[0].profitPercent,"100");
    assert.equal(result.rows[1].profit,"-215");
    assert.equal(Number(result.rows[1].profitPercent).toFixed(4),"-68.2540");
    assert.equal(result.rows[2].spend,"0");assert.equal(result.rows[2].commission,"0");
    assert.equal(result.rows[2].profit,"0");assert.equal(result.rows[2].profitPercent,null);
    assert.equal(result.rows[3].spend,null);assert.equal(result.rows[3].profit,null);assert.equal(result.rows[3].profitPercent,null);
    assert.equal(result.rows[4].profit,"0");assert.equal(result.rows[4].profitPercent,"0");
    assert.equal(result.rows[5].commission,"0"); // account/date import covers a WL with no metric
    assert.equal(h.calls.length,1); // one bulk read, no campaign/WL loop query
  }finally{h.sql.close();}
});

test("unimported commission stays unknown; a stored zero or same-account import is real zero",async()=>{
  const h=fixture();
  try{
    const result=await getWlDailySpend(h.db,7,"2026-11-29");
    assert.equal(result.rows[0].commission,null); // other account import cannot cover this date
    assert.equal(result.rows[0].profit,null);
    assert.equal(result.rows[2].commission,"0"); // stored commission remains authoritative, like Overview
    assert.equal(result.totalSpend,null);assert.equal(result.totalCostWithFee,null);
    assert.equal(result.totalProfit,null);assert.equal(result.totalProfitPercent,null);
    const none=await getWlDailySpend(h.db,7,"2026-11-28");
    assert.equal(none.totalCommission,null);
    assert.equal(none.rows.length,6);
  }finally{h.sql.close();}
});

test("footer recomputes profit and percent from aggregate available totals, matching Overview",async()=>{
  const h=fixture();
  try{
    const result=await getWlDailySpend(h.db,7,"2026-11-30");
    assert.equal(result.totalSpend,"500");assert.equal(result.totalCostWithFee,"525");
    assert.equal(result.totalCommission,"465");assert.equal(result.totalProfit,"-60");
    assert.equal(Number(result.totalProfitPercent).toFixed(4),"-11.4286");
    const {getShopeeDashboardData}=loadTs("lib/dashboard/queries.ts");
    const report=await getShopeeDashboardData(7,{from:"2026-11-30",to:"2026-11-30"},{
      shopeeAccount:{findUnique:async()=>({id:7,name:"Shop",_count:{metaAccounts:6}})},
      $queryRaw:async query=>(await h.db.$queryRaw(query)).map(row=>row.date?{...row,date:new Date(row.date+"T00:00:00Z")}:row),
    });
    const day=report.accounts[0].days[0];
    for(const [key,field] of [["budget","totalSpend"],["costWithFee","totalCostWithFee"],["commission","totalCommission"],["profit","totalProfit"]])assert.equal(day[key],Number(result[field]));
    assert.ok(Math.abs(day.profitPercent-Number(result.totalProfitPercent))<1e-10);
  }finally{h.sql.close();}
});

test("parseIsoDate accepts a real ISO calendar date and rejects malformed or impossible dates", () => {
  assert.equal(parseIsoDate("2026-11-30")?.toISOString(), "2026-11-30T00:00:00.000Z");
  for (const value of ["2026-11-31", "2026-02-29", "30-11-2026", "2026-1-01", "", null]) {
    assert.equal(parseIsoDate(value), null);
  }
});

test("getWlDailySpend scopes the query, preserves missing versus zero, and totals available rows", async () => {
  let query;
  const db = { $queryRaw: async (input) => {
    query = input;
    return [
      { metaAccountId: 2, name: "B WL", status: "ACTIVE", spend: null, commission: null },
      { metaAccountId: 1, name: "A WL", status: "ACTIVE", spend: "0", commission: null },
      { metaAccountId: 3, name: "C WL", status: "INACTIVE", spend: "12500.50", commission: null },
    ];
  } };

  const result = await getWlDailySpend(db, 7, "2026-11-30");

  assert(query.values.includes(7));
  assert(query.values.some(value=>value instanceof Date && value.toISOString()==="2026-11-30T00:00:00.000Z"));
  assert.deepEqual(result, {
    date: "2026-11-30",
    rows: [
      { metaAccountId: 2, name: "B WL", status: "ACTIVE", spend: null, costWithFee: null, commission: null, profit: null, profitPercent: null },
      { metaAccountId: 1, name: "A WL", status: "ACTIVE", spend: "0", costWithFee: "0", commission: null, profit: null, profitPercent: null },
      { metaAccountId: 3, name: "C WL", status: "INACTIVE", spend: "12500.50", costWithFee: "13125.525", commission: null, profit: null, profitPercent: null },
    ],
    totalSpend: "12500.5",
    totalCostWithFee: "13125.525",
    totalCommission: null,
    totalProfit: null,
    totalProfitPercent: null,
    missingCount: 1,
    complete: false,
  });
});

test("getWlDailySpend rejects invalid scope before querying", async () => {
  let called = false;
  const db = { $queryRaw: async () => { called = true; return []; } };
  await assert.rejects(() => getWlDailySpend(db, 0, "2026-11-30"), /Target rincian Spend tidak valid/);
  await assert.rejects(() => getWlDailySpend(db, 1, "2026-11-31"), /Target rincian Spend tidak valid/);
  assert.equal(called, false);
});

test("large decimal amounts retain cents and fee precision without Number arithmetic",async()=>{
  const result=await getWlDailySpend({$queryRaw:async()=>[
    {metaAccountId:1,name:"A",status:"ACTIVE",spend:"9000000000000000.01",commission:"9450000000000000.01050"},
    {metaAccountId:2,name:"B",status:"ACTIVE",spend:"9000000000000000.02",commission:"9450000000000000.02100"},
  ]},7,"2026-11-30");
  assert.equal(result.totalSpend,"18000000000000000.03");
  assert.equal(result.totalCostWithFee,"18900000000000000.0315");
  assert.equal(result.totalCommission,"18900000000000000.0315");
  assert.equal(result.totalProfit,"0");assert.equal(result.totalProfitPercent,"0");
});
