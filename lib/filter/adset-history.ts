export const adSetHistorySortKeys = ["date", "spend", "costWithFee", "clickFp", "cpcFp"] as const;
export type AdSetHistorySortKey = typeof adSetHistorySortKeys[number];
export type AdSetHistoryParams = { sort: AdSetHistorySortKey; dir: "asc" | "desc"; page: number; pageSize: 25 | 50 | 100 };

export function parseAdSetHistoryParams(raw: unknown): AdSetHistoryParams {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  return {
    sort: adSetHistorySortKeys.includes(value.sort as AdSetHistorySortKey) ? value.sort as AdSetHistorySortKey : "date",
    dir: value.dir === "desc" ? "desc" : "asc",
    page: Number.isSafeInteger(value.page) && (value.page as number) > 0 ? value.page as number : 1,
    pageSize: value.pageSize === 50 || value.pageSize === 100 ? value.pageSize : 25,
  };
}

export function withAdSetHistoryChange(current: AdSetHistoryParams, change: Partial<AdSetHistoryParams>): AdSetHistoryParams {
  const reset = ["sort", "dir", "pageSize"].some(key => key in change);
  return parseAdSetHistoryParams({ ...current, ...change, page: reset ? 1 : change.page ?? current.page });
}
