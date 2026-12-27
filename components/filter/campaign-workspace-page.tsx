import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { readCampaignReviewsForToday } from "@/lib/filter/campaign-review";
import { FilterTable } from "@/components/filter/filter-table";
import { campaignModeConfig, type CampaignMode } from "@/lib/filter/campaign-modes";
import { getCampaignWorkspaceData } from "@/lib/filter/queries";
import { getCampaignAdSets } from "@/lib/filter/adset-queries";
import { filterParamsToSearch, parseFilterParams, resetFilterParams } from "@/lib/filter/server-pagination";

export async function CampaignWorkspacePage({ mode, params, searchParams }: { mode: CampaignMode; params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const state = parseFilterParams(query);
  const data = await getCampaignWorkspaceData(Number(id), mode, state);
  if (!data) notFound();
  const reviewState = await readCampaignReviewsForToday(user, data.campaigns.map(campaign => campaign.id));
  const adSetsByCampaign = await getCampaignAdSets(data.shopeeAccount.id, mode, data.campaigns.map(campaign => campaign.id));
  const config = campaignModeConfig[mode];
  const control = "h-10 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 text-sm font-normal";
  return <section className="min-w-0 space-y-6">
    <div className="min-w-0"><Link href={`/shopee/${data.shopeeAccount.id}`} className="text-sm text-slate-500 hover:text-slate-900">← Detail Shopee</Link><p className="mt-3 text-sm font-medium text-slate-500">{config.description}</p><h2 className="break-words text-2xl font-semibold tracking-tight text-slate-950">{config.title} — {data.shopeeAccount.name}</h2></div>
    {data.unresolvedBudgets > 0 && <details className="min-w-0 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <summary className="cursor-pointer font-medium">{data.unresolvedBudgets} campaign memiliki budget UNRESOLVED dan tidak dimasukkan. Lihat detail</summary>
      <p className="mt-2 text-xs">Kategori Filter/Fix belum dapat ditentukan karena budget belum tersedia. Periksa anggaran Campaign/Ad Set di Meta, lalu jalankan Sync Meta kembali. Daftar mengikuti kelompok status halaman dalam akun Shopee ini.</p>
      <ul className="mt-3 max-h-64 overflow-y-auto overscroll-contain divide-y divide-amber-200 rounded-lg border border-amber-200 bg-white/70">
        {data.unresolvedBudgetCampaigns.map(campaign => <li key={campaign.id} className="grid min-w-0 gap-1 px-3 py-2 text-xs sm:grid-cols-2">
          <div className="min-w-0"><p className="break-words font-semibold [overflow-wrap:anywhere]">{campaign.name}</p><p className="break-words [overflow-wrap:anywhere]">WL: {campaign.wlName}</p></div>
          <div className="min-w-0"><p className="break-all">Meta Campaign ID: {campaign.metaCampaignId}</p><p className="break-words">Status: {campaign.status ?? "Belum tersedia"}</p></div>
        </li>)}
      </ul>
    </details>}
    {data.duplicateCampaignNames.length > 0 && <details className="min-w-0 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <summary className="cursor-pointer font-medium">{data.duplicateCampaignNames.length} nama campaign ganda berisiko membuat import ambigu. Lihat detail.</summary>
      <p className="mt-2 text-xs">Ubah salah satu nama campaign agar unik, lalu Sync Meta. Pemeriksaan mencakup seluruh WL dan status dalam akun Shopee ini.</p>
      <ul className="mt-3 max-h-64 overflow-y-auto overscroll-contain divide-y divide-amber-200 rounded-lg border border-amber-200 bg-white/70">
        {data.duplicateCampaignNames.map(group => <li key={group.name} className="min-w-0 px-3 py-2">
          <p className="break-words font-semibold [overflow-wrap:anywhere]">{group.name || "(Nama kosong)"}</p>
          {group.campaigns.map(campaign => <div key={campaign.metaCampaignId} className="mt-2 grid min-w-0 gap-1 text-xs sm:grid-cols-2">
            <div className="min-w-0"><p className="break-words [overflow-wrap:anywhere]">{campaign.name}</p><p className="break-words [overflow-wrap:anywhere]">WL: {campaign.wlName}</p></div>
            <div className="min-w-0"><p className="break-all">Meta Campaign ID: {campaign.metaCampaignId}</p><p>Status: {campaign.status ?? "Belum tersedia"}</p><p>Mulai tayang: {campaign.startDate ?? "Belum tersedia"}</p></div>
          </div>)}
        </li>)}
      </ul>
    </details>}
    <form method="get" className="sticky top-14 z-20 grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:flex sm:flex-wrap sm:items-end">
      <input type="hidden" name="sort" value={state.sort} /><input type="hidden" name="dir" value={state.dir} /><input type="hidden" name="pageSize" value={state.pageSize} />
      <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600 sm:min-w-56 sm:flex-1">Cari campaign<input name="q" defaultValue={state.q} placeholder="Cari campaign..." className={`${control} outline-none focus:ring-2 focus:ring-slate-300`} /></label>
      <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">WL<select name="wl" defaultValue={state.wl ?? ""} className={control}><option value="">Semua WL</option>{data.metaAccounts.map((wl) => <option key={wl.id} value={wl.id}>{wl.name}</option>)}</select></label>
      <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">Tanggal Mulai Tayang<input type="date" name="from" defaultValue={state.from} className={`${control} sm:w-auto`} /></label>
      <button type="submit" className="h-10 w-full rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-700 sm:w-auto">Terapkan</button><Link href={`?${filterParamsToSearch(resetFilterParams(state))}`} className="inline-flex h-10 w-full items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:w-auto">Reset</Link>
    </form>
    <FilterTable key={`${data.shopeeAccount.id}:${mode}:${filterParamsToSearch(state)}`} adSetsByCampaign={adSetsByCampaign} reviewState={reviewState} mode={mode} shopeeAccountId={data.shopeeAccount.id} campaigns={data.campaigns} pagination={data.pagination} state={{ ...state, page: data.pagination.page }} />
  </section>;
}
