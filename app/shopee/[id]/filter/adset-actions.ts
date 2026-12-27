"use server";

import { requireUser } from "@/lib/auth/session";
import { getAdSetHistory } from "@/lib/filter/adset-queries";
import { parseAdSetHistoryParams } from "@/lib/filter/adset-history";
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
