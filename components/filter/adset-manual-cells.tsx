"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateAdSetDailyMetricManualAction } from "@/app/shopee/[id]/filter/adset-actions";
import type { CampaignMode } from "@/lib/filter/campaign-modes";
import type { AdSetDailyRow } from "@/lib/filter/adset-queries";

export function AdSetManualCells({ mode, shopeeAccountId, campaignId, adSetId, row }: { mode: CampaignMode; shopeeAccountId: number; campaignId: number; adSetId: number; row: AdSetDailyRow }) {
  const router = useRouter();
  const [note, setNote] = useState(row.note ?? "");
  const [completed, setCompleted] = useState(row.completed);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  function save(nextNote: string, nextCompleted: boolean) {
    setMessage("");
    startTransition(async () => {
      const result = await updateAdSetDailyMetricManualAction(shopeeAccountId, mode, campaignId, adSetId, row.id, nextNote, nextCompleted);
      setMessage(result.success ? "Tersimpan" : result.message);
      if (result.success) router.refresh();
    });
  }
  return <>
    <td className="px-4 py-3"><input value={note} maxLength={2000} placeholder="Tambahkan note" onChange={event => setNote(event.target.value)} onBlur={event => save(event.currentTarget.value, completed)} className="w-full min-w-28 max-w-44 px-1.5 py-1 text-xs rounded-md border border-slate-300" />{(pending || message) && <span className={`mt-1 block text-xs ${message && message !== "Tersimpan" ? "text-red-600" : "text-slate-500"}`}>{pending ? "Menyimpan…" : message}</span>}</td>
    <td className="px-4 py-3 text-center"><input type="checkbox" checked={completed} disabled={pending} onChange={event => { setCompleted(event.target.checked); save(note, event.target.checked); }} className="size-4 accent-slate-900" aria-label={`Selesai ${row.date}`} /></td>
  </>;
}
