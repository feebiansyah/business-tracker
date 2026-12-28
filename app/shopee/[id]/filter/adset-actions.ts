"use server";

import { requireUser } from "@/lib/auth/session";
import { getAdSetHistory } from "@/lib/filter/adset-queries";
import { parseAdSetHistoryParams } from "@/lib/filter/adset-history";
import { prisma } from "@/lib/prisma";
import { buildManualMetricUpdate } from "@/lib/filter/manual-metric";
import { campaignModeWhere } from "@/lib/filter/queries";
import { campaignModes } from "@/lib/filter/campaign-modes";
import type { CampaignMode } from "@/lib/filter/campaign-modes";

export async function getAdSetHistoryAction(shopeeAccountId: number, mode: CampaignMode, campaignId: number, adSetId: number, params: unknown) {
  await requireUser();
  try {
    const data = await getAdSetHistory(shopeeAccountId, mode, campaignId, adSetId, parseAdSetHistoryParams(params));
    return data ? { success: true as const, data } : { success: false as const, message: "Histori Ad Set tidak ditemukan dalam akun Shopee dan Campaign ini." };
  } catch {
    return { success: false as const, message: "Histori Ad Set gagal dimuat. Coba buka kembali." };
  }
}

export async function updateAdSetDailyMetricManualAction(shopeeAccountId: number, mode: CampaignMode, campaignId: number, adSetId: number, metricId: number, note: string, completed: boolean) {
  await requireUser();
  if (![shopeeAccountId, campaignId, adSetId, metricId].every(value => Number.isSafeInteger(value) && value > 0) || !campaignModes.includes(mode) || typeof note !== "string" || typeof completed !== "boolean") {
    return { success: false, message: "Data Note/Selesai tidak valid." };
  }
  try {
    const result = await prisma.adSetDailyMetric.updateMany({
      where: { id: metricId, adSetId, adSet: { campaignId, campaign: { ...campaignModeWhere(mode), metaAccount: { shopeeAccountId } } } },
      data: buildManualMetricUpdate(note, completed),
    });
    return result.count === 1 ? { success: true, message: "Tersimpan" } : { success: false, message: "Histori Ad Set tidak ditemukan dalam akun Shopee dan Campaign ini." };
  } catch {
    return { success: false, message: "Gagal menyimpan. Coba kembali." };
  }
}
