import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";
import { campaignModes, type CampaignMode } from "@/lib/filter/campaign-modes";
import { campaignModeWhere, type PageInfo } from "@/lib/filter/queries";
import { adSetFinancials, parseAdSetHistoryParams, type AdSetHistoryParams } from "@/lib/filter/adset-history";

export type CampaignAdSet = {
  id: number; metaAdSetId: string; campaignId: number; name: string;
  metaStatus: string | null; effectiveStatus: string | null;
  ads: { id: number; name: string }[];
};
export type CampaignAdSets = Record<number, CampaignAdSet[]>;
export type AdSetDailyRow = {
  note: string | null; completed: boolean;
  id: number; date: string; spend: number | null; costWithFee: number | null;
  clickFp: number | null; cpcFp: number | null;
  commission: number | null; shopeeClicks: number | null;
  profit: number | null; profitPercent: number | null; clickPercent: number | null; cpcShopee: number | null;
};
export type AdSetHistoryTotals = Omit<AdSetDailyRow, "id" | "date" | "note" | "completed">;
export type AdSetHistoryDetail = {
  adSet: { id: number; metaAdSetId: string; name: string; status: string | null; budget: number | null; startDate: string | null; totalSpend: number | null };
  campaign: { id: number; name: string; wlName: string };
  dailyMetrics: AdSetDailyRow[];
  totals: AdSetHistoryTotals;
  pagination: PageInfo;
  state: AdSetHistoryParams;
};

function validId(id: number) { return Number.isSafeInteger(id) && id > 0; }
function validScope(accountId: number, mode: CampaignMode) { return validId(accountId) && campaignModes.includes(mode); }

// Bound to the current Campaign page. Prisma batches the nested Ads relation;
// no child lookups in a loop and no daily-metric joins that could multiply totals.
export async function getCampaignAdSets(shopeeAccountId: number, mode: CampaignMode, campaignIds: number[]): Promise<CampaignAdSets> {
  if (!validScope(shopeeAccountId, mode) || !Array.isArray(campaignIds) || campaignIds.length > 100 || !campaignIds.every(validId)) return {};
  const ids = [...new Set(campaignIds)];
  if (!ids.length) return {};
  const result: CampaignAdSets = Object.fromEntries(ids.map(id => [id, []]));
  const rows = await prisma.adSet.findMany({
    where: { campaignId: { in: ids }, campaign: { ...campaignModeWhere(mode), metaAccount: { shopeeAccountId } } },
    select: {
      id: true, metaAdSetId: true, campaignId: true, name: true, metaStatus: true, effectiveStatus: true,
      ads: { select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  for (const row of rows) result[row.campaignId].push(row);
  return result;
}

export async function getAdSetHistory(shopeeAccountId: number, mode: CampaignMode, campaignId: number, adSetId: number, params: AdSetHistoryParams): Promise<AdSetHistoryDetail | null> {
  if (!validScope(shopeeAccountId, mode) || !validId(campaignId) || !validId(adSetId)) return null;
  const state = parseAdSetHistoryParams(params);
  const scope = { campaignId, campaign: { ...campaignModeWhere(mode), metaAccount: { shopeeAccountId } } };
  const adSet = await prisma.adSet.findFirst({
    where: { id: adSetId, ...scope },
    select: { id: true, metaAdSetId: true, name: true, metaStatus: true, effectiveStatus: true, dailyBudget: true, startTime: true, campaign: { select: { id: true, name: true, metaAccount: { select: { name: true } } } } },
  });
  if (!adSet) return null;
  const where = { adSetId, adSet: scope };
  const [total, spendAggregate] = await Promise.all([
    prisma.adSetDailyMetric.count({ where }),
    prisma.adSetDailyMetric.aggregate({ where, _sum: { spend: true, clickFp: true, commission: true, shopeeClicks: true }, _count: { spend: true, clickFp: true, commission: true, shopeeClicks: true } }),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / state.pageSize));
  const page = Math.min(state.page, pageCount);
  const field = state.sort === "costWithFee" ? "spend" : state.sort;
  // +5% preserves spend ordering; all optional metrics keep missing values last.
  const order: Prisma.AdSetDailyMetricOrderByWithRelationInput = (field === "date" || field === "completed")
    ? { [field]: state.dir }
    : { [field]: { sort: state.dir, nulls: "last" } };
  const rows = await prisma.adSetDailyMetric.findMany({
    where,
    select: { id: true, date: true, spend: true, clickFp: true, cpcFp: true, commission: true, shopeeClicks: true, note: true, completed: true },
    orderBy: [order, { id: "asc" }],
    skip: (page - 1) * state.pageSize, take: state.pageSize,
  });
  const totalSpend = total > 0 && spendAggregate._count.spend === total && spendAggregate._sum.spend !== null ? Number(spendAggregate._sum.spend) : null;
  const totalClickFp = total > 0 && spendAggregate._count.clickFp === total ? spendAggregate._sum.clickFp : null;
  const totalCommission = total > 0 && spendAggregate._count.commission === total && spendAggregate._sum.commission !== null ? Number(spendAggregate._sum.commission) : null;
  const totalShopeeClicks = total > 0 && spendAggregate._count.shopeeClicks === total ? spendAggregate._sum.shopeeClicks : null;
  return {
    adSet: { id: adSet.id, metaAdSetId: adSet.metaAdSetId, name: adSet.name, status: adSet.effectiveStatus ?? adSet.metaStatus,
      budget: adSet.dailyBudget === null ? null : Number(adSet.dailyBudget), startDate: adSet.startTime?.toISOString().slice(0, 10) ?? null,
      totalSpend },
    campaign: { id: adSet.campaign.id, name: adSet.campaign.name, wlName: adSet.campaign.metaAccount.name },
    dailyMetrics: rows.map(row => {
      const spend = row.spend === null ? null : Number(row.spend);
      const commission = row.commission === null ? null : Number(row.commission);
      return { id: row.id, note: row.note, completed: row.completed, date: row.date.toISOString().slice(0, 10), spend,
        clickFp: row.clickFp, cpcFp: row.cpcFp === null ? null : Number(row.cpcFp), commission, shopeeClicks: row.shopeeClicks,
        ...adSetFinancials(spend, commission, row.clickFp, row.shopeeClicks) };
    }),
    totals: { spend: totalSpend, commission: totalCommission, shopeeClicks: totalShopeeClicks,
      clickFp: totalClickFp, cpcFp: totalSpend === null || !totalClickFp ? null : totalSpend / totalClickFp,
      ...adSetFinancials(totalSpend, totalCommission, totalClickFp, totalShopeeClicks) },
    pagination: { total, page, pageCount, pageSize: state.pageSize }, state: { ...state, page },
  };
}
