import type { Prisma } from "../generated/prisma/client.ts";
import { matchCommissionAggregates } from "./matching.ts";
import { matchClickAggregates } from "../shopee-click-import/matching.ts";
import { buildMatchDigest, sha256 } from "./fingerprint.ts";
import { buildClickMatchDigest } from "../shopee-click-import/fingerprint.ts";
import { ShopeeImportError } from "./errors.ts";
import type { CommissionAggregate, MatchDigestInput, MatchedCommission } from "./types.ts";
import type { ClickAggregate, ClickAggregation, ClickMatch, MatchedClick } from "../shopee-click-import/types.ts";

export const ADSET_ROLLUP = "ADSET_ROLLUP";
export type ShopeeMetric = "commission" | "shopeeClicks";
export type AdSetCandidate = { id: number; metaAdSetId: string; campaignId: number; name: string };
export type AdSetCommission = MatchedCommission & { adSetId: number; metaAdSetId: string };
export type AdSetClick = MatchedClick & { adSetId: number; metaAdSetId: string };
export type AttributionDb = Pick<Prisma.TransactionClient, "shopeeAccount" | "adSet" | "campaignDailyMetric">;
export const metricDate = (date: string) => new Date(`${date}T00:00:00.000Z`);

export function loadShopeeAdSetCandidates(db: Pick<AttributionDb, "adSet">, shopeeAccountId: number): Promise<AdSetCandidate[]> {
  return db.adSet.findMany({ where: { campaign: { metaAccount: { shopeeAccountId } } },
    select: { id: true, metaAdSetId: true, campaignId: true, name: true }, orderBy: { id: "asc" } });
}

// Reuse Barra's exact normalization/conflict rules and existing unmatched DTOs.
// The old matcher's projected ID is an Ad Set ID here, then resolved explicitly.
export function matchAdSetCommissions(rows: CommissionAggregate[], sets: AdSetCandidate[]) {
  const match = matchCommissionAggregates(rows, sets);
  const byId = new Map(sets.map(set => [set.id, set]));
  return { ...match, matched: match.matched.map(row => {
    const set = byId.get(row.campaignId)!;
    return { ...row, campaignId: set.campaignId, adSetId: set.id, metaAdSetId: set.metaAdSetId };
  }) };
}
export function matchAdSetClicks(rows: ClickAggregate[], sets: AdSetCandidate[]) {
  const match = matchClickAggregates(rows, sets);
  const byId = new Map(sets.map(set => [set.id, set]));
  return { ...match, matched: match.matched.map(row => {
    const set = byId.get(row.campaignId)!;
    return { ...row, campaignId: set.campaignId, adSetId: set.id, metaAdSetId: set.metaAdSetId };
  }) };
}

export async function assertNoLegacy(db: Pick<AttributionDb, "campaignDailyMetric">, shopeeAccountId: number, metric: ShopeeMetric, from: string, to: string) {
  const source = metric === "commission" ? "commissionSource" : "shopeeClicksSource";
  const where: Prisma.CampaignDailyMetricWhereInput = {
    campaign: { metaAccount: { shopeeAccountId } }, date: { gte: metricDate(from), lte: metricDate(to) },
    [metric]: { not: null }, OR: [{ [source]: null }, { [source]: { not: ADSET_ROLLUP } }],
  };
  const conflicts = await db.campaignDailyMetric.findMany({ where, select: { campaignId: true, date: true }, take: 10, orderBy: [{ date: "asc" }, { campaignId: "asc" }] });
  if (conflicts.length) throw new ShopeeImportError("LEGACY_METRIC_CONFLICT", `Import ${metric === "commission" ? "komisi" : "klik"} Ad Set ditolak: konflik histori legacy akun Shopee pada ${conflicts.map(row => `${row.date.toISOString().slice(0, 10)} (Campaign ${row.campaignId})`).join(", ")}. Data lama dipertahankan; tidak ada data atau coverage import yang disimpan.`);
}

export function assertNoAmbiguousSets(rows: { reason: string; tagLink2: string; date: string }[]) {
  const conflicts = rows.filter(row => row.reason === "AMBIGUOUS_CAMPAIGN_NAME");
  if (conflicts.length) throw new ShopeeImportError("AMBIGUOUS_AD_SET", `Import ditolak: ${conflicts.length} group memiliki nama Ad Set lebih dari satu. Periksa laporan unmatched pada Preview; tidak ada data atau coverage import yang disimpan.`);
}

function targetDigest(baseDigest: string, matched: { adSetId: number; metaAdSetId: string; campaignId: number; date: string }[]) {
  const targets = matched.map(({ adSetId, metaAdSetId, campaignId, date }) => ({ adSetId, metaAdSetId, campaignId, date })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return sha256(Buffer.from(JSON.stringify({ target: "ADSET_V1", baseDigest, targets })));
}
export function adSetCommissionDigest(accountId: number, result: MatchDigestInput & { matched: AdSetCommission[] }) {
  return targetDigest(buildMatchDigest(accountId, result), result.matched);
}
export function adSetClickDigest(accountId: number, result: ClickAggregation & ClickMatch & { matched: AdSetClick[] }) {
  return targetDigest(buildClickMatchDigest(accountId, result), result.matched);
}
