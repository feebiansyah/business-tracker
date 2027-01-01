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
  const auth = new GoogleAuth({credentials,scopes:["https://www.googleapis.com/auth/spreadsheets.readonly"]});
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
  console.log(JSON.stringify({event:"DRY_RUN_OK",from:FROM,to:end,accounts,spend,spreadsheetWrites:0,databaseWrites:0}));
} catch(error) {
  // Never print exception messages, request objects, credentials, or database URLs.
  console.error(JSON.stringify({event:"DRY_RUN_FAILED",phase,status:typeof error?.response?.status==="number"?error.response.status:null,code:typeof error?.code==="string" && /^[A-Z0-9_]{1,50}$/.test(error.code)?error.code:null}));
  process.exitCode=1;
} finally {
  if(connection) await connection.end().catch(()=>{});
}
