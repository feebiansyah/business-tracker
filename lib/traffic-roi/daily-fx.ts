import Decimal from "decimal.js";

const cutoff = "2027-01-01";
const oldRate = "19000";
const newRate = "20000";

export function trafficUsdIdrRate(date: string) {
  return date >= cutoff ? newRate : oldRate;
}

// Only fixed SQL date identifiers from the reporting queries are accepted.
export function trafficFxSql(column: "date" | "metric.date") {
  return `(CASE WHEN ${column} >= '${cutoff}' THEN ${newRate} ELSE ${oldRate} END)`;
}

export function trafficFinancialsFromIdr(spendIdr: string | null, commissionIdr: string | null) {
  return { spendIdr, profitIdr: spendIdr === null || commissionIdr === null ? null : new Decimal(commissionIdr).minus(spendIdr).toString() };
}

export function trafficDailyFinancials(spendUsd: string | null, commissionIdr: string | null, date: string) {
  return trafficFinancialsFromIdr(spendUsd === null ? null : new Decimal(spendUsd).mul(trafficUsdIdrRate(date)).toString(), commissionIdr);
}
