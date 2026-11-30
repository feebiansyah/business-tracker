import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { modalShouldClose } from "./wl-daily-spend-modal-state.ts";
import { createRequire } from "node:module";
import { loadTs } from "../../lib/filter/sync-baseline.test.mjs";

test("WL modal renders seven columns, missing/import states, financial colors and aggregate footer",()=>{
  const require=createRequire(import.meta.url),React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
  const rows=[
    {metaAccountId:1,name:"Positive",status:"ACTIVE",spend:"100",costWithFee:"105",commission:"210",profit:"105",profitPercent:"100"},
    {metaAccountId:2,name:"Negative",status:"INACTIVE",spend:"100",costWithFee:"105",commission:"50",profit:"-55",profitPercent:"-52.38095238095238"},
    {metaAccountId:3,name:"Zero",status:"ACTIVE",spend:"100",costWithFee:"105",commission:"105",profit:"0",profitPercent:"0"},
    {metaAccountId:4,name:"Missing",status:"ACTIVE",spend:null,costWithFee:null,commission:null,profit:null,profitPercent:null},
    {metaAccountId:5,name:"Imported zero",status:"ACTIVE",spend:"0",costWithFee:"0",commission:"0",profit:"0",profitPercent:null},
  ];
  const detail={date:"2026-11-30",rows,totalSpend:"300",totalCostWithFee:"315",totalCommission:"365",totalProfit:"50",totalProfitPercent:"15.873015873015873",missingCount:1,complete:false};
  let hook=0;
  const api=loadTs("components/dashboard/wl-daily-spend-modal.tsx",{
    react:{...React,useState:value=>[hook++===0?detail:value,()=>{}],useRef:()=>({current:null}),useEffect:()=>{}},
    "@/app/shopee/[id]/overview-actions":{getWlDailySpendAction:()=>{throw Error("render must not fetch");}},
    "@/components/shopee/status-badge":loadTs("components/shopee/status-badge.tsx"),
  });
  const html=renderToStaticMarkup(React.createElement(api.WlDailySpendModal,{shopeeAccountId:7,date:"2026-11-30",onClose:()=>{}}));
  assert.equal((html.match(/<th\b/g)||[]).length,7);
  for(const label of ["Komisi","Profit","% Profit"])assert(html.includes(">"+label+"</th>"));
  const body=html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/)[1];
  const rendered=[...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(row=>[...row[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/g)]);
  for(const [index,tone] of [[0,"text-emerald-600"],[1,"text-red-600"],[2,"text-slate-950"],[3,"text-slate-950"],[4,"text-slate-950"]]){
    for(const col of [5,6])assert(rendered[index][col][1].includes(tone));
    for(const col of [2,3,4]){
      assert.doesNotMatch(rendered[index][col][1],/text-(red|emerald|amber)/);
      assert.doesNotMatch(rendered[index][col][2],/text-(red|emerald|amber)/);
    }
  }
  assert.match(rendered[3][2][2],/Tidak ada data/);assert.match(rendered[3][4][2],/Belum import/);
  assert.equal(rendered[3][5][2],"—");assert.equal(rendered[3][6][2],"—");
  assert.match(rendered[4][4][2],/Rp\s*0/);assert.equal(rendered[4][6][2],"—");
  const footer=html.match(/<tfoot[^>]*>([\s\S]*?)<\/tfoot>/)[1];
  assert.match(footer,/Total Komisi/);assert.match(footer,/Total Profit/);assert.match(footer,/15\.87%/);
  assert.match(footer,/text-emerald-600/);
});

test("WL modal freezes the table header and total footer inside one scroll area",async()=>{
  const source=await readFile(new URL("./wl-daily-spend-modal.tsx",import.meta.url),"utf8");
  assert.match(source,/h-full overflow-auto overscroll-contain/);
  assert.doesNotMatch(source,/className="min-h-0 flex-1 overflow-auto overscroll-contain"/);
  assert.match(source,/sm:h-\[90dvh\]/);
  assert.doesNotMatch(source,/sm:h-auto/);
  assert.match(source,/<thead className="[^"]*sticky top-0 z-10[^"]*bg-slate-50/);
  assert.match(source,/<tfoot className="[^"]*sticky bottom-0 z-10[^"]*bg-slate-50/);
  assert.doesNotMatch(source,/document\.body|document\.documentElement/);
});

test("WL Spend modal closes only for its close controls", () => {
  assert.equal(modalShouldClose("overlay"), true);
  assert.equal(modalShouldClose("close-button"), true);
  assert.equal(modalShouldClose("keydown", "Escape"), true);
  assert.equal(modalShouldClose("content"), false);
  assert.equal(modalShouldClose("keydown", "Enter"), false);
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
  assert.doesNotMatch(source, /document\.body|document\.documentElement|modalScrollLockStyles/);
  assert.match(source, /overscroll-contain/);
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
