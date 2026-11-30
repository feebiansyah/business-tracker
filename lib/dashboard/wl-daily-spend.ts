import Decimal from "decimal.js";
import type { Prisma } from "../generated/prisma/client";

type WlDailySpendDb = Pick<Prisma.TransactionClient, "metaAccount">;

export type WlDailySpendRow = {
  metaAccountId: number;
  name: string;
  status: string;
  spend: string | null;
  costWithFee: string | null;
};

export type WlDailySpendDetail = {
  date: string;
  rows: WlDailySpendRow[];
  totalSpend: string;
  totalCostWithFee: string;
  missingCount: number;
  complete: boolean;
};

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
  const accounts = await db.metaAccount.findMany({
    where: { shopeeAccountId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      status: true,
      dailySpends: { where: { date: parsedDate }, select: { spend: true }, take: 1 },
    },
  });
  let total = new Decimal(0);
  let missingCount = 0;
  const rows = accounts.map((account): WlDailySpendRow => {
    const spend = account.dailySpends[0]?.spend.toString() ?? null;
    if (spend === null) missingCount += 1;
    else total = total.plus(spend);
    return {
      metaAccountId: account.id,
      name: account.name,
      status: account.status,
      spend,
      costWithFee: spend === null ? null : new Decimal(spend).mul("1.05").toString(),
    };
  });
  return {
    date,
    rows,
    totalSpend: total.toString(),
    totalCostWithFee: total.mul("1.05").toString(),
    missingCount,
    complete: missingCount === 0,
  };
}
