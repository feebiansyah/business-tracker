import { Prisma } from "../generated/prisma/client.ts";
import { chunkValues, type ImportTransaction } from "./persistence.ts";
import { canonicalCommission } from "./commission.ts";
import { ShopeeImportError } from "./errors.ts";
import { ADSET_ROLLUP, metricDate, type AdSetCommission, type AdSetClick, type ShopeeMetric } from "./adset-attribution.ts";

export async function writeAdSetMetric(tx: ImportTransaction, accountId: number, metric: ShopeeMetric, rows: readonly (AdSetCommission | AdSetClick)[]) {
  if (!rows.length) return;
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.adSetId}:${row.date}`;
    if (!Number.isSafeInteger(row.adSetId) || row.adSetId <= 0 || !Number.isSafeInteger(row.campaignId) || row.campaignId <= 0 || seen.has(key)) throw new Error("Invalid or duplicate Ad Set/date metric");
    seen.add(key);
  }
  // Re-check parent/account scope in bounded groups before writing. WL ownership
  // is locked by the importer for this entire transaction.
  for (const group of chunkValues(rows, 500)) {
    const parents = await tx.adSet.findMany({ where: { id: { in: group.map(row => row.adSetId) }, campaign: { metaAccount: { shopeeAccountId: accountId } } }, select: { id: true, campaignId: true } });
    const byId = new Map(parents.map(row => [row.id, row.campaignId]));
    if (group.some(row => byId.get(row.adSetId) !== row.campaignId)) throw new ShopeeImportError("PREVIEW_STALE", "Parent atau akun Ad Set berubah. Preview tidak berlaku.");
  }
  const column = Prisma.raw(`\`${metric}\``);
  const source = Prisma.raw(metric === "commission" ? "`commissionSource`" : "`shopeeClicksSource`");
  for (const group of chunkValues(rows, 500)) {
    const values = group.map(row => Prisma.sql`(${row.adSetId}, ${metricDate(row.date)}, ${metric === "commission" ? canonicalCommission((row as AdSetCommission).commission) : (row as AdSetClick).clickCount}, NOW(), NOW())`);
    await tx.$executeRaw(Prisma.sql`INSERT INTO \`AdSetDailyMetric\` (\`adSetId\`, \`date\`, ${column}, \`createdAt\`, \`updatedAt\`) VALUES ${Prisma.join(values)} ON DUPLICATE KEY UPDATE ${column} = VALUES(${column}), \`updatedAt\` = NOW()`);
  }
  const unique = new Map(rows.map(row => [`${row.campaignId}:${row.date}`, { campaignId: row.campaignId, date: row.date }]));
  for (const group of chunkValues([...unique.values()], 500)) {
    const pairs = group.map(row => Prisma.sql`(s.campaignId = ${row.campaignId} AND m.date = ${metricDate(row.date)})`);
    const totals = await tx.$queryRaw<{ campaignId: number; date: Date; value: Prisma.Decimal | number | bigint | null }[]>(Prisma.sql`
      SELECT s.campaignId, m.date, SUM(m.${column}) AS value FROM AdSetDailyMetric m
      INNER JOIN AdSet s ON s.id = m.adSetId INNER JOIN Campaign c ON c.id = s.campaignId
      INNER JOIN MetaAccount ma ON ma.id = c.metaAccountId
      WHERE ma.shopeeAccountId = ${accountId} AND (${Prisma.join(pairs, " OR ")}) GROUP BY s.campaignId, m.date`);
    const expected = new Set(group.map(row => `${row.campaignId}:${row.date}`));
    if (totals.length !== expected.size || totals.some(row => row.value === null || !expected.delete(`${row.campaignId}:${row.date.toISOString().slice(0, 10)}`))) throw new Error("Incomplete Campaign roll-up");
    const values = totals.map(row => {
      const value = metric === "commission" ? new Prisma.Decimal(String(row.value)) : Number(row.value);
      if (metric === "commission" ? (value as Prisma.Decimal).abs().gte("10000000000000000") : !Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > 2147483647) throw new ShopeeImportError("ROLLUP_OVERFLOW", "Total roll-up melebihi presisi penyimpanan; import dibatalkan.");
      return Prisma.sql`(${row.campaignId}, ${row.date}, ${metric === "commission" ? canonicalCommission(value as Prisma.Decimal) : value}, ${ADSET_ROLLUP}, NOW(), NOW())`;
    });
    await tx.$executeRaw(Prisma.sql`INSERT INTO \`CampaignDailyMetric\` (\`campaignId\`, \`date\`, ${column}, ${source}, \`createdAt\`, \`updatedAt\`) VALUES ${Prisma.join(values)} ON DUPLICATE KEY UPDATE ${column} = VALUES(${column}), ${source} = VALUES(${source}), \`updatedAt\` = NOW()`);
  }
}
