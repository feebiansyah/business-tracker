export const FROM = "2026-12-28";
export const GROUP = "ABDAN";
export const SHEET_ID = "1GkJti6CMU_fcI9WOmJfxTajdNGNEsWid5pGmLRujAjg";
export const HEADERS = ["Tanggal", "ABDAN", "ABDAN2", "ABDAN3"];
const normalize = (value) => String(value ?? "").trim().toUpperCase().replace(/\s+/g, "");
export function matchAccounts(rows) {
  return HEADERS.slice(1).map(label => {
    const matches = rows.filter(row => normalize(row.name) === label);
    if (matches.length !== 1) throw new Error("ACCOUNT_MAPPING_" + label);
    return {label, id: matches[0].id, name: matches[0].name};
  });
}
export function sheetSerialDate(value) {
  if (!Number.isSafeInteger(value)) throw new Error("DATE_NOT_SERIAL");
  return new Date(Date.UTC(1899,11,30) + value * 86400000).toISOString().slice(0,10);
}
export function validateSheet(values) {
  if (!Array.isArray(values) || values.length < 2 || values[0].length !== 4 ||
     HEADERS.some((label,i) => normalize(values[0][i]) !== normalize(label))) throw new Error("HEADER_MISMATCH");
  let previous = "";
  return values.slice(1).map((row,i) => {
    if (!Array.isArray(row) || row.length > 4) throw new Error("UNEXPECTED_ROW");
    const date = sheetSerialDate(row[0]);
    if (i === 0 && date !== FROM) throw new Error("FIRST_DATE_MISMATCH");
    if (previous && new Date(previous + "T00:00:00Z").getTime()+86400000 !== new Date(date+"T00:00:00Z").getTime()) throw new Error("DATE_GAP_OR_DUPLICATE");
    for (const val of row.slice(1)) if (val !== "" && (typeof val !== "number" || !Number.isFinite(val) || val < 0)) throw new Error("INVALID_EXISTING_BUDGET");
    previous = date;
    return {date, row:i+2};
  });
}
export function jakartaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const get = key => parts.find(part=>part.type===key).value;
  return get("year")+"-"+get("month")+"-"+get("day");
}
export function validateSpend(rows, accounts, end) {
  const validIds = new Set(accounts.map(a=>a.id));
  const unique = new Set();
  return rows.map(row => {
    const amount = Number(row.spend);
    if (!validIds.has(row.accountId) || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date < FROM || row.date > end ||
        row.spend === null || row.spend === "" || !Number.isFinite(amount) || amount < 0) throw new Error("INVALID_SPEND");
    const key = row.accountId+"|"+row.date;
    if(unique.has(key)) throw new Error("DUPLICATE_SPEND");
    unique.add(key);
    return {accountId:row.accountId,date:row.date,spend:amount};
  });
}
