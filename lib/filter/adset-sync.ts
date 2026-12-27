import "server-only";

import { Prisma } from "@/lib/generated/prisma/client";
import type { MetaAd, MetaAdSet, MetaAdSetInsight } from "@/lib/meta/types";
import { planCampaignCoverage } from "./sync-planning";
import { inactiveThroughDate, syncDate } from "./meta-sync-work";

type HierarchyDb = Pick<Prisma.TransactionClient, "adSet" | "ad" | "adSetDailyMetric" | "adSetInsightCoverage">;
export type StoredAdSetScope = { id: number; metaAdSetId: string; metaCampaignId: string; startDate: string | null; historySyncedThrough: string | null };
export type AdSetHistoryRange = { since: string; until: string; adSetIds: number[] };
export type AdSetHistoryPlan = { adSets: StoredAdSetScope[]; ranges: AdSetHistoryRange[]; missingStartAdSetIds: number[] };
export type AdParent = { id: number; metaCampaignId: string };

function identity(value: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 100) throw new Error("Identitas hierarki Meta tidak valid.");
  return value;
}

export class AdSetHierarchyIncompleteError extends Error {
  constructor(metaAdSetId: string) {
    super(`Hierarki Ad Set belum lengkap: insights memuat Ad Set ${identity(metaAdSetId)} yang tidak dikenal dalam snapshot run. Angka belum seluruhnya teratribusi; jalankan Sync ulang metadata.`);
    this.name = "AdSetHierarchyIncompleteError";
  }
}

function dateTime(value: string | undefined) {
  if (value === undefined) return undefined;
  const parsed = new Date(value);
  if (!value || !Number.isFinite(+parsed)) throw new Error("Tanggal metadata Meta tidak valid.");
  return parsed;
}

function decimal(value: string | null | undefined, integerDigits: number) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !/^\d+(\.\d+)?$/.test(value)) throw new Error("Angka Meta tidak valid.");
  const parsed = new Prisma.Decimal(value);
  if (!parsed.isFinite() || parsed.lt(0) || parsed.gte(new Prisma.Decimal(10).pow(integerDigits))) throw new Error("Angka Meta di luar batas penyimpanan.");
  return value;
}

function metadata(row: MetaAd | MetaAdSet, observedAt: Date) {
  identity(row.id);
  if (typeof row.name !== "string") throw new Error("Nama hierarki Meta tidak tersedia.");
  return {
    name: row.name,
    ...(row.status === undefined ? {} : { metaStatus: row.status }),
    ...(row.effective_status === undefined ? {} : { effectiveStatus: row.effective_status }),
    ...(row.created_time === undefined ? {} : { metaCreatedAt: dateTime(row.created_time) }),
    ...(row.updated_time === undefined ? {} : { metaUpdatedAt: dateTime(row.updated_time) }),
    metadataSyncedAt: observedAt,
  };
}

// Caller supplies the fenced transaction. Updates never move an existing Meta ID to another parent.
export async function persistAdSetMetadata(db: HierarchyDb, rows: MetaAdSet[], campaigns: Map<string, number>, observedAt: Date) {
  for (const row of rows) {
    const campaignId = campaigns.get(row.campaign_id);
    if (campaignId === undefined) throw new Error("Ad Set di luar scope Campaign tersimpan.");
    const old = await db.adSet.findUnique({ where: { metaAdSetId: identity(row.id) }, select: { campaignId: true } });
    if (old && old.campaignId !== campaignId) throw new Error("Induk Ad Set berubah.");
    const fields = {
      ...metadata(row, observedAt),
      ...(row.daily_budget === undefined ? {} : { dailyBudget: decimal(row.daily_budget, 16) }),
      ...(row.lifetime_budget === undefined ? {} : { lifetimeBudget: decimal(row.lifetime_budget, 16) }),
      ...(row.start_time === undefined ? {} : { startTime: dateTime(row.start_time) }),
      ...(row.end_time === undefined ? {} : { endTime: dateTime(row.end_time) }),
    };
    const stored = await db.adSet.upsert({ where: { metaAdSetId: row.id }, create: { metaAdSetId: row.id, campaignId, ...fields }, update: fields });
    if (stored.campaignId !== campaignId) throw new Error("Induk Ad Set berubah saat penyimpanan.");
  }
}

export async function persistAdMetadata(db: HierarchyDb, rows: MetaAd[], adSets: Map<string, AdParent>, observedAt: Date) {
  if (!rows.length) return;
  const existing = await db.ad.findMany({
    where: { metaAdId: { in: [...new Set(rows.map(row => identity(row.id)))] } },
    select: { metaAdId: true, adSetId: true },
  });
  const existingParents = new Map(existing.map(row => [row.metaAdId, row.adSetId]));
  for (const row of rows) {
    const parent = adSets.get(row.adset_id);
    if (!parent || parent.metaCampaignId !== row.campaign_id) throw new Error("Ads di luar scope Ad Set tersimpan.");
    const oldParent = existingParents.get(row.id);
    if (oldParent !== undefined && oldParent !== parent.id) throw new Error("Induk Ads berubah.");
    const fields = metadata(row, observedAt);
    const stored = await db.ad.upsert({ where: { metaAdId: row.id }, create: { metaAdId: row.id, adSetId: parent.id, ...fields }, update: fields });
    if (stored.adSetId !== parent.id) throw new Error("Induk Ads berubah saat penyimpanan.");
  }
}

