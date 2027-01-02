import mysql from "mysql2/promise";
import {GoogleAuth} from "google-auth-library";
import {FROM,SHEET_ID,matchAccounts,validateSheet,jakartaToday,validateSpend} from "./validate.mjs";

let connection;
let phase = "configuration";
try {
  const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "");
  if(credentials.type !== "service_account" || typeof credentials.client_email !== "string" || typeof credentials.private_key !== "string") throw new Error("INVALID_CREDENTIALS");
  if (!process.env.DATABASE_URL) throw new Error("NO_DATABASE_URL");
  phase = "sheet_read";
  const auth = new GoogleAuth({credentials,scopes:["https://www.googleapis.com/auth/spreadsheets"]});
  const client = await auth.getClient();
  const result = await client.request({url:"https://sheets.googleapis.com/v4/spreadsheets/"+SHEET_ID+"/values/"+encodeURIComponent("DATA!A:D"),params:{valueRenderOption:"UNFORMATTED_VALUE",dateTimeRenderOption:"SERIAL_NUMBER"},timeout:20000});
  const sheetRows = validateSheet(result.data.values);
  console.log(JSON.stringify({event:"SHEET_READ_OK",rows:sheetRows.length,first:sheetRows[0].date,last:sheetRows.at(-1).date}));
  phase = "database_read";
  connection = await mysql.createConnection(process.env.DATABASE_URL);
  await connection.query("SET SESSION TRANSACTION READ ONLY");
  await connection.beginTransaction();
  const [names] = await connection.query("SELECT id,name FROM ShopeeAccount ORDER BY id");
  const accounts = matchAccounts(names);
  const end = jakartaToday();
  const [raw] = await connection.execute(
    "SELECT ma.shopeeAccountId AS accountId, DATE_FORMAT(s.date,'%Y-%m-%d') AS date, SUM(s.spend) AS spend FROM MetaAccountDailySpend s INNER JOIN MetaAccount ma ON ma.id=s.metaAccountId WHERE ma.shopeeAccountId IN (?,?,?) AND s.date BETWEEN ? AND ? GROUP BY ma.shopeeAccountId,s.date ORDER BY s.date,ma.shopeeAccountId",
    [...accounts.map(a=>a.id),FROM,end]
  );
  const spend = validateSpend(raw,accounts,end);
  await connection.rollback();
  phase = "write_preflight";
  // The trial must never add rows, change dates, overwrite different existing values or edit formulas.
  const url="https://sheets.googleapis.com/v4/spreadsheets/"+SHEET_ID+"/values";
  const read=async (format)=> (await client.request({url:url+"/"+encodeURIComponent("DATA!A1:D32"),params:{valueRenderOption:format,dateTimeRenderOption:"SERIAL_NUMBER"},timeout:20000})).data.values;
  const live=await read("UNFORMATTED_VALUE");
  const liveRows=validateSheet(live);
  if (JSON.stringify(live)!==JSON.stringify(result.data.values)) throw new Error("SHEET_CHANGED");
  const formulas=await read("FORMULA");
  if (formulas.some(row=>row.some(v=>typeof v==="string"&&v.startsWith("=")))) throw new Error("FORMULA_PRESENT");
  if (!spend.length) throw new Error("NO_SOURCE_DATA");
  const rowByDate=new Map(liveRows.map(r=>[r.date,r.row]));
  const colById=new Map(accounts.map((a,i)=>[a.id,i+1]));
  const writes=[];
  for(const record of spend){
    const row=rowByDate.get(record.date);
    const col=colById.get(record.accountId);
    if(!row || !col) throw new Error("OUTSIDE_TRIAL_RANGE");
    const existing=live[row-1]?.[col];
    if(existing===record.spend) continue;
    if(existing!==undefined && existing!==null && existing!=="") throw new Error("EXISTING_VALUE_CONFLICT");
    writes.push({range:"DATA!"+["A","B","C","D"][col]+row,values:[[record.spend]]});
  }
  phase="sheet_write";
  if(writes.length) await client.request({url:url+":batchUpdate",method:"POST",data:{valueInputOption:"RAW",data:writes},timeout:20000});
  phase="verify";
  const after=await read("UNFORMATTED_VALUE");
  const afterRows=validateSheet(after);
  if(JSON.stringify(afterRows)!==JSON.stringify(liveRows)) throw new Error("DATE_LAYOUT_CHANGED");
  const expected = new Map(spend.map(r=>[r.date+"|"+colById.get(r.accountId),r.spend]));
  for(const {row,date} of afterRows) for(let col=1;col<=3;col++){
    const key=date+"|"+col;
    const actual=after[row-1]?.[col]??"";
    const wanted=expected.has(key)?expected.get(key):(live[row-1]?.[col]??"");
    if(actual!==wanted) throw new Error("VERIFY_MISMATCH");
  }
  console.log(JSON.stringify({event:"TRIAL_WRITE_OK",from:FROM,to:end,accounts,spend,spreadsheetWrites:writes.length,verifiedCells:spend.length,databaseWrites:0}));
} catch(error) {
  // Never print exception messages, request objects, credentials, or database URLs.
  console.error(JSON.stringify({event:"TRIAL_WRITE_FAILED",phase,status:typeof error?.response?.status==="number"?error.response.status:null,code:typeof error?.code==="string" && /^[A-Z0-9_]{1,50}$/.test(error.code)?error.code:null}));
  process.exitCode=1;
} finally {
  if(connection) await connection.end().catch(()=>{});
}
