"use client";

import type { CampaignAdSet } from "@/lib/filter/adset-queries";

export function CampaignAdSetList({ campaignId, adSets, onSelect }: { campaignId: number; adSets: CampaignAdSet[]; onSelect: (adSet: CampaignAdSet) => void }) {
  return <div id={`campaign-adsets-${campaignId}`} className="min-w-0 rounded-lg border border-slate-200 bg-white">
    <p className="border-b border-slate-200 px-3 py-2 text-xs font-medium text-slate-500">Ad Set ({adSets.length})</p>
    {adSets.length === 0 ? <p className="px-3 py-4 text-sm text-slate-500">Belum ada Ad Set tersimpan untuk Campaign ini.</p> : <ul className="divide-y divide-slate-100">
      {adSets.map(adSet => <li key={adSet.id} className="min-w-0 px-3 py-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <button type="button" className="min-w-0 break-words text-left text-sm font-medium text-blue-800 [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-blue-600" onClick={() => onSelect(adSet)}>{adSet.name}</button>
          <span className="text-xs text-slate-500">{adSet.effectiveStatus ?? adSet.metaStatus ?? "Status belum tersedia"}</span>
        </div>
        <p className="mt-1 break-all text-xs text-slate-500">Ad Set ID: {adSet.metaAdSetId}</p>
        {adSet.ads.length > 0 && <ul aria-label={`Ads dalam ${adSet.name}`} className="mt-1 space-y-1 text-xs text-slate-500">{adSet.ads.map(ad => <li key={ad.id} className="break-words [overflow-wrap:anywhere]">Ads: {ad.name}</li>)}</ul>}
      </li>)}
    </ul>}
  </div>;
}
