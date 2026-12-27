import type { ReactNode } from "react";
import { CampaignDailyTable } from "@/components/filter/campaign-daily-table";
import type { FilterCampaignDetail } from "@/lib/filter/queries";
import type { HistoryParams } from "@/lib/filter/server-pagination";
import type { CampaignMode } from "@/lib/filter/campaign-modes";
import { formatRupiah } from "@/lib/filter/table-utils";
import { HistorySummary } from "./history-summary.tsx";

export function CampaignDailyDetail({ mode, shopeeAccountId, detail, compact = false, onStateChange, metaSettings }: { mode: CampaignMode; shopeeAccountId: number; detail: FilterCampaignDetail; compact?: boolean; onStateChange?: (state: HistoryParams) => void; metaSettings?: ReactNode }) {
  const header: [string, string][] = [["WL", detail.campaign.wlName], ["Budget", formatRupiah(detail.campaign.budget)], ["Status", detail.campaign.status], ["Tanggal Mulai Tayang", detail.campaign.startDate ?? "—"], ["Total Spend", formatRupiah(detail.campaign.totalSpend)]];
  return <div className={`${compact ? "flex min-h-0 flex-1 flex-col" : "space-y-6"} min-w-0`}>
    <HistorySummary items={header} compact={compact} />
    {metaSettings}
    <CampaignDailyTable key={`${detail.state.sort}-${detail.state.dir}-${detail.state.page}-${detail.state.pageSize}`} mode={mode} shopeeAccountId={shopeeAccountId} campaignId={detail.campaign.id} rows={detail.dailyMetrics} pagination={detail.pagination} state={detail.state} compact={compact} onStateChange={onStateChange} />
  </div>;
}
