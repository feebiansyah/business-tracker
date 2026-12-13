import Decimal from "decimal.js";
import type { TotalDay } from "./total-overview.ts";

export const totalOverviewSortKeys = ["date", "spend", "cost", "operational", "commission", "profit", "profitPercent"] as const;
export type TotalOverviewSortKey = typeof totalOverviewSortKeys[number];
export type TotalOverviewParams = { sort: TotalOverviewSortKey; dir: "asc" | "desc"; page: number; pageSize: 25 | 50 | 100 };
const scalar = (value: string | string[] | undefined) => typeof value === "string" ? value : undefined;
export function parseTotalOverviewParams(raw: Record<string, string | string[] | undefined>): TotalOverviewParams {
  const sort = scalar(raw.totalSort), page = Number(scalar(raw.totalPage)), size = Number(scalar(raw.totalPageSize));
  return { sort: totalOverviewSortKeys.includes(sort as TotalOverviewSortKey) ? sort as TotalOverviewSortKey : "date", dir: scalar(raw.totalDir) === "asc" ? "asc" : "desc",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1, pageSize: size === 50 || size === 100 ? size : 25 };
}
export function withTotalOverviewChange(state: TotalOverviewParams, change: Partial<TotalOverviewParams>): TotalOverviewParams {
  return { ...state, ...change, page: "sort" in change || "dir" in change || "pageSize" in change ? 1 : change.page ?? state.page };
}
export function totalOverviewParamsToSearch(state: TotalOverviewParams, preservedSearch = "") {
  const params = new URLSearchParams(preservedSearch);
  params.set("overviewTab", "total"); params.set("totalSort", state.sort); params.set("totalDir", state.dir);
  params.set("totalPage", String(state.page)); params.set("totalPageSize", String(state.pageSize));
  return params;
}
export function getTotalOverviewPage(days: readonly TotalDay[], requested: TotalOverviewParams) {
  const sorted = [...days].sort((left, right) => {
    const a = left[requested.sort], b = right[requested.sort];
    if (a === null || b === null) return a === b ? right.date.localeCompare(left.date) : a === null ? 1 : -1;
    const order = requested.sort === "date" ? a.localeCompare(b) : new Decimal(a).comparedTo(b);
    return (requested.dir === "asc" ? order : -order) || right.date.localeCompare(left.date);
  });
  const total = days.length, pageCount = Math.max(1, Math.ceil(total / requested.pageSize)), page = Math.min(requested.page, pageCount);
  const offset = (page - 1) * requested.pageSize;
  return { days: sorted.slice(offset, offset + requested.pageSize), state: { ...requested, page }, pagination: {
    page, pageSize: requested.pageSize, total, pageCount, from: total === 0 ? 0 : offset + 1, to: Math.min(offset + requested.pageSize, total),
  } };
}
