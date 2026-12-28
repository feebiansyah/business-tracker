import { timingSafeEqual } from "node:crypto";
import { aggregateCommissionRows } from "./aggregate.ts";
import { decodeAndParseCsv } from "./csv.ts";
import { aggregateShopeeClicks } from "../shopee-click-import/aggregate.ts";
import { parseShopeeClickCsv } from "../shopee-click-import/csv.ts";
import { canonicalCommission } from "./commission.ts";
import { sha256 } from "./fingerprint.ts";
import { isTransientImportError, validatePreviewConfirmation, type FinalImportInput } from "./importer.ts";
import { sanitizeFilename, validateShopeeAccountId } from "./upload.ts";
import { ShopeeImportError } from "./errors.ts";
import { lockShopeeAccount, persistCommissionImportInTransaction, type ImportTransaction } from "./persistence.ts";
import { persistClickImportInTransaction } from "../shopee-click-import/persistence.ts";
import { aggregateClickaduCommissions } from "./clickadu-commission.ts";
import { aggregateAdsterraCommissions } from "./adsterra-commission.ts";
import { loadShopeeAdSetCandidates, matchAdSetCommissions, matchAdSetClicks, assertNoLegacy, assertNoAmbiguousSets, adSetCommissionDigest, adSetClickDigest, type AttributionDb } from "./adset-attribution.ts";
import { reserveAdSetAttributions } from "./adset-ledger.ts";
import { writeAdSetMetric } from "./adset-persistence.ts";
import type { ShopeeCommissionPreview } from "./types.ts";
import type { ClickPreview } from "../shopee-click-import/types.ts";

type PreviewInput = Omit<FinalImportInput, "confirmation">;
export type AdSetImportDeps = { withTransaction<T>(work: (tx: ImportTransaction) => Promise<T>): Promise<T> };
const equal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
function commissionData(bytes: Uint8Array) {
  const records = decodeAndParseCsv(bytes), aggregation = aggregateCommissionRows(records);
  if (!aggregation.aggregates.length) throw new ShopeeImportError("NO_ATTRIBUTABLE_DATA", "Tidak ada TagLink berisi data yang dapat diimpor.");
  return { records, aggregation };
}
function clickData(bytes: Uint8Array) {
  const aggregation = aggregateShopeeClicks(parseShopeeClickCsv(bytes));
  if (!aggregation.aggregates.length) throw new ShopeeImportError("NO_ATTRIBUTABLE_DATA", "Tidak ada TagLink klik yang dapat diimpor.");
  return aggregation;
}
async function previewAccount(input: PreviewInput, db: AttributionDb) {
  validateShopeeAccountId(input.shopeeAccountId);
  if (!await db.shopeeAccount.findUnique({ where: { id: input.shopeeAccountId }, select: { id: true } })) throw new ShopeeImportError("SHOPEE_ACCOUNT_NOT_FOUND", "Akun Shopee tidak ditemukan.");
  return sanitizeFilename(input.originalFilename);
}
function finalInput(input: FinalImportInput) {
  validateShopeeAccountId(input.shopeeAccountId); validatePreviewConfirmation(input.confirmation);
  if (!equal(sha256(input.bytes), input.confirmation.fileSha256)) throw new ShopeeImportError("FILE_CHANGED", "File berubah sejak preview.");
  return sanitizeFilename(input.originalFilename);
}
async function lockScope(tx: ImportTransaction, id: number) {
  await lockShopeeAccount(tx, id);
  // Prevent WL ownership transfer between scoped matching and financial writes.
  await tx.$queryRaw`SELECT id FROM MetaAccount WHERE shopeeAccountId = ${id} ORDER BY id FOR UPDATE`;
}
async function transaction<T>(deps: AdSetImportDeps, work: (tx: ImportTransaction) => Promise<T>) {
  for (let attempt = 0;; attempt++) {
    try { return await deps.withTransaction(work); }
    catch (error) { if (attempt >= 2 || !isTransientImportError(error)) throw error; }
  }
}

export async function previewAdSetCommissions(input: PreviewInput, db: AttributionDb): Promise<ShopeeCommissionPreview> {
  const originalFilename = await previewAccount(input, db), { aggregation } = commissionData(input.bytes);
  const match = matchAdSetCommissions(aggregation.aggregates, await loadShopeeAdSetCandidates(db, input.shopeeAccountId));
  await assertNoLegacy(db, input.shopeeAccountId, "commission", aggregation.dateFrom, aggregation.dateTo);
  const fileSha256 = sha256(input.bytes), matchDigest = adSetCommissionDigest(input.shopeeAccountId, { ...aggregation, ...match });
  return { originalFilename, fileSha256, matchDigest, confirmation: { fileSha256, matchDigest }, dateFrom: aggregation.dateFrom, dateTo: aggregation.dateTo,
    csvRowCount: aggregation.csvRowCount, tagCount: aggregation.tagCount, matchedCount: match.matched.length, unmatchedCount: match.unmatched.length,
    matchedCommission: canonicalCommission(match.matchedCommission), unmatchedCommission: canonicalCommission(match.unmatchedCommission),
    unmatched: match.unmatched.map(({ date, tagLink2, commission, rowCount, reason }) => ({ date, tagLink2, commission: canonicalCommission(commission), rowCount, reason })) };
}

