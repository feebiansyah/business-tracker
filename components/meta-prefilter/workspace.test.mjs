import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import {loadTs} from "../../lib/filter/sync-baseline.test.mjs";
const require=createRequire(import.meta.url),React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const postTypeSelect=loadTs("components/filter/post-type-select.tsx",{"@/app/shopee/[id]/filter/post-type-actions":{}});
const initial={account:{id:7,name:"Shop"},businessDate:"2026-11-07",snapshots:{AWAL:null,AKHIR:null},progress:null,notes:[]};
function harness(action, data=initial, save=async()=>({success:false,message:"Gagal menyimpan"}), options={}){
  const hooks=[],effects=[];let cursor=0,readCalls=0;
  const hook=make=>{const i=cursor++;if(!(i in hooks))hooks[i]=make();return[hooks[i],i];};
  const fakeReact={...React,useRef:v=>hook(()=>({current:v}))[0],useState:v=>{const[value,i]=hook(()=>v);return[value,v=>{hooks[i]=typeof v==="function"?v(hooks[i]):v;}];},useEffect:fn=>{hook(()=>{effects.push(fn());return true;});}};
  const api=loadTs("components/meta-prefilter/workspace.tsx",{"@/components/filter/post-type-select":postTypeSelect,__date:Date,react:fakeReact,"@/app/shopee/[id]/prefilter/actions":{savePrefilterPostTypeAction:options.typeSave,savePrefilterNoteAction:save,snapshotPrefilterAction:action,readPrefilterAction:async()=>{readCalls++;return{success:true,data:options.read?await options.read():data};}}});
  const render=()=>{cursor=0;return api.PrefilterWorkspace({initial:data,serverNow:options.serverNow??Date.parse("2026-11-07T03:00:00Z")});};
  const inputs=tree=>{const found=[];function visit(n){if(!n||typeof n!=="object")return;if(n.type==="input")found.push(n);for(const c of React.Children.toArray(n.props?.children))visit(c);}visit(tree);return found;};
  const buttons=tree=>{const result=[];function visit(n){if(!n||typeof n!=="object")return;if(n.type==="button")result.push(n);for(const child of React.Children.toArray(n.props?.children))visit(child);}visit(tree);return result;};
  return{render,buttons,inputs,unmount:()=>effects.forEach(fn=>fn?.()),readCalls:()=>readCalls};
}

test("AWAL button follows server WIB cutoff, retains COMPLETE, and leaves AKHIR enabled",async()=>{
  for(const [serverTime,blocked] of [["2026-11-20T10:59:00Z",false],["2026-11-20T11:00:00Z",true],["2026-11-20T12:00:00Z",true]]){
    let calls=0;
    const snapshot={status:"COMPLETE",runId:"old",requestedAt:"2026-11-20T02:30:00Z",finishedAt:"2026-11-20T02:31:00Z",skipped:[],rows:[]};
    const h=harness(async()=>{calls++;return{success:false,message:"Rejected"};},{...initial,businessDate:"2026-11-20",snapshots:{AWAL:snapshot,AKHIR:null}},undefined,{serverNow:Date.parse(serverTime)});
    try{
      const [awal,akhir]=h.buttons(h.render());
      assert.equal(!!awal.props.disabled,blocked);assert.equal(!!akhir.props.disabled,false);
      if(blocked){await awal.props.onClick();assert.equal(calls,0);const html=renderToStaticMarkup(h.render());assert.match(html,/Snapshot Awal tidak dapat diperbarui setelah pukul 18.00 WIB/);assert.match(html,/09\.30\.00/);}
    }finally{h.unmount();}
  }
});
test("open page disables AWAL at server-anchored 18:00 without a snapshot or polling",t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now:Date.parse("2030-01-01T00:00:00Z")});
  let calls=0;
  const h=harness(async()=>{calls++;},{...initial,businessDate:"2030-01-01"},undefined,{serverNow:Date.parse("2026-11-20T10:59:00Z")});
  try{
    assert.equal(!!h.buttons(h.render())[0].props.disabled,false);
    t.mock.timers.tick(60_000);
    const [awal,akhir]=h.buttons(h.render());
    assert.equal(!!awal.props.disabled,true);assert.equal(!!akhir.props.disabled,false);
    assert.equal(calls,0);assert.equal(h.readCalls(),0);
  }finally{h.unmount();}
});

