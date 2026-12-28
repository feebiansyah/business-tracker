import { chunkValues, type ImportTransaction } from "./persistence.ts";
import { sha256 } from "./fingerprint.ts";
import { ShopeeImportError } from "./errors.ts";
import { ADSET_ROLLUP, metricDate, type AdSetCommission, type AdSetClick, type ShopeeMetric } from "./adset-attribution.ts";

// Called only under the account/WL locks in the financial import transaction.
// Snapshots are never reassigned: a fresh Preview cannot authorize moving money.
export async function reserveAdSetAttributions(tx: ImportTransaction, accountId: number, metric: ShopeeMetric,
  rows: readonly (AdSetCommission | AdSetClick)[], from: string, to: string) {
  if (!rows.length) return;
  const conflict = () => { throw new ShopeeImportError("ATTRIBUTION_CONFLICT", "Import ditolak: tujuan atribusi TagLink berubah, bertabrakan, atau histori belum memiliki catatan atribusi. Data lama dipertahankan; tidak ada receipt atau coverage import yang disimpan."); };
  const date = { gte: metricDate(from), lte: metricDate(to) };
  const saved = await tx.shopeeAdSetAttribution.findMany({ where: { shopeeAccountId: accountId, metric, date } });
  // A global destination lookup also catches an Ad Set transferred from another
  // Shopee account. Use bounded batches rather than one query per Ad Set.
  const destinations: typeof saved = [];
  for (const group of chunkValues([...new Set(rows.map(row => row.adSetId))], 500)) {
    destinations.push(...await tx.shopeeAdSetAttribution.findMany({ where: { adSetId: { in: group }, metric, date } }));
  }
  const sourceKey = (day: Date, hash: string) => `${day.toISOString().slice(0, 10)}:${hash}`;
  const targetKey = (id: number, day: Date) => `${id}:${day.toISOString().slice(0, 10)}`;
  const sources = new Map(saved.map(row => [sourceKey(row.date, row.tagHash), row]));
  const targets = new Map(destinations.map(row => [targetKey(row.adSetId, row.date), row]));
  const tracked = new Set(saved.map(row => targetKey(row.adSetId, row.date)));
  // Non-null zero is historical data too. Do not infer attribution from a name
  // or adopt pre-ledger amounts, even if the requested destination is empty.
  const existing = await tx.adSetDailyMetric.findMany({ where: { adSet: { campaign: { metaAccount: { shopeeAccountId: accountId } } }, date, [metric]: { not: null } }, select: { adSetId: true, date: true } });
  if (existing.some(row => !tracked.has(targetKey(row.adSetId, row.date)))) conflict();
  const source = metric === "commission" ? "commissionSource" : "shopeeClicksSource";
  const parents = await tx.campaignDailyMetric.findMany({ where: { campaign: { metaAccount: { shopeeAccountId: accountId } }, date, [metric]: { not: null }, [source]: ADSET_ROLLUP }, select: { campaignId: true, date: true } });
  const trackedParents = new Set(saved.map(row => targetKey(row.campaignId, row.date)));
  if (parents.some(row => !trackedParents.has(targetKey(row.campaignId, row.date)))) conflict();
  const pending = [];
  for (const row of rows) {
    const day = metricDate(row.date), normalizedTag = row.normalizedTagLink2;
    const tagHash = sha256(Buffer.from(normalizedTag));
    const prior = sources.get(sourceKey(day, tagHash)), target = targets.get(targetKey(row.adSetId, day));
    const same = (entry: typeof saved[number]) => entry.shopeeAccountId === accountId && entry.adSetId === row.adSetId && entry.campaignId === row.campaignId && entry.metaAdSetId === row.metaAdSetId && entry.normalizedTag === normalizedTag && entry.tagHash === tagHash;
    if ((prior && !same(prior)) || (target && !same(target))) conflict();
    if (!prior) pending.push({ shopeeAccountId: accountId, date: day, metric, tagHash, normalizedTag, adSetId: row.adSetId, campaignId: row.campaignId, metaAdSetId: row.metaAdSetId });
  }
  // No upsert/skipDuplicates: unique constraints must fail closed on collisions.
  try {
    for (const group of chunkValues(pending, 500)) await tx.shopeeAdSetAttribution.createMany({ data: group });
  } catch (error) {
    if ((error as { code?: string })?.code === "P2002") conflict();
    throw error;
  }
}
