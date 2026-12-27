"use client";

import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { isCampaignReviewedToday, type CampaignReviewMark, type CampaignReviewState } from "@/lib/filter/campaign-review-state";
import { AdSetHistoryModal } from "@/components/filter/adset-history-modal";
import { CampaignAdSetList } from "@/components/filter/campaign-adset-list";
import type { CampaignAdSet, CampaignAdSets } from "@/lib/filter/adset-queries";
import { CampaignHistoryModal } from "@/components/filter/campaign-history-modal";
import { PostTypeSelect } from "@/components/filter/post-type-select";
import { CampaignManagerModal, createCampaignPreviewStore } from "@/components/meta-campaign-controls/campaign-manager-modal";
import { SortableHeader } from "@/components/filter/sortable-header";
import { TablePagination } from "@/components/filter/table-pagination";
import type { FilterCampaignRow, PageInfo } from "@/lib/filter/queries";
import { filterParamsToSearch, withFilterChange, type FilterParams, type FilterSortKey } from "@/lib/filter/server-pagination";
import { formatRupiah } from "@/lib/filter/table-utils";
import { campaignModeConfig, type CampaignMode } from "@/lib/filter/campaign-modes";

const columns: { key: FilterSortKey; label: string }[] = [
  { key: "name", label: "Campaign" }, { key: "wlName", label: "WL" }, { key: "startTime", label: "Tanggal Mulai Tayang" }, { key: "budget", label: "Budget/Hari" },
  { key: "days", label: "Hari" }, { key: "totalSpend", label: "Total Spend" }, { key: "costWithFee", label: "+5%" },
  { key: "totalCommission", label: "Total Komisi" }, { key: "profit", label: "Profit" }, { key: "profitPercent", label: "% Profit" },
];
const startDateFormatter = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const percent = (value: number | null) => value === null ? "—" : `${value.toFixed(2)}%`;
const profitColor = (value: number | null) => value === null || value === 0 ? "text-slate-600" : value > 0 ? "text-emerald-700" : "text-red-700";
const startDate = (value: string | null) => value ? startDateFormatter.format(new Date(`${value}T00:00:00.000Z`)) : "—";

