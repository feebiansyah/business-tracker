import type { CampaignMode } from "@/lib/filter/campaign-modes";
import { AdSetDailyTable } from "@/components/filter/adset-daily-table";
import { HistorySummary, HistoryMetaSummary } from "./history-summary.tsx";
import type { AdSetHistoryDetail } from "@/lib/filter/adset-queries";
import type { AdSetHistoryParams } from "@/lib/filter/adset-history";
import { formatRupiah } from "@/lib/filter/table-utils";

export function AdSetDailyDetail({ mode, shopeeAccountId, detail, onChange }: { mode: CampaignMode; shopeeAccountId: number; detail: AdSetHistoryDetail; onChange: (change: Partial<AdSetHistoryParams>) => void }) {
  const header: [string, string][] = [["WL", detail.campaign.wlName], ["Budget", formatRupiah(detail.adSet.budget)], ["Status", detail.adSet.status ?? "—"], ["Tanggal Mulai Tayang", detail.adSet.startDate ?? "—"], ["Total Spend", formatRupiah(detail.adSet.totalSpend)]];
  // Targeting/creative fields are not persisted by Stage 2. No Campaign fallback or Meta read.
  const metadata = ["Jenis konten", "Penempatan", "Umur", "Lokasi", "Gender"].map(label => [label, "—"] as const);
  return <div className="flex min-h-0 flex-1 flex-col min-w-0">
    <HistorySummary items={header} compact />
    <HistoryMetaSummary items={metadata} />
    <AdSetDailyTable mode={mode} shopeeAccountId={shopeeAccountId} campaignId={detail.campaign.id} adSetId={detail.adSet.id} rows={detail.dailyMetrics} totals={detail.totals} pagination={detail.pagination} state={detail.state} onChange={onChange} />
  </div>;
}
