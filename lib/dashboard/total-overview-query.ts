import "server-only";
import Decimal from "decimal.js";
import { Prisma } from "../generated/prisma/client.ts";
import { CLICKADU_USD_IDR_RATE } from "../clickadu-history/financials.ts";
import { ADSTERRA_USD_IDR_RATE } from "../adsterra-history/financials.ts";
import { calculateTotalDay, summarizeTotalDays, type TotalSource } from "./total-overview.ts";
import { parseDashboardParams } from "./params.ts";

type Amount = Prisma.Decimal | string | number | null;
type Row = {
  date: Date; metaCount: bigint; clickaduCount: bigint; adsterraCount: bigint;
  metaSpend: Amount; metaSpendCount: bigint; metaCommission: Amount;
  clickaduSpend: Amount; clickaduCommission: Amount; clickaduSpendCount: bigint; clickaduCommissionCount: bigint;
  adsterraSpend: Amount; adsterraCommission: Amount; adsterraSpendCount: bigint; adsterraCommissionCount: bigint;
  operational: Amount;
};
const amount = (value: Amount) => value === null ? null : new Decimal(value.toString()).toString();
const convert = (value: Amount, rate: string) => value === null ? null : new Decimal(value.toString()).mul(rate).toString();

export async function getShopeeTotalOverview(db: Pick<Prisma.TransactionClient, "$queryRaw">, shopeeAccountId: number, from: string, to: string) {
  if (!Number.isSafeInteger(shopeeAccountId) || shopeeAccountId <= 0) throw new Error("Akun Shopee tidak valid.");
  const range = parseDashboardParams({ from, to }, []);
  // Aggregate each money source BEFORE joining dates. No campaign/spend fanout,
  // no paginated provider rows and no per-day or per-campaign queries.
  const rows = await db.$queryRaw<Row[]>(Prisma.sql`
    WITH scoped_wls AS (
      SELECT id FROM MetaAccount WHERE shopeeAccountId = ${shopeeAccountId}
    ), scoped_campaigns AS (
      SELECT c.id FROM Campaign c INNER JOIN scoped_wls wl ON wl.id = c.metaAccountId
    ), clickadu_configs AS (
      SELECT id FROM ClickaduCampaignConfig WHERE shopeeAccountId = ${shopeeAccountId}
    ), adsterra_configs AS (
      SELECT id FROM AdsterraCampaignConfig WHERE shopeeAccountId = ${shopeeAccountId}
    ), meta_spend AS (
      SELECT s.date, SUM(s.spend) AS spend, COUNT(s.spend) AS spendCount FROM MetaAccountDailySpend s
      INNER JOIN scoped_wls wl ON wl.id = s.metaAccountId
      WHERE (${range.from} = '' OR s.date >= ${range.from}) AND (${range.to} = '' OR s.date <= ${range.to}) GROUP BY s.date
    ), meta_commission AS (
      SELECT dm.date, SUM(dm.commission) AS commission FROM CampaignDailyMetric dm
      INNER JOIN scoped_campaigns c ON c.id = dm.campaignId
      WHERE (${range.from} = '' OR dm.date >= ${range.from}) AND (${range.to} = '' OR dm.date <= ${range.to}) GROUP BY dm.date
    ), clickadu AS (
      SELECT m.date, SUM(m.spendUsd) AS spend, SUM(m.commissionIdr) AS commission,
        COUNT(m.spendUsd) AS spendCount, COUNT(m.commissionIdr) AS commissionCount
      FROM ClickaduCampaignDailyMetric m INNER JOIN clickadu_configs c ON c.id = m.clickaduCampaignConfigId
      WHERE (${range.from} = '' OR m.date >= ${range.from}) AND (${range.to} = '' OR m.date <= ${range.to}) GROUP BY m.date
    ), adsterra AS (
      SELECT m.date, SUM(m.spendUsd) AS spend, SUM(m.commissionIdr) AS commission,
        COUNT(m.spendUsd) AS spendCount, COUNT(m.commissionIdr) AS commissionCount
      FROM AdsterraCampaignDailyMetric m INNER JOIN adsterra_configs c ON c.id = m.adsterraCampaignConfigId
      WHERE (${range.from} = '' OR m.date >= ${range.from}) AND (${range.to} = '' OR m.date <= ${range.to}) GROUP BY m.date
    ), operational AS (
      SELECT date, amount FROM ShopeeDailyOperationalExpense WHERE shopeeAccountId = ${shopeeAccountId}
        AND (${range.from} = '' OR date >= ${range.from}) AND (${range.to} = '' OR date <= ${range.to})
    ), dates AS (
      SELECT date FROM meta_spend UNION SELECT date FROM meta_commission
      UNION SELECT date FROM clickadu UNION SELECT date FROM adsterra UNION SELECT date FROM operational
    )
    SELECT d.date, (SELECT COUNT(*) FROM scoped_wls) AS metaCount,
      (SELECT COUNT(*) FROM clickadu_configs) AS clickaduCount, (SELECT COUNT(*) FROM adsterra_configs) AS adsterraCount,
      ms.spend AS metaSpend, ms.spendCount AS metaSpendCount,
      CASE WHEN mc.commission IS NOT NULL THEN mc.commission
        WHEN EXISTS (SELECT 1 FROM ShopeeCommissionImport i WHERE i.shopeeAccountId = ${shopeeAccountId} AND d.date BETWEEN i.dateFrom AND i.dateTo) THEN 0 ELSE NULL END AS metaCommission,
      cl.spend AS clickaduSpend, cl.commission AS clickaduCommission, cl.spendCount AS clickaduSpendCount, cl.commissionCount AS clickaduCommissionCount,
      ad.spend AS adsterraSpend, ad.commission AS adsterraCommission, ad.spendCount AS adsterraSpendCount, ad.commissionCount AS adsterraCommissionCount,
      o.amount AS operational
    FROM dates d LEFT JOIN meta_spend ms ON ms.date = d.date LEFT JOIN meta_commission mc ON mc.date = d.date
    LEFT JOIN clickadu cl ON cl.date = d.date LEFT JOIN adsterra ad ON ad.date = d.date LEFT JOIN operational o ON o.date = d.date
    ORDER BY d.date DESC
  `);
  const days = rows.map((row) => {
    const sources: TotalSource[] = [];
    if (Number(row.metaCount) > 0) sources.push({ name: "Meta", spend: amount(row.metaSpend), cost: convert(row.metaSpend, "1.05"), commission: amount(row.metaCommission), complete: Number(row.metaSpendCount) === Number(row.metaCount) && row.metaCommission !== null });
    for (const provider of [
      { name: "Clickadu", count: row.clickaduCount, spend: row.clickaduSpend, commission: row.clickaduCommission, spendCount: row.clickaduSpendCount, commissionCount: row.clickaduCommissionCount, rate: CLICKADU_USD_IDR_RATE },
      { name: "Adsterra", count: row.adsterraCount, spend: row.adsterraSpend, commission: row.adsterraCommission, spendCount: row.adsterraSpendCount, commissionCount: row.adsterraCommissionCount, rate: ADSTERRA_USD_IDR_RATE },
    ]) if (Number(provider.count) > 0) {
      const spend = convert(provider.spend, provider.rate);
      sources.push({ name: provider.name, spend, cost: spend, commission: amount(provider.commission), complete: Number(provider.spendCount) === Number(provider.count) && Number(provider.commissionCount) === Number(provider.count) });
    }
    return calculateTotalDay({ date: row.date.toISOString().slice(0, 10), sources, operational: amount(row.operational) ?? "0" });
  });
  return { days, summary: summarizeTotalDays(days) };
}
