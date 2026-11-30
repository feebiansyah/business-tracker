"use server";

import { requireUser } from "@/lib/auth/session";
import { getWlDailySpend, parseIsoDate, type WlDailySpendDetail } from "@/lib/dashboard/wl-daily-spend";
import { prisma } from "@/lib/prisma";

type Result = { success: true; data: WlDailySpendDetail } | { success: false; message: string };

function parseInput(value: unknown): { shopeeAccountId: number; date: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).length !== 2 || !Object.hasOwn(input, "shopeeAccountId") || !Object.hasOwn(input, "date")
    || !Number.isSafeInteger(input.shopeeAccountId) || (input.shopeeAccountId as number) <= 0
    || typeof input.date !== "string" || !parseIsoDate(input.date)) return null;
  return { shopeeAccountId: input.shopeeAccountId as number, date: input.date };
}

export async function getWlDailySpendAction(input: unknown): Promise<Result> {
  await requireUser({ readOnly: true });
  const parsed = parseInput(input);
  if (!parsed) return { success: false, message: "Target rincian Spend tidak valid." };
  try {
    return { success: true, data: await getWlDailySpend(prisma, parsed.shopeeAccountId, parsed.date) };
  } catch {
    return { success: false, message: "Rincian Spend per WL gagal dimuat." };
  }
}