test("manual snapshot locks duplicate clicks, stops on unmount, and never polls",async()=>{
  let calls=0,resolve;const gate=new Promise(r=>{resolve=r;});
  const h=harness(async()=>{calls++;await gate;return{success:true,batch:{progress:{runId:"run1",slot:"AWAL",businessDate:"2026-11-07",status:"COMPLETE",current:1,total:1,pages:2,skipped:[],message:null},shouldContinue:false,blocked:false}};});
  const buttons=h.buttons(h.render());const pending=buttons[0].props.onClick();buttons[0].props.onClick();assert.equal(calls,1);
  h.unmount();resolve();await pending;assert.equal(h.readCalls(),0);assert.equal(calls,1);
});
test("only snapshot CPC cells at or above 200 are red; lower and missing values stay neutral",()=>{
  for(const [cpc,red]of [["199",false],["199.9",false],["200",true],["250",true],[null,false]]){
    const row={metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",spend:"1000",withFee:"1050",clicks:"5",cpc};
    const snapshot={status:"COMPLETE",runId:"r",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:[],rows:[row]};
    const h=harness(async()=>{}, {...initial,snapshots:{AWAL:snapshot,AKHIR:{...snapshot,runId:"r2"}}});
    const html=renderToStaticMarkup(h.render()),body=html.split("<tbody")[1];
    const cells=[...body.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/g)];
    for(const index of [3,6])for(const style of ["bg-red-50","text-red-800","font-medium"])assert.equal(cells[index][1].includes(style),red,`CPC ${cpc}, cell ${index}, ${style}`);
    for(const style of ["bg-red-50","text-red-800","font-medium"])assert.equal(cells[9][1].includes(style),false,"CPC delta is not highlighted");
    if(cpc===null)for(const index of [3,6])assert.equal(cells[index][2],"—");
    h.unmount();
  }
});

