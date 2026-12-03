import "server-only";
import { Prisma } from "@/lib/generated/prisma/client";
import { analyzeCampaign, getAnalysisCutoff, unavailableCampaignAnalysis, type AnalysisDay, type CampaignAnalysisResult } from "./campaign-analysis.ts";
import type { CampaignMode } from "./campaign-modes.ts";

type AnalysisSqlRow = { id: number; campaignStatus: string | null; wlStatus: string; lastMetaSyncAt: Date | string | null; historySyncedThrough: Date | string | null; date: Date | string | null; spend: Prisma.Decimal | null; commission: Prisma.Decimal | null; covered: bigint | number | boolean };

export async function readCampaignAnalyses(db: Pick<Prisma.TransactionClient, "$queryRaw">, shopeeAccountId: number, mode: CampaignMode, campaignIds: readonly number[], now: string): Promise<Map<number, CampaignAnalysisResult>> {
  const ids = [...new Set(campaignIds)];
  const unavailable = () => new Map(ids.map(id => [id, unavailableCampaignAnalysis({ now, campaignStatus: null, wlStatus: null, lastMetaSyncAt: null, historySyncedThrough: null })]));
  if (!ids.length) return new Map();
  if (!Number.isSafeInteger(shopeeAccountId) || shopeeAccountId <= 0 || ids.length > 100 || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) return unavailable();
  try {
    const cutoff = new Date(`${getAnalysisCutoff(now)}T00:00:00.000Z`);
    // Rank spend-positive days BEFORE limiting: zero-spend days/calendar gaps must
    // not hide recent evaluation days, and an uncovered spend day must stay in view.
    // Each source is scoped before joining. Exact campaign/date coverage is queried
    // in this same bulk SELECT (unique index), never through a per-campaign DB call.
    const rows = await db.$queryRaw<AnalysisSqlRow[]>(Prisma.sql`
      WITH ranked AS (
        SELECT dm.campaignId,dm.date,dm.spend,dm.commission,
          ROW_NUMBER() OVER (PARTITION BY dm.campaignId ORDER BY dm.date DESC) AS dayRank
        FROM CampaignDailyMetric dm
        INNER JOIN Campaign scoped ON scoped.id=dm.campaignId
        INNER JOIN MetaAccount owner ON owner.id=scoped.metaAccountId
        WHERE owner.shopeeAccountId=${shopeeAccountId} AND dm.campaignId IN (${Prisma.join(ids)})
          AND dm.date <= ${cutoff} AND dm.spend > 0
      )
      SELECT c.id,c.metaStatus AS campaignStatus,ma.status AS wlStatus,sa.lastMetaSyncAt,c.historySyncedThrough,
        r.date,r.spend,r.commission,
        EXISTS(SELECT 1 FROM ShopeeCommissionCoverage coverage WHERE coverage.campaignId=c.id AND coverage.date=r.date) AS covered
      FROM Campaign c INNER JOIN MetaAccount ma ON ma.id=c.metaAccountId
      INNER JOIN ShopeeAccount sa ON sa.id=ma.shopeeAccountId
      LEFT JOIN ranked r ON r.campaignId=c.id AND r.dayRank <= 5
      WHERE ma.shopeeAccountId=${shopeeAccountId} AND c.id IN (${Prisma.join(ids)})
      ORDER BY c.id ASC,r.date DESC
    `);
    const grouped = new Map<number, { context: AnalysisSqlRow; daily: AnalysisDay[] }>();
    for (const row of rows) {
      if (!ids.includes(row.id)) throw new Error("Unexpected analysis mapping");
      const group = grouped.get(row.id) ?? { context: row, daily: [] };
      if (row.date !== null) group.daily.push({ date: row.date instanceof Date ? row.date.toISOString().slice(0, 10) : row.date, spend: row.spend?.toString() ?? null, commission: row.commission?.toString() ?? null, commissionCovered: Boolean(row.covered) });
      grouped.set(row.id, group);
    }
    const results = unavailable();
    for (const [id, { context, daily }] of grouped) results.set(id, analyzeCampaign({ mode, now, campaignStatus: context.campaignStatus, wlStatus: context.wlStatus,
      historySyncedThrough: context.historySyncedThrough instanceof Date ? context.historySyncedThrough.toISOString().slice(0, 10) : context.historySyncedThrough,
      lastMetaSyncAt: context.lastMetaSyncAt instanceof Date ? context.lastMetaSyncAt.toISOString() : context.lastMetaSyncAt, daily }));
    return results;
  } catch { return unavailable(); }
}
