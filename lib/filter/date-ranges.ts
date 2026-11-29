import type { DateChunk } from "./types";

function parseDate(value: string) {
  return new Date(`${value}T00:00:00.000Z`);
}

function formatDate(value: Date) {
  return value.toISOString().slice(0, 10);
}

function addDays(value: string, days: number) {
  const date = parseDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return formatDate(date);
}

export function buildMonthlyChunks(start: string, end: string): DateChunk[] {
  const chunks: DateChunk[] = [];
  let cursor = parseDate(start);
  const finalDate = parseDate(end);
  while (cursor <= finalDate) {
    const monthEnd = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0));
    const until = monthEnd < finalDate ? monthEnd : finalDate;
    chunks.push({ since: formatDate(cursor), until: formatDate(until) });
    cursor = new Date(until);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return chunks;
}

export function getRequiredHistoryStart({ startDate, historySyncedThrough, today }: { startDate: string | null; historySyncedThrough: string | null; today: string }) {
  if (!historySyncedThrough) return startDate;
  const overlapStart = addDays(today, -3);
  return historySyncedThrough < overlapStart ? historySyncedThrough : overlapStart;
}

export function getAccountSpendHistoryStart({ earliestStart, spendHistorySyncedThrough, today }: { earliestStart: string | null; spendHistorySyncedThrough: string | null; today: string }) {
  if (!spendHistorySyncedThrough) return earliestStart && earliestStart <= today ? earliestStart : today;
  const overlapStart = addDays(today, -3);
  return spendHistorySyncedThrough < overlapStart ? spendHistorySyncedThrough : overlapStart;
}