test("two slots and zero-click CPC are visible with internal table scrolling",()=>{
  const api=loadTs("components/meta-prefilter/workspace.tsx",{"@/components/filter/post-type-select":postTypeSelect,"@/app/shopee/[id]/prefilter/actions":{}});
  const data={...initial,snapshots:{AWAL:{status:"COMPLETE",runId:"r",requestedAt:"2026-11-07T03:17:42Z",finishedAt:"2026-11-07T03:18:00Z",skipped:[],rows:[{metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",configuredStatus:"ACTIVE",effectiveStatus:"ACTIVE",spend:"100",withFee:"105",clicks:"0",cpc:null}]},AKHIR:null}};
  const html=renderToStaticMarkup(React.createElement(api.PrefilterWorkspace,{initial:data,serverNow:Date.parse("2026-11-07T03:00:00Z")}));
  assert.match(html,/Snapshot Awal/);assert.match(html,/Snapshot Akhir/);assert.match(html,/10\.17\.42/);assert.match(html,/>CPC<\/th>/);assert.match(html,/overflow-auto/);assert.doesNotMatch(html,/<details/);
  assert.equal((html.match(/<td /g)||[]).length,14);assert.match(html,/Note Campaign/);assert.match(html,/Selesai Campaign/);
});

test("PraFilter Jenis uses shared override selector, without guessing automatic content",()=>{
  const row={metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",spend:"100",withFee:"105",clicks:"1",cpc:"100"};
  const snapshot={status:"COMPLETE",runId:"r",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:[],rows:[row]};
  for(const [postTypes,want]of [[{},'<option value="" selected="">Otomatis / tanpa override</option>'],[{"123":"GAMBAR_PRODUK"},'<option value="GAMBAR_PRODUK" selected="">GAMBAR PRODUK</option>']]){
    const h=harness(async()=>{}, {...initial,snapshots:{AWAL:snapshot,AKHIR:null},postTypes});
    const html=renderToStaticMarkup(h.render());assert.match(html,/aria-label="Jenis Campaign"/);assert(html.includes(want));h.unmount();
  }
});

test("saved manual type survives search remount and a concurrent stale snapshot read",async()=>{
  const row={metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",spend:"100",withFee:"105",clicks:"1",cpc:"100"};
  const data={...initial,postTypes:{},snapshots:{AWAL:{status:"COMPLETE",runId:"r",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:[],rows:[row]},AKHIR:null}};
  let releaseRead;const readGate=new Promise(r=>{releaseRead=r;});
  const h=harness(async()=>({success:true,batch:{progress:{runId:"r",slot:"AWAL",status:"COMPLETE",skipped:[]},shouldContinue:false}}),data,undefined,{typeSave:async input=>({success:true,manualType:input.manualType}),read:()=>readGate});
  function selector(tree){if(tree?.type===postTypeSelect.PostTypeSelect)return tree;for(const child of React.Children.toArray(tree?.props?.children)){const found=selector(child);if(found)return found;}}
  const capture=h.buttons(h.render())[0].props.onClick();while(!h.readCalls())await Promise.resolve();
  await selector(h.render()).props.saveAction({shopeeAccountId:7,metaCampaignId:"123",manualType:"VIDEO"});
  releaseRead(data);await capture;
  assert.equal(selector(h.render()).props.manualType,"VIDEO");
  h.inputs(h.render())[0].props.onChange({target:{value:"absent"}});assert.equal(selector(h.render()),undefined);
  h.inputs(h.render())[0].props.onChange({target:{value:""}});assert.equal(selector(h.render()).props.manualType,"VIDEO");
  await selector(h.render()).props.saveAction({shopeeAccountId:7,metaCampaignId:"123",manualType:null});assert.equal(selector(h.render()).props.manualType,null);h.unmount();
});

test("table freezes both header levels and Campaign; money uses rounded Indonesian numbers only",()=>{
  const api=loadTs("components/meta-prefilter/workspace.tsx",{"@/components/filter/post-type-select":postTypeSelect,"@/app/shopee/[id]/prefilter/actions":{}});
  const row={metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",spend:"10000",withFee:"11062.8",clicks:"1",cpc:"2500.5"};
  const snapshot=rows=>({status:"COMPLETE",runId:"r",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:[],rows});
  const data={...initial,snapshots:{AWAL:snapshot([row]),AKHIR:snapshot([{...row,withFee:"9812.4",cpc:null}])}};
  const html=renderToStaticMarkup(React.createElement(api.PrefilterWorkspace,{initial:data,serverNow:Date.parse("2026-11-07T03:00:00Z")}));
  assert.match(html,/<thead class="[^"]*sticky top-0 z-20/);
  assert.match(html,/<th[^>]*class="[^"]*sticky left-0 z-30/);
  assert.match(html,/<td class="[^"]*sticky left-0 z-10/);
  assert.match(html,/max-h-\[70dvh\].*overflow-auto/);
  assert.equal((html.match(/<tr/g)||[]).length,3);
  assert.equal((html.match(/border-l-2 border-slate-300/g)||[]).length,11);
  assert.match(html,/>11\.063<\/td>/);assert.match(html,/>2\.501<\/td>/);
  assert.match(html,/>-1\.250<\/td>/);assert.match(html,/>—<\/td>/);assert.doesNotMatch(html,/Rp/);
  assert.equal(data.snapshots.AWAL.rows[0].withFee,"11062.8");
});

test("note badge and checkbox change only after confirmed save; failure and double click preserve state",async()=>{
  const row={metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",spend:"100",withFee:"105",clicks:"1",cpc:"100"};
  const data={...initial,snapshots:{AWAL:{status:"COMPLETE",runId:"r",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:[],rows:[row]},AKHIR:null},notes:[{metaCampaignId:"123",note:"Periksa",completed:false}]};
  let calls=0,resolve;const gate=new Promise(r=>{resolve=r;});
  const h=harness(async()=>{throw new Error("No snapshot allowed");},data,async input=>{calls++;await gate;return{success:true,note:{metaCampaignId:input.metaCampaignId,note:input.note,completed:input.completed}};});
  const checkbox=h.inputs(h.render()).find(n=>n.props.type==="checkbox");
  const pending=checkbox.props.onChange({target:{checked:true}});checkbox.props.onChange({target:{checked:true}});
  assert.equal(calls,1);assert.match(renderToStaticMarkup(h.render()),/1 note belum selesai/);
  assert(h.buttons(h.render()).every(b=>b.props.disabled));resolve();await pending;
  const html=renderToStaticMarkup(h.render());assert.doesNotMatch(html,/note belum selesai/);assert.match(html,/Tersimpan/);assert.equal(h.readCalls(),0);h.unmount();
  const fail=harness(async()=>{},data);await fail.inputs(fail.render()).find(n=>n.props.type==="checkbox").props.onChange({target:{checked:true}});
  assert.match(renderToStaticMarkup(fail.render()),/1 note belum selesai/);assert.match(renderToStaticMarkup(fail.render()),/Gagal menyimpan/);assert.equal(fail.readCalls(),0);fail.unmount();
});

test("blank notes do not warn; edits save on blur without snapshot or read request",async()=>{
  const row={metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",spend:"100",withFee:"105",clicks:"1",cpc:"100"};
  const data={...initial,snapshots:{AWAL:{status:"COMPLETE",runId:"r",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:[],rows:[row]},AKHIR:null},notes:[{metaCampaignId:"123",note:"   ",completed:false}]};
  const requests=[];const h=harness(async()=>{throw new Error("No Meta");},data,async input=>{requests.push(input);return{success:true,note:{metaCampaignId:input.metaCampaignId,note:input.note.trim(),completed:input.completed}};});
  assert.doesNotMatch(renderToStaticMarkup(h.render()),/note belum selesai/);
  const input=h.inputs(h.render()).find(n=>n.props["aria-label"]==="Note Campaign");
  input.props.onChange({target:{value:"Periksa"}});await h.inputs(h.render()).find(n=>n.props["aria-label"]==="Note Campaign").props.onBlur({currentTarget:{value:"Periksa"}});
  assert.equal(requests.length,1);assert.equal(requests[0].shopeeAccountId,7);assert.equal(requests[0].businessDate,"2026-11-07");assert.match(renderToStaticMarkup(h.render()),/1 note belum selesai/);assert.equal(h.readCalls(),0);h.unmount();
});

test("editing clears old saved feedback; moving focus to Selesai saves draft and completion once",async()=>{
  const row={metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",spend:"100",withFee:"105",clicks:"1",cpc:"100"};
  const data={...initial,snapshots:{AWAL:{status:"COMPLETE",runId:"r",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:[],rows:[row]},AKHIR:null}};
  const calls=[];const h=harness(async()=>{},data,async input=>{calls.push(input);return{success:true,note:{metaCampaignId:input.metaCampaignId,note:input.note,completed:input.completed}};});
  const note=()=>h.inputs(h.render()).find(n=>n.props["aria-label"]==="Note Campaign"), checkbox=()=>h.inputs(h.render()).find(n=>n.props.type==="checkbox");
  note().props.onChange({target:{value:"A"}});await note().props.onBlur({currentTarget:{value:"A"}});
  assert.match(renderToStaticMarkup(h.render()),/Tersimpan/);
  note().props.onChange({target:{value:"B"}});assert.doesNotMatch(renderToStaticMarkup(h.render()),/Tersimpan/);
  await note().props.onBlur({currentTarget:{value:"B"},relatedTarget:{getAttribute:()=>"123"}});
  assert.equal(calls.length,1);assert.equal(checkbox().props.disabled,false);
  await checkbox().props.onChange({target:{checked:true}});
  assert.equal(calls.length,2);assert.equal(calls[1].note,"B");assert.equal(calls[1].completed,true);
  assert.doesNotMatch(renderToStaticMarkup(h.render()),/note belum selesai/);h.unmount();
});

test("midnight hides yesterday locally without fetching or starting another snapshot",t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now:Date.parse("2026-11-07T16:59:59Z")});
  let calls=0;const h=harness(async()=>{calls++;});h.render();
  t.mock.timers.tick(1000);const html=renderToStaticMarkup(h.render());
  assert.match(html,/8 November 2026/);assert.match(html,/Tanggal WIB berganti/);assert.equal(calls,0);assert.equal(h.readCalls(),0);h.unmount();
});

test("completed access skips remain visible on reloaded cards without a false partial warning",()=>{
  const row={metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",spend:"100",withFee:"105",clicks:"1",cpc:"100"};
  const snapshot={status:"COMPLETE",runId:"r",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:["WL Dua: tidak dapat diakses karena izin Meta (kode 200)"],message:"Selesai, 1 WL dilewati karena tidak dapat diakses.",rows:[row]};
  const h=harness(async()=>{}, {...initial,snapshots:{AWAL:snapshot,AKHIR:null}});
  const html=renderToStaticMarkup(h.render());assert.match(html,/Selesai, 1 WL dilewati/);assert.match(html,/WL Dua: tidak dapat diakses/);assert.doesNotMatch(html,/Data belum lengkap/);h.unmount();
});

test("all skipped message survives reload and does not claim no spend",()=>{
  const snapshot={status:"PARTIAL",runId:"r",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:["WL Dua: tidak dapat diakses karena izin Meta (kode 200)"],message:"Tidak ada WL yang berhasil dibaca.",rows:[]};
  const h=harness(async()=>{}, {...initial,snapshots:{AWAL:snapshot,AKHIR:null}});
  const html=renderToStaticMarkup(h.render());assert.match(html,/Tidak ada WL yang berhasil dibaca/);assert.doesNotMatch(html,/Belum ada campaign dengan spend/);h.unmount();
});

test("partial notice retains skipped WL names after rereading the previous snapshot",async()=>{
  const h=harness(async()=>({success:true,batch:{progress:{runId:"partial",slot:"AWAL",status:"PARTIAL",current:2,total:2,pages:3,skipped:["WL Dua: tidak dapat dibaca (kode 200)"],message:"Snapshot COMPLETE sebelumnya tetap ditampilkan."},shouldContinue:false,blocked:false}}));
  await h.buttons(h.render())[0].props.onClick();
  const html=renderToStaticMarkup(h.render());
  assert.match(html,/WL Dua: tidak dapat dibaca/);assert.match(html,/Data belum lengkap/);assert.doesNotMatch(html,/Snapshot COMPLETE sebelumnya tetap ditampilkan/);assert.equal(h.readCalls(),1);h.unmount();
});

test("fallback PARTIAL stays visibly incomplete and readable campaigns can edit Note/type/checklist",async()=>{
  const notes=[],types=[];
  const row={metaCampaignId:"123",campaignName:"Campaign",metaAccountId:1,wlName:"WL",spend:"100",withFee:"105",clicks:"1",cpc:"100"};
  const snapshot={status:"PARTIAL",runId:"partial",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:["WL Dua: tidak dapat dibaca"],rows:[row]};
  const data={...initial,postTypes:{"123":"VIDEO"},snapshots:{AWAL:snapshot,AKHIR:null}};
  const h=harness(async()=>{},data,async input=>{notes.push(input);return{success:true,note:input};},{typeSave:async input=>{types.push(input);return{success:true,manualType:input.manualType};}});
  const html=renderToStaticMarkup(h.render());
  assert.match(html,/Data belum lengkap/);assert.match(html,/WL Dua: tidak dapat dibaca/);
  assert.match(html,/aria-label="Jenis Campaign"/);
  const note=h.inputs(h.render()).find(n=>n.props["aria-label"]==="Note Campaign");
  assert.equal(note.props.disabled,false);
  await note.props.onBlur({currentTarget:{value:"Catatan"}});
  const checkbox=h.inputs(h.render()).find(n=>n.props.type==="checkbox");
  assert.equal(checkbox.props.disabled,false);
  await checkbox.props.onChange({target:{checked:true}});
  function selector(tree){if(tree?.type===postTypeSelect.PostTypeSelect)return tree;for(const child of React.Children.toArray(tree?.props?.children)){const found=selector(child);if(found)return found;}}
  await selector(h.render()).props.saveAction({shopeeAccountId:7,metaCampaignId:"123",manualType:"VIDEO"});
  assert.equal(notes.length,2);assert.equal(notes[0].note,"Catatan");assert.equal(notes[1].completed,true);assert.equal(types.length,1);
  h.unmount();
});

test("missing slot coverage shows dashes rather than zero-based changes; COMPLETE membership keeps editor valid",()=>{
  const row=id=>({metaCampaignId:id,campaignName:"Campaign "+id,metaAccountId:Number(id),wlName:"WL "+id,spend:"100",withFee:"105",clicks:"1",cpc:"100"});
  const snapshot=(status,rows)=>({status,runId:status,requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:status==="PARTIAL"?["WL 456: tidak dapat dibaca"]:[],rows});
  const h=harness(async()=>{}, {...initial,snapshots:{AWAL:snapshot("PARTIAL",[row("123")]),AKHIR:snapshot("COMPLETE",[{...row("123"),withFee:"210",clicks:"2"},row("456")])}});
  const html=renderToStaticMarkup(h.render());
  const missing=html.match(/<tr[^>]*>.*?Campaign 456.*?<\/tr>/)?.[0];
  assert(missing);assert.equal((missing.match(/>—<\/td>/g)??[]).length,6);
  assert(h.inputs(h.render()).filter(n=>n.props.type==="checkbox").every(n=>n.props.disabled===false));
  h.unmount();
});

test("all unread WL empty fallback warns instead of claiming no campaign or spend",()=>{
  const h=harness(async()=>{}, {...initial,snapshots:{AWAL:{status:"PARTIAL",runId:"p",requestedAt:"2026-11-07T03:00:00Z",finishedAt:"2026-11-07T03:01:00Z",skipped:["WL Satu: tidak dapat dibaca"],rows:[]},AKHIR:null}});
  const html=renderToStaticMarkup(h.render());
  assert.match(html,/Data belum lengkap/);assert.match(html,/WL Satu: tidak dapat dibaca/);
  assert.doesNotMatch(html,/Belum ada campaign dengan spend/);h.unmount();
});
