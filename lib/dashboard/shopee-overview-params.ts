export const shopeeOverviewTabs = ["meta", "clickadu", "adsterra"] as const;
export type ShopeeOverviewTab = typeof shopeeOverviewTabs[number];
export const shopeeOverviewReportTabs = ["total", ...shopeeOverviewTabs] as const;
export type ShopeeOverviewReportTab = typeof shopeeOverviewReportTabs[number];

export function parseShopeeOverviewTab(value: string | string[] | undefined): ShopeeOverviewReportTab {
  return typeof value === "string" && shopeeOverviewReportTabs.includes(value as ShopeeOverviewReportTab)
    ? value as ShopeeOverviewReportTab : "total";
}

export function withShopeeOverviewTab(search: string, tab: ShopeeOverviewReportTab) {
  const params = new URLSearchParams(search);
  params.set("overviewTab", parseShopeeOverviewTab(tab));
  return params;
}