export async function previewAdSetClicks(input: PreviewInput, db: AttributionDb): Promise<ClickPreview> {
  const originalFilename = await previewAccount(input, db), aggregation = clickData(input.bytes);
  const match = matchAdSetClicks(aggregation.aggregates, await loadShopeeAdSetCandidates(db, input.shopeeAccountId));
  await assertNoLegacy(db, input.shopeeAccountId, "shopeeClicks", aggregation.dateFrom, aggregation.dateTo);
  const fileSha256 = sha256(input.bytes), matchDigest = adSetClickDigest(input.shopeeAccountId, { ...aggregation, ...match });
  return { originalFilename, fileSha256, matchDigest, confirmation: { fileSha256, matchDigest }, dateFrom: aggregation.dateFrom, dateTo: aggregation.dateTo,
    csvRowCount: aggregation.csvRowCount, processedRowCount: aggregation.processedRowCount, ignoredRowCount: aggregation.ignoredRowCount, groupCount: aggregation.groupCount,
    matchedCount: match.matched.length, unmatchedCount: match.unmatched.length, matchedClicks: match.matchedClicks, unmatchedClicks: match.unmatchedClicks,
    unmatched: match.unmatched.map(({ date, tagLink2, clickCount, reason }) => ({ date, tagLink2, clickCount, reason })) };
}

export async function importAdSetCommissions(input: FinalImportInput, deps: AdSetImportDeps) {
  const originalFilename = finalInput(input), { records, aggregation } = commissionData(input.bytes);
  return transaction(deps, async tx => {
    await lockScope(tx, input.shopeeAccountId);
    const match = matchAdSetCommissions(aggregation.aggregates, await loadShopeeAdSetCandidates(tx, input.shopeeAccountId));
    await assertNoLegacy(tx, input.shopeeAccountId, "commission", aggregation.dateFrom, aggregation.dateTo);
    if (!equal(adSetCommissionDigest(input.shopeeAccountId, { ...aggregation, ...match }), input.confirmation.matchDigest)) throw new ShopeeImportError("PREVIEW_STALE", "Preview sudah tidak berlaku.");
    assertNoAmbiguousSets(match.unmatched);
    await reserveAdSetAttributions(tx, input.shopeeAccountId, "commission", match.matched, aggregation.dateFrom, aggregation.dateTo);
    const clickaduConfigs = await tx.clickaduCampaignConfig.findMany({ where: { shopeeAccountId: input.shopeeAccountId }, select: { id: true, sourceTag: true } });
    const adsterraConfigs = await tx.adsterraCampaignConfig.findMany({ where: { shopeeAccountId: input.shopeeAccountId }, select: { id: true, sourceTag: true } });
    return persistCommissionImportInTransaction(tx, { ...aggregation, ...match, originalFilename, shopeeAccountId: input.shopeeAccountId, fileSha256: input.confirmation.fileSha256,
      clickaduCommissions: aggregateClickaduCommissions(records, clickaduConfigs), adsterraCommissions: aggregateAdsterraCommissions(records, adsterraConfigs) },
    async () => writeAdSetMetric(tx, input.shopeeAccountId, "commission", match.matched));
  });
}

export async function importAdSetClicks(input: FinalImportInput, deps: AdSetImportDeps) {
  const originalFilename = finalInput(input), aggregation = clickData(input.bytes);
  return transaction(deps, async tx => {
    await lockScope(tx, input.shopeeAccountId);
    const match = matchAdSetClicks(aggregation.aggregates, await loadShopeeAdSetCandidates(tx, input.shopeeAccountId));
    await assertNoLegacy(tx, input.shopeeAccountId, "shopeeClicks", aggregation.dateFrom, aggregation.dateTo);
    if (!equal(adSetClickDigest(input.shopeeAccountId, { ...aggregation, ...match }), input.confirmation.matchDigest)) throw new ShopeeImportError("PREVIEW_STALE", "Preview sudah tidak berlaku.");
    assertNoAmbiguousSets(match.unmatched);
    await reserveAdSetAttributions(tx, input.shopeeAccountId, "shopeeClicks", match.matched, aggregation.dateFrom, aggregation.dateTo);
    return persistClickImportInTransaction(tx, { ...aggregation, ...match, originalFilename, shopeeAccountId: input.shopeeAccountId, fileSha256: input.confirmation.fileSha256 },
      async () => writeAdSetMetric(tx, input.shopeeAccountId, "shopeeClicks", match.matched));
  });
}
