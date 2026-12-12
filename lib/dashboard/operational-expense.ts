import "server-only";
import { Prisma } from "../generated/prisma/client.ts";

type Database = Pick<Prisma.TransactionClient, "shopeeAccount" | "shopeeDailyOperationalExpense">;
export class OperationalValidationError extends Error {}

export function parseOperationalAmount(raw: unknown): string {
  if (typeof raw !== "string" || !/^\d*$/.test(raw.trim())) throw new OperationalValidationError("Operasional harus bilangan bulat rupiah nonnegatif, tanpa pemisah ribuan.");
  const value = raw.trim().replace(/^0+/, "") || "0";
  if (value.length > 15) throw new OperationalValidationError("Operasional maksimal Rp999.999.999.999.999.");
  return value;
}
export async function saveOperationalExpense(db: Database, shopeeAccountId: number, date: string, raw: unknown): Promise<string> {
  if (!Number.isSafeInteger(shopeeAccountId) || shopeeAccountId <= 0) throw new OperationalValidationError("Akun Shopee tidak valid.");
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < "1000-01-01" || date > "9999-12-31") throw new OperationalValidationError("Tanggal tidak valid.");
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new OperationalValidationError("Tanggal tidak valid.");
  const amount = new Prisma.Decimal(parseOperationalAmount(raw));
  if (!await db.shopeeAccount.findUnique({ where: { id: shopeeAccountId }, select: { id: true } })) throw new OperationalValidationError("Akun Shopee tidak ditemukan.");
  const saved = await db.shopeeDailyOperationalExpense.upsert({
    where: { shopeeAccountId_date: { shopeeAccountId, date: parsed } },
    create: { shopeeAccountId, date: parsed, amount }, update: { amount }, select: { amount: true },
  });
  return saved.amount.toString();
}
