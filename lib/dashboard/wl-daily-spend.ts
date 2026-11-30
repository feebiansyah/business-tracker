import Decimal from "decimal.js";
import { Prisma } from "../generated/prisma/client.ts";

type WlDailySpendDb = Pick<Prisma.TransactionClient, "$queryRaw">;
const ExactDecimal = Decimal.clone({ precision: 65 });

export type WlDailySpendRow = {
  metaAccountId: number;
  name: string;
  status: string;
  spend: string | null;
  costWithFee: string | null;
  commission: string | null;
  profit: string | null;
  profitPercent: string | null;
};

export type WlDailySpendDetail = {
  date: string;
  rows: WlDailySpendRow[];
  totalSpend: string | null;
  totalCostWithFee: string | null;
  totalCommission: string | null;
  totalProfit: string | null;
  totalProfitPercent: string | null;
  missingCount: number;
  complete: boolean;
};

function financials(spend: string | null, commission: string | null) {
  const cost = spend === null ? null : new ExactDecimal(spend).mul("1.05");
  const profit = cost === null || commission === null ? null : new ExactDecimal(commission).minus(cost);
  return {
    costWithFee: cost?.toString() ?? null,
    profit: profit?.toString() ?? null,
    profitPercent: profit === null || cost === null || cost.isZero() ? null : profit.div(cost).mul("100").toString(),
  };
}

export function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : parsed;
}

export async function getWlDailySpend(db: WlDailySpendDb, shopeeAccountId: number, date: string): Promise<WlDailySpendDetail> {
  const parsedDate = parseIsoDate(date);
  if (!Number.isSafeInteger(shopeeAccountId) || shopeeAccountId <= 0 || !parsedDate) {
    throw new Error("Target rincian Spend tidak valid.");
  }
  const accounts = await db.$queryRaw<{ metaAccountId: number; name: string; status: string; spend: Prisma.Decimal | null; commission: Prisma.Decimal | null }[]>(Prisma.sql`
    WITH scoped_wls AS (
      SELECT id,name,status FROM MetaAccount WHERE shopeeAccountId=${shopeeAccountId}
    ), spend_by_wl AS (
      SELECT s.metaAccountId,SUM(s.spend) AS spend FROM MetaAccountDailySpend s
      INNER JOIN scoped_wls w ON w.id=s.metaAccountId WHERE s.date=${parsedDate} GROUP BY s.metaAccountId
    ), commission_by_wl AS (
      SELECT c.metaAccountId,SUM(dm.commission) AS commission FROM Campaign c
      INNER JOIN scoped_wls w ON w.id=c.metaAccountId
      INNER JOIN CampaignDailyMetric dm ON dm.campaignId=c.id
      WHERE dm.date=${parsedDate} GROUP BY c.metaAccountId
    )
    SELECT w.id AS metaAccountId,w.name,w.status,s.spend,
      CASE WHEN c.commission IS NOT NULL THEN c.commission
        WHEN EXISTS(SELECT 1 FROM ShopeeCommissionImport i WHERE i.shopeeAccountId=${shopeeAccountId}
          AND ${parsedDate} BETWEEN i.dateFrom AND i.dateTo) THEN 0 ELSE NULL END AS commission
    FROM scoped_wls w LEFT JOIN spend_by_wl s ON s.metaAccountId=w.id
    LEFT JOIN commission_by_wl c ON c.metaAccountId=w.id ORDER BY w.name ASC
  `);
  let totalSpend: Decimal | null = null, totalCommission: Decimal | null = null;
  let missingCount = 0;
  const rows = accounts.map((account): WlDailySpendRow => {
    const spend = account.spend?.toString() ?? null;
    const commission = account.commission?.toString() ?? null;
    if (spend === null) missingCount += 1;
    else totalSpend = (totalSpend ?? new ExactDecimal(0)).plus(spend);
    if (commission !== null) totalCommission = (totalCommission ?? new ExactDecimal(0)).plus(commission);
    return {
      metaAccountId: account.metaAccountId,
      name: account.name,
      status: account.status,
      spend,
      commission,
      ...financials(spend,commission),
    };
  });
  const spend = totalSpend === null ? null : (totalSpend as Decimal).toString();
  const commission = totalCommission === null ? null : (totalCommission as Decimal).toString();
  const total = financials(spend,commission);
  return {
    date,
    rows,
    totalSpend: spend,
    totalCostWithFee: total.costWithFee,
    totalCommission: commission,
    totalProfit: total.profit,
    totalProfitPercent: total.profitPercent,
    missingCount,
    complete: missingCount === 0,
  };
}