// One scoped, narrow parent read per Ads batch; no history fields or unrelated Ad Sets.
export async function readAdParents(db: Pick<Prisma.TransactionClient, "adSet">, metaAccountId: number, rows: MetaAd[]): Promise<Map<string, AdParent>> {
  const metaAdSetIds = [...new Set(rows.map(row => identity(row.adset_id)))];
  if (!metaAdSetIds.length) return new Map();
  const parents = await db.adSet.findMany({
    where: { campaign: { metaAccountId }, metaAdSetId: { in: metaAdSetIds } },
    select: { id: true, metaAdSetId: true, campaign: { select: { metaCampaignId: true } } },
  });
  return new Map(parents.map(row => [row.metaAdSetId, { id: row.id, metaCampaignId: row.campaign.metaCampaignId }]));
}

export async function readAdSetScope(db: Pick<Prisma.TransactionClient, "adSet">, metaAccountId: number): Promise<StoredAdSetScope[]> {
  const rows = await db.adSet.findMany({
    where: { campaign: { metaAccountId } },
    select: { id: true, metaAdSetId: true, startTime: true, metaCreatedAt: true, historySyncedThrough: true, campaign: { select: { metaCampaignId: true } } },
    orderBy: { id: "asc" },
  });
  return rows.map(row => ({ id: row.id, metaAdSetId: row.metaAdSetId, metaCampaignId: row.campaign.metaCampaignId,
    startDate: row.startTime || row.metaCreatedAt ? syncDate((row.startTime ?? row.metaCreatedAt)!) : null,
    historySyncedThrough: row.historySyncedThrough?.toISOString().slice(0, 10) ?? null }));
}

// No dependency on Campaign checkpoints, budget eligibility, or Campaign history values.
export function planAdSetHistory(adSets: StoredAdSetScope[], targetDate: string, inactive: boolean): AdSetHistoryPlan {
  const through = inactive ? inactiveThroughDate(targetDate) : targetDate;
  const eligible = adSets.filter(row => !row.startDate || row.startDate <= through);
  const plan = planCampaignCoverage(eligible.map(row => ({ ...row, startDate: row.startDate })), targetDate);
  return { adSets, missingStartAdSetIds: eligible.filter(row => !row.startDate && !row.historySyncedThrough).map(row => row.id),
    ranges: plan.chunks.filter(r => r.since <= through).map(r => ({ since: r.since, until: r.until > through ? through : r.until, adSetIds: r.campaignIds })) };
}

function dateOnly(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Tanggal insights Ad Set tidak valid.");
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) throw new Error("Tanggal insights Ad Set tidak valid.");
  return date;
}

function insightFields(row: MetaAdSetInsight) {
  const spend = decimal(row.spend, 16), cpcFp = decimal(row.cost_per_inline_link_click, 14);
  let clickFp: number | undefined;
  if (row.inline_link_clicks !== undefined && row.inline_link_clicks !== null) {
    if (!/^\d+$/.test(row.inline_link_clicks)) throw new Error("Klik Meta tidak valid.");
    clickFp = Number(row.inline_link_clicks);
    if (!Number.isSafeInteger(clickFp) || clickFp > 2_147_483_647) throw new Error("Klik Meta di luar batas penyimpanan.");
  }
  return { ...(spend === undefined ? {} : { spend }), ...(clickFp === undefined ? {} : { clickFp }), ...(cpcFp === undefined ? {} : { cpcFp }) };
}

export async function persistAdSetInsightPage(db: HierarchyDb, scope: StoredAdSetScope[], range: AdSetHistoryRange, rows: MetaAdSetInsight[], finalPage: boolean, completedAt: Date) {
  const since = dateOnly(range.since), until = dateOnly(range.until);
  if (since > until) throw new Error("Rentang insights Ad Set tidak valid.");
  const selectedIds = new Set(range.adSetIds);
  const known = new Set(scope.map(s => s.metaAdSetId));
  const selected = new Map(scope.filter(s => selectedIds.has(s.id)).map(s => [s.metaAdSetId, s]));
  if (selected.size !== selectedIds.size) throw new Error("Scope checkpoint Ad Set tidak lengkap.");
  for (const row of rows) {
    const parent = selected.get(row.adset_id);
    // Account-wide insights may contain known objects outside this range, but an
    // unknown identity is a hierarchy gap, never permission to expand the snapshot.
    if (!parent) {
      if (!known.has(row.adset_id)) throw new AdSetHierarchyIncompleteError(row.adset_id);
      continue;
    }
    if (parent.metaCampaignId !== row.campaign_id) throw new Error("Induk insights Ad Set tidak sesuai.");
    const date = dateOnly(row.date_start);
    if (date < since || date > until || row.date_stop !== row.date_start) throw new Error("Insights Ad Set di luar rentang harian.");
    const fields = insightFields(row);
    await db.adSetDailyMetric.upsert({
      where: { adSetId_date: { adSetId: parent.id, date } },
      create: { adSetId: parent.id, date, spend: null, clickFp: null, cpcFp: null, ...fields },
      update: fields,
    });
  }
  if (!finalPage) return;
  // Coverage applies only to these selected IDs/range. It is not a guarantee of
  // full-run attribution; unknown identities abort their page before finalization.
  for (const adSetId of selectedIds) await db.adSetInsightCoverage.upsert({
    where: { adSetId_since_until: { adSetId, since, until } },
    create: { adSetId, since, until, completedAt }, update: { completedAt },
  });
  if (selectedIds.size) await db.adSet.updateMany({
    where: { id: { in: [...selectedIds] }, OR: [{ historySyncedThrough: null }, { historySyncedThrough: { lt: until } }] },
    data: { historySyncedThrough: until },
  });
}
