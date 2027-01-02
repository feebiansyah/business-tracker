import "server-only";
import Decimal from "decimal.js";
import { Prisma } from "../generated/prisma/client.ts";
import { trafficUsdIdrRate } from "../traffic-roi/daily-fx.ts";
import { calculateTotalDay, summarizeTotalDays } from "./total-overview.ts";
import { parseDashboardParams } from "./params.ts";

type Amount = Prisma.Decimal | string | number | null;
type Row = { date: Date; metaSpend: Amount; metaCommission: Amount; metaCommissionCount: bigint | null; clickaduSpend: Amount; clickaduCommission: Amount; clickaduCommissionCount: bigint | null; adsterraSpend: Amount; adsterraCommission: Amount; adsterraCommissionCount: bigint | null };
const amount = (value: Amount) => new Decimal(value?.toString() ?? "0").toString();
const convert = (value: Amount, rate: string) => new Decimal(amount(value)).mul(rate).toString();
const commission = (value: Amount, storedCount: bigint | null) => Number(storedCount) > 0 ? amount(value) : null;

export async function getShopeeTotalOverview(db: Pick<Prisma.TransactionClient, "$queryRaw">, shopeeAccountId: number, from: string, to: string, operationalAmount = "0") {
  if (!Number.isSafeInteger(shopeeAccountId) || shopeeAccountId <= 0) throw new Error("Akun Shopee tidak valid.");
  const range = parseDashboardParams({ from, to }, []);
  // Aggregate sources separately before joining dates, without campaign/spend fanout.
  const rows = await db.$queryRaw<Row[]>(Prisma.sql`
    WITH scoped_wls AS (
      SELECT id FROM MetaAccount WHERE shopeeAccountId = ${shopeeAccountId}
    ), scoped_campaigns AS (
      SELECT c.id FROM Campaign c INNER JOIN scoped_wls wl ON wl.id = c.metaAccountId
    ), meta_spend AS (
      SELECT s.date, SUM(s.spend) AS spend FROM MetaAccountDailySpend s INNER JOIN scoped_wls wl ON wl.id = s.metaAccountId
      WHERE (${range.from} = '' OR s.date >= ${range.from}) AND (${range.to} = '' OR s.date <= ${range.to}) GROUP BY s.date
    ), meta_commission AS (
      SELECT dm.date, SUM(dm.commission) AS commission, COUNT(dm.commission) AS commissionCount FROM CampaignDailyMetric dm INNER JOIN scoped_campaigns c ON c.id = dm.campaignId
      WHERE (${range.from} = '' OR dm.date >= ${range.from}) AND (${range.to} = '' OR dm.date <= ${range.to}) GROUP BY dm.date
    ), clickadu AS (
      SELECT m.date, SUM(m.spendUsd) AS spend, SUM(m.commissionIdr) AS commission, COUNT(m.commissionIdr) AS commissionCount
      FROM ClickaduCampaignDailyMetric m INNER JOIN ClickaduCampaignConfig c ON c.id = m.clickaduCampaignConfigId
      WHERE c.shopeeAccountId = ${shopeeAccountId} AND (${range.from} = '' OR m.date >= ${range.from}) AND (${range.to} = '' OR m.date <= ${range.to}) GROUP BY m.date
    ), adsterra AS (
      SELECT m.date, SUM(m.spendUsd) AS spend, SUM(m.commissionIdr) AS commission, COUNT(m.commissionIdr) AS commissionCount
      FROM AdsterraCampaignDailyMetric m INNER JOIN AdsterraCampaignConfig c ON c.id = m.adsterraCampaignConfigId
      WHERE c.shopeeAccountId = ${shopeeAccountId} AND (${range.from} = '' OR m.date >= ${range.from}) AND (${range.to} = '' OR m.date <= ${range.to}) GROUP BY m.date
    ), dates AS (
      SELECT date FROM meta_spend UNION SELECT date FROM meta_commission UNION SELECT date FROM clickadu UNION SELECT date FROM adsterra
    )
    SELECT d.date, ms.spend AS metaSpend, mc.commission AS metaCommission, mc.commissionCount AS metaCommissionCount,
      cl.spend AS clickaduSpend, cl.commission AS clickaduCommission, cl.commissionCount AS clickaduCommissionCount,
      ad.spend AS adsterraSpend, ad.commission AS adsterraCommission, ad.commissionCount AS adsterraCommissionCount
    FROM dates d LEFT JOIN meta_spend ms ON ms.date = d.date LEFT JOIN meta_commission mc ON mc.date = d.date
    LEFT JOIN clickadu cl ON cl.date = d.date LEFT JOIN adsterra ad ON ad.date = d.date ORDER BY d.date DESC
  `);
  const days = rows.map((row) => calculateTotalDay({ date: row.date.toISOString().slice(0, 10), operational: operationalAmount, sources: [
    { name: "Meta", spend: amount(row.metaSpend), cost: convert(row.metaSpend, "1.05"), commission: commission(row.metaCommission, row.metaCommissionCount) },
    { name: "Clickadu", spend: convert(row.clickaduSpend, trafficUsdIdrRate(row.date.toISOString().slice(0, 10))), cost: convert(row.clickaduSpend, trafficUsdIdrRate(row.date.toISOString().slice(0, 10))), commission: commission(row.clickaduCommission, row.clickaduCommissionCount) },
    { name: "Adsterra", spend: convert(row.adsterraSpend, trafficUsdIdrRate(row.date.toISOString().slice(0, 10))), cost: convert(row.adsterraSpend, trafficUsdIdrRate(row.date.toISOString().slice(0, 10))), commission: commission(row.adsterraCommission, row.adsterraCommissionCount) },
  ] }));
  return { days, summary: summarizeTotalDays(days) };
}
