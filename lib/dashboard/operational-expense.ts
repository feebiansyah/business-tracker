import "server-only";
import { Prisma } from "../generated/prisma/client.ts";

type Database = Pick<Prisma.TransactionClient, "shopeeAccount">;
export class OperationalValidationError extends Error {}

export function parseOperationalAmount(raw: unknown): string {
  if (typeof raw !== "string" || !/^\d*$/.test(raw.trim())) throw new OperationalValidationError("Operasional harus bilangan bulat rupiah nonnegatif, tanpa pemisah ribuan.");
  const value = raw.trim().replace(/^0+/, "") || "0";
  if (value.length > 15) throw new OperationalValidationError("Operasional maksimal Rp999.999.999.999.999.");
  return value;
}
export async function saveOperationalExpense(db: Database, shopeeAccountId: number, raw: unknown): Promise<string> {
  if (!Number.isSafeInteger(shopeeAccountId) || shopeeAccountId <= 0) throw new OperationalValidationError("Akun Shopee tidak valid.");
  const amount = new Prisma.Decimal(parseOperationalAmount(raw));
  try {
    const saved = await db.shopeeAccount.update({ where: { id: shopeeAccountId }, data: { operationalAmount: amount }, select: { operationalAmount: true } });
    return saved.operationalAmount.toString();
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") throw new OperationalValidationError("Akun Shopee tidak ditemukan.");
    throw error;
  }
}
