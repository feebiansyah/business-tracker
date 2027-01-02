import mysql from "mysql2/promise";
import {GoogleAuth} from "google-auth-library";
import {FROM,GROUPS,matchAccounts,validateSheet,yesterday,plan,assertReadback} from "./validate.mjs";
let connection,phase="configuration",group;
try{
  const credentials=JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON??"");
  if(credentials.type!=="service_account"||typeof credentials.client_email!=="string"||typeof credentials.private_key!=="string"||!process.env.DATABASE_URL)throw new Error("BAD_CONFIG");
  const end=yesterday();
  phase="database_read";
  connection=await mysql.createConnection(process.env.DATABASE_URL);
  await connection.query("SET SESSION TRANSACTION READ ONLY");
  await connection.beginTransaction();
  const [names]=await connection.query("SELECT id,name FROM ShopeeAccount ORDER BY id");
  const accountGroups=Object.fromEntries(Object.keys(GROUPS).map(g=>[g,matchAccounts(names,g)]));
  const ids=Object.values(accountGroups).flat().map(a=>a.id);
  if(new Set(ids).size!==15)throw new Error("DUPLICATE_ACCOUNT_ID");
  const [raw]=await connection.execute(
    "SELECT ma.shopeeAccountId AS accountId, DATE_FORMAT(s.date,'%Y-%m-%d') AS date, SUM(s.spend) AS spend FROM MetaAccountDailySpend s INNER JOIN MetaAccount ma ON ma.id=s.metaAccountId WHERE ma.shopeeAccountId IN ("+ids.map(()=>"?").join(",")+") AND s.date BETWEEN ? AND ? GROUP BY ma.shopeeAccountId,s.date ORDER BY s.date,ma.shopeeAccountId",
    [...ids,FROM,end]);
  await connection.rollback();
  await connection.end();connection=null;
  const auth=new GoogleAuth({credentials,scopes:["https://www.googleapis.com/auth/spreadsheets"]});
  const client=await auth.getClient();
  const api=id=>"https://sheets.googleapis.com/v4/spreadsheets/"+id;
  const request=async(url,opts={})=>(await client.request({url,timeout:30000,...opts})).data;
  const read=async(id,rows,format="UNFORMATTED_VALUE")=>(await request(api(id)+"/values/"+encodeURIComponent("DATA!A1:D"+rows),{params:{valueRenderOption:format,dateTimeRenderOption:"SERIAL_NUMBER"}})).values;
  const plans=[];
  // Every target and account mapping is validated before the first write.
  phase="sheet_preflight";
  for(const [g,id] of Object.entries(GROUPS)){
    group=g;
    const meta=await request(api(id),{params:{fields:"spreadsheetId,properties(title),sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))"}});
    const sheet=meta.sheets?.filter(s=>s.properties.title==="DATA");
    if(meta.spreadsheetId!==id||meta.properties.title!==g||sheet?.length!==1||sheet[0].properties.gridProperties.columnCount<4)throw new Error("WRONG_SHEET");
    const sheetId=sheet[0].properties.sheetId,rows=sheet[0].properties.gridProperties.rowCount;
    const values=await read(id,rows);
    validateSheet(values,g);
    const formulas=await read(id,rows,"FORMULA");
    if(formulas.some(r=>r.some(v=>typeof v==="string"&&v.startsWith("="))))throw new Error("FORMULA_PRESENT");
    const accounts=accountGroups[g],groupIds=new Set(accounts.map(a=>a.id));
    const spends=raw.filter(r=>groupIds.has(r.accountId));
    if(!spends.length)throw new Error("NO_SOURCE_DATA_"+g);
    const p=plan(g,values,accounts,spends,end);
    plans.push({g,id,sheetId,rows,values,accounts,...p});
  }
  const results=[];
  for(const p of plans){
    group=p.g;phase="sheet_recheck";
    const current=await read(p.id,p.rows);
    if(JSON.stringify(current)!==JSON.stringify(p.values))throw new Error("CONCURRENT_SHEET_CHANGE");
    const currentFormula=await read(p.id,p.rows,"FORMULA");
    if(currentFormula.some(r=>r.some(v=>typeof v==="string"&&v.startsWith("="))))throw new Error("FORMULA_PRESENT");
    const requests=[];
    if(p.expected.length>p.rows)requests.push({appendDimension:{sheetId:p.sheetId,dimension:"ROWS",length:p.expected.length-p.rows}});
    const newRows=p.expected.length-p.values.length;
    if(newRows>0)requests.push(
      {repeatCell:{range:{sheetId:p.sheetId,startRowIndex:p.values.length,endRowIndex:p.expected.length,startColumnIndex:0,endColumnIndex:1},cell:{userEnteredFormat:{numberFormat:{type:"DATE",pattern:"dd/mm/yyyy"}}},fields:"userEnteredFormat.numberFormat"}},
      {repeatCell:{range:{sheetId:p.sheetId,startRowIndex:p.values.length,endRowIndex:p.expected.length,startColumnIndex:1,endColumnIndex:4},cell:{userEnteredFormat:{numberFormat:{type:"NUMBER",pattern:"#,##0"}}},fields:"userEnteredFormat.numberFormat"}}
    );
    for(const c of p.cells)requests.push({updateCells:{range:{sheetId:p.sheetId,startRowIndex:c.row,endRowIndex:c.row+1,startColumnIndex:c.col,endColumnIndex:c.col+1},rows:[{values:[c.clear?{}:{userEnteredValue:{numberValue:c.value}}]}],fields:"userEnteredValue"}});
    phase="sheet_write";
    if(requests.length)await request(api(p.id)+":batchUpdate",{method:"POST",data:{requests}});
    phase="verify";
    assertReadback(await read(p.id,Math.max(p.rows,p.expected.length)),p.expected,p.g);
    const result={group:p.g,accounts:p.accounts,sourceCells:p.sourceCount,changedCells:p.cells.length,clearedTrial:p.cells.filter(c=>c.clear).length,missing:p.missing,newRows};
    results.push(result);
    console.log(JSON.stringify({event:"GROUP_SYNC_OK",...result,through:end}));
  }
  console.log(JSON.stringify({event:"ALL_SYNC_OK",from:FROM,through:end,groups:results,databaseWrites:0}));
}catch(error){
  const safe=typeof error?.message==="string"&&/^[A-Z0-9_]{1,80}$/.test(error.message)?error.message:null;
  console.error(JSON.stringify({event:"SYNC_FAILED",phase,group,status:typeof error?.response?.status==="number"?error.response.status:null,reason:safe,code:typeof error?.code==="string"&&/^[A-Z0-9_]{1,50}$/.test(error.code)?error.code:null}));
  process.exitCode=1;
}finally{if(connection)await connection.end().catch(()=>{});}
