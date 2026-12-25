import "server-only";
import type { PrismaClient } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { parsePostTypeInput, type PostTypeInput } from "@/lib/campaign-post-type/model";
import { writePostTypeOverride } from "@/lib/campaign-post-type/repository";
import { businessDate, dateValue } from "./model";
import { lockShopeeAccounts } from "@/lib/shopee/account-lock";

export type PrefilterPostTypeInput = PostTypeInput & { businessDate: string };
export async function savePrefilterPostType(value: PrefilterPostTypeInput, db: Pick<PrismaClient, "$transaction"> = prisma, now = new Date()) {
  const { businessDate: date, ...valueOnly } = value;
  const input = parsePostTypeInput(valueOnly);
  if (date !== businessDate(now)) throw new Error("Tanggal WIB berganti. Muat ulang PraFilter.");
  return db.$transaction(async tx => {
    await lockShopeeAccounts(tx,[input.shopeeAccountId]);
    const runs = await Promise.all((["AWAL", "AKHIR"] as const).map(async slot => {
      const where = { shopeeAccountId: input.shopeeAccountId, businessDate: dateValue(date), slot, finishedAt: { not: null } };
      return await tx.metaPrefilterRun.findFirst({ where: { ...where, status: "COMPLETE" }, orderBy: { revision: "desc" }, select: { id: true } })
        ?? await tx.metaPrefilterRun.findFirst({ where: { ...where, status: "PARTIAL" }, orderBy: { revision: "desc" }, select: { id: true } });
    }));
    const row = await tx.metaPrefilterRow.findFirst({
      where: { runId: { in: runs.flatMap(run => run ? [run.id] : []) }, metaCampaignId: input.metaCampaignId, spend: { gt: 0 } }, select: { id: true, metaAccountId: true },
    });
    if (!row) throw new Error("Campaign tidak tersedia dalam snapshot akun Shopee ini.");
    const owner = await tx.metaAccount.findFirst({ where: { id: row.metaAccountId, shopeeAccountId: input.shopeeAccountId }, select: { id: true } });
    if (!owner) throw new Error("WL campaign sudah tidak terhubung ke akun Shopee ini. Muat ulang sebelum mengubah Jenis.");
    return writePostTypeOverride(input, tx);
  }, { isolationLevel: "RepeatableRead", maxWait: 5_000, timeout: 10_000 });
}