export function FilterTable({ mode, shopeeAccountId, campaigns, pagination, state, reviewState = null, adSetsByCampaign = {} }: { mode: CampaignMode; shopeeAccountId: number; campaigns: FilterCampaignRow[]; pagination: PageInfo; state: FilterParams; reviewState?: CampaignReviewState | null; adSetsByCampaign?: CampaignAdSets }) {
  const router = useRouter();
  const [expandedCampaigns, setExpandedCampaigns] = useState<number[]>([]);
  const [selectedAdSet, setSelectedAdSet] = useState<CampaignAdSet | null>(null);
  const toggleCampaign = (id: number) => setExpandedCampaigns(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  const [reviewMarks, setReviewMarks] = useState<CampaignReviewMark[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState<Pick<FilterCampaignRow, "id" | "name"> | null>(null);
  const [managedCampaign, setManagedCampaign] = useState<Pick<FilterCampaignRow, "id" | "name"> | null>(null);
  const [previewStore] = useState(createCampaignPreviewStore);
  const [managerBusy, setManagerBusy] = useState(false);
  const canManage = mode === "filter" || mode === "fix";
  const navigate = (change: Partial<FilterParams>) => router.push(`?${filterParamsToSearch(withFilterChange(state, change))}`);
  const changeSort = (sort: FilterSortKey) => navigate({ sort, dir: sort === state.sort && state.dir === "asc" ? "desc" : "asc" });
  return <><div className="isolate min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <div className="max-h-[60dvh] max-w-full overflow-auto overscroll-x-contain sm:max-h-[calc(100dvh-16rem)]"><table className="w-full min-w-300 text-left text-sm">
      <thead className="text-xs uppercase tracking-wide text-slate-500"><tr>{columns.map((column) => <Fragment key={column.key}><SortableHeader label={column.label} active={state.sort === column.key} direction={state.dir} onSort={() => changeSort(column.key)} className={column.key === "name" ? "sticky left-0 top-0 z-30 bg-slate-50 shadow-[2px_1px_0_0_rgb(226_232_240)]" : column.key === "wlName" ? "sticky top-0 z-20 min-w-44 bg-slate-50 shadow-[0_1px_0_0_rgb(226_232_240)]" : "sticky top-0 z-20 bg-slate-50 shadow-[0_1px_0_0_rgb(226_232_240)]"} />{column.key === "wlName" && <th scope="col" className="sticky top-0 z-20 bg-slate-50 px-4 py-3 font-medium shadow-[0_1px_0_0_rgb(226_232_240)]">Jenis</th>}</Fragment>)}{canManage && <th scope="col" className="sticky top-0 z-20 bg-slate-50 px-4 py-3 font-medium shadow-[0_1px_0_0_rgb(226_232_240)]">Aksi</th>}</tr></thead>
      <tbody className="divide-y divide-slate-200">{campaigns.map((campaign) => { const reviewed = isCampaignReviewedToday(reviewState, reviewMarks, campaign.id); return <Fragment key={campaign.id}><tr className={reviewed ? "bg-blue-100 hover:bg-blue-200 [&>td]:bg-inherit" : "odd:bg-white even:bg-slate-50"}>
        <td className={`sticky left-0 z-10 w-44 max-w-52 border-r border-slate-200 ${reviewed ? "before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-blue-500" : "bg-inherit"} px-3 py-3 font-medium text-slate-950 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.25)]`}><span className="inline-flex w-36 items-center gap-1.5 align-middle sm:w-44"><button type="button" className="min-w-0 break-words text-left [overflow-wrap:anywhere] hover:underline" aria-expanded={expandedCampaigns.includes(campaign.id)} aria-controls={expandedCampaigns.includes(campaign.id) ? `campaign-adsets-${campaign.id}` : undefined} onClick={() => toggleCampaign(campaign.id)}><span aria-hidden="true" className="mr-1 text-slate-400">{expandedCampaigns.includes(campaign.id) ? "\u25be" : "\u25b8"}</span>{campaign.name}</button>{reviewed && <span role="img" title="Sudah direview hari ini" aria-label="Sudah direview hari ini" className="inline-flex shrink-0"><svg aria-hidden="true" className="size-3.5 text-blue-700" viewBox="0 0 20 20" fill="none"><path d="m4 10 4 4 8-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>}{campaign.hasPendingNote && <span role="img" title="Ada catatan belum selesai" aria-label="Ada catatan belum selesai" className="inline-block size-2 shrink-0 rounded-full bg-red-600" />}</span><button type="button" className="mt-1 block text-xs font-normal text-slate-500 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600" aria-label={`Histori Campaign ${campaign.name}`} onClick={() => setSelectedCampaign({ id: campaign.id, name: campaign.name })}>Histori Campaign</button></td>
        <td className="min-w-44 whitespace-normal break-words px-4 py-3 text-slate-600">{campaign.wlName}</td><td className="px-4 py-3"><PostTypeSelect key={`${shopeeAccountId}:${campaign.metaCampaignId}:${campaign.manualPostType ?? ""}`} shopeeAccountId={shopeeAccountId} metaCampaignId={campaign.metaCampaignId} campaignName={campaign.name} manualType={campaign.manualPostType} /></td><td className="whitespace-nowrap px-4 py-3 text-slate-600">{startDate(campaign.startTime)}</td><td className="px-4 py-3 text-slate-600">{formatRupiah(campaign.budget)}</td>
        <td className="px-4 py-3 text-slate-600">{campaign.days}</td><td className="px-4 py-3 text-slate-600">{formatRupiah(campaign.totalSpend)}</td><td className="px-4 py-3 text-slate-600">{formatRupiah(campaign.costWithFee)}</td><td className="px-4 py-3 text-slate-600">{formatRupiah(campaign.totalCommission)}</td><td className={`px-4 py-3 ${profitColor(campaign.profit)}`}>{formatRupiah(campaign.profit)}</td><td className={`px-4 py-3 ${campaign.profitPercent === null || campaign.profitPercent === 0 ? "text-slate-600" : profitColor(campaign.profit)}`}>{percent(campaign.profitPercent)}</td>
        {canManage && <td className="px-4 py-3"><button type="button" disabled={managerBusy} className="whitespace-nowrap rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50" onClick={() => { if (!managerBusy) setManagedCampaign({ id: campaign.id, name: campaign.name }); }}>Kelola Iklan</button></td>}
      </tr>{expandedCampaigns.includes(campaign.id) && <tr><td colSpan={canManage ? 12 : 11} className="bg-slate-50 px-3 py-3"><div className="sticky left-0 w-[calc(100vw-4.5rem)] max-w-3xl sm:w-[calc(100vw-6rem)]"><CampaignAdSetList campaignId={campaign.id} adSets={adSetsByCampaign[campaign.id] ?? []} onSelect={setSelectedAdSet} /></div></td></tr>}</Fragment>; })}{pagination.total === 0 && <tr><td colSpan={canManage ? 12 : 11} className="px-6 py-10 text-center text-slate-500">Belum ada campaign yang memenuhi {campaignModeConfig[mode].title}.</td></tr>}</tbody>
    </table></div><TablePagination page={pagination.page} pageCount={pagination.pageCount} total={pagination.total} pageSize={pagination.pageSize} onPageChange={(page) => navigate({ page })} onPageSizeChange={(pageSize) => navigate({ pageSize: pageSize as 25 | 50 | 100 })} />
  </div>{selectedAdSet && <AdSetHistoryModal key={`${shopeeAccountId}:${mode}:${selectedAdSet.campaignId}:${selectedAdSet.id}`} mode={mode} shopeeAccountId={shopeeAccountId} campaignId={selectedAdSet.campaignId} adSetId={selectedAdSet.id} adSetName={selectedAdSet.name} onClose={() => setSelectedAdSet(null)} />}{selectedCampaign && <CampaignHistoryModal includeMetaSettings={false} mode={mode} shopeeAccountId={shopeeAccountId} campaignId={selectedCampaign.id} campaignName={selectedCampaign.name} onClose={() => setSelectedCampaign(null)} onReviewed={(mark) => { if (reviewState?.userId === mark.userId) setReviewMarks(current => [...current.filter(value => value.userId !== mark.userId || value.campaignId !== mark.campaignId), mark]); }} />}{canManage && managedCampaign && <CampaignManagerModal mode={mode} shopeeAccountId={shopeeAccountId} campaignId={managedCampaign.id} campaignName={managedCampaign.name} store={previewStore} onBusyChange={setManagerBusy} onClose={() => { if (!managerBusy) setManagedCampaign(null); }} />}</>;
}
