export const FROM = "2026-12-28";
export const GROUPS = Object.freeze({
  ABDAN:"1GkJti6CMU_fcI9WOmJfxTajdNGNEsWid5pGmLRujAjg",
  NIPON:"1Wi3IpVM1izQTCNyaFBrLX_0YiX_s0vgbso4bzU-QbTM",
  HILLSANT:"1IU5oaWT8BC-Zaahxo8qrDsgO72incfZx-Nhma3WqiAw",
  MIRA:"1pcmyPm5hfmvljU4TexDYScRM866NRkWTPsAWLGKDQtA",
  GILANG:"1dbUcET_RSGIEx15DihqBt-i0mCD3GGqi34Xbps0Wr5w"
});
const DAY=86400000, EPOCH=Date.UTC(1899,11,30);
const normalize = v=>String(v??"").trim().toUpperCase().replace(/\s+/g,"");
export const headers = group=>["Tanggal",group,group+"2",group+"3"];
export const iso = n=>new Date(n).toISOString().slice(0,10);
export const parseDate = d=>Date.parse(d+"T00:00:00Z");
export const dateSerial = d=>(parseDate(d)-EPOCH)/DAY;
export function jakartaToday(now=new Date()){
  const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const get=k=>p.find(x=>x.type===k).value;
  return get("year")+"-"+get("month")+"-"+get("day");
}
export const yesterday = now=>iso(parseDate(jakartaToday(now))-DAY);
export function matchAccounts(rows,group){
  return headers(group).slice(1).map(label=>{
    const matches=rows.filter(r=>normalize(r.name)===label);
    if(matches.length!==1||!Number.isSafeInteger(matches[0].id)) throw new Error("ACCOUNT_MAPPING_"+label);
    return {label,id:matches[0].id,name:matches[0].name};
  });
}
export function validateSheet(values,group){
  const h=headers(group);
  if(!Array.isArray(values)||values.length<2||values[0].length!==4||h.some((v,i)=>normalize(values[0][i])!==normalize(v))) throw new Error("HEADER_MISMATCH_"+group);
  const dates=[];
  for(let i=1;i<values.length;i++){
    const row=values[i];
    if(!Array.isArray(row)||row.length>4||row[0]!==dateSerial(iso(parseDate(FROM)+(i-1)*DAY))) throw new Error("DATE_LAYOUT_"+group);
    for(const val of row.slice(1)) if(val!==""&&(typeof val!=="number"||!Number.isFinite(val)||val<0)) throw new Error("INVALID_CELL_"+group);
    dates.push(iso(EPOCH+row[0]*DAY));
  }
  return dates;
}
export function validateSpend(rows,accounts,end){
  const valid=new Set(accounts.map(a=>a.id)),unique=new Set();
  return rows.map(r=>{
    const n=Number(r.spend);
    if(!valid.has(r.accountId)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!Number.isFinite(parseDate(r.date))||iso(parseDate(r.date))!==r.date||r.date<FROM||r.date>end||r.spend===null||r.spend===""||!Number.isFinite(n)||n<0||n>Number.MAX_SAFE_INTEGER/100) throw new Error("INVALID_SPEND");
    const key=r.accountId+"|"+r.date;
    if(unique.has(key))throw new Error("DUPLICATE_SPEND");
    unique.add(key);return {accountId:r.accountId,date:r.date,spend:n};
  });
}
export function plan(group,values,accounts,spends,end){
  const dates=validateSheet(values,group);
  const actual=validateSpend(spends,accounts,end);
  const expected=values.map(r=>[...r]);
  const cells=[];
  const dayCount=Math.max(0,Math.round((parseDate(end)-parseDate(FROM))/DAY)+1);
  if(dayCount>100000)throw new Error("DATE_RANGE_LIMIT");
  for(let i=dates.length;i<dayCount;i++){
    const d=iso(parseDate(FROM)+i*DAY);
    dates.push(d);expected.push([dateSerial(d)]);
    cells.push({row:i+1,col:0,value:dateSerial(d),newDate:true});
  }
  // Only undo the exact three values written by the Jan 2 trial. Never clear an unrelated value.
  const oldTrial=[600700,970509,48525];
  for(let i=0;i<dates.length;i++) if(dates[i]>end){
    for(let col=1;col<=3;col++){
      const val=expected[i+1][col]??"";
      if(val==="")continue;
      if(group==="ABDAN"&&dates[i]==="2027-01-02"&&val===oldTrial[col-1]){
        expected[i+1][col]="";cells.push({row:i+1,col,clear:true});
      }else throw new Error("UNEXPECTED_FUTURE_VALUE_"+group);
    }
  }
  const cols=new Map(accounts.map((a,i)=>[a.id,i+1]));
  for(const r of actual){
    const row=Math.round((parseDate(r.date)-parseDate(FROM))/DAY)+1,col=cols.get(r.accountId);
    if(expected[row][col]!==r.spend){expected[row][col]=r.spend;cells.push({row,col,value:r.spend});}
  }
  return {expected,cells,sourceCount:actual.length,missing:dayCount*3-actual.length};
}
export function assertReadback(actual,expected,group){
  validateSheet(actual,group);
  if(actual.length!==expected.length)throw new Error("ROW_COUNT_CHANGED_"+group);
  for(let i=0;i<expected.length;i++)for(let col=0;col<4;col++){
    if((actual[i]?.[col]??"")!==(expected[i]?.[col]??""))throw new Error("VERIFY_MISMATCH_"+group);
  }
}
