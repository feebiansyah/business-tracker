"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { OperationalValidationError, saveOperationalExpense } from "@/lib/dashboard/operational-expense";

export async function saveOperationalExpenseAction(shopeeAccountId: number, date: string, amount: string) {
  await requireUser();
  try {
    const saved = await saveOperationalExpense(prisma, shopeeAccountId, date, amount);
    revalidatePath(`/shopee/${shopeeAccountId}`);
    return { success: true as const, amount: saved, message: "Tersimpan" };
  } catch (error) {
    return { success: false as const, message: error instanceof OperationalValidationError ? error.message : "Penyimpanan belum dapat dipastikan. Muat ulang untuk memeriksa nilai sebelum mencoba kembali." };
  }
}
