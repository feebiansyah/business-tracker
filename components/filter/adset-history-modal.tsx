"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { getAdSetHistoryAction } from "@/app/shopee/[id]/filter/adset-actions";
import { AdSetDailyDetail } from "./adset-daily-detail.tsx";
import { parseAdSetHistoryParams, withAdSetHistoryChange } from "@/lib/filter/adset-history";
import type { CampaignMode } from "@/lib/filter/campaign-modes";

type Response = { key: string; result: Awaited<ReturnType<typeof getAdSetHistoryAction>> };

export function AdSetHistoryModal({ mode, shopeeAccountId, campaignId, adSetId, adSetName, onClose }: { mode: CampaignMode; shopeeAccountId: number; campaignId: number; adSetId: number; adSetName: string; onClose: () => void }) {
  const [state, setState] = useState(() => parseAdSetHistoryParams(null));
  const [response, setResponse] = useState<Response | null>(null);
  const [, startTransition] = useTransition();
  const panel = useRef<HTMLDivElement>(null), closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  const requestKey = JSON.stringify([shopeeAccountId, mode, campaignId, adSetId, state]);
  useEffect(() => {
    let active = true;
    startTransition(async () => {
      try {
        const result = await getAdSetHistoryAction(shopeeAccountId, mode, campaignId, adSetId, state);
        if (active) setResponse({ key: requestKey, result });
      } catch {
        if (active) setResponse({ key: requestKey, result: { success: false, message: "Histori Ad Set gagal dimuat. Coba buka kembali." } });
      }
    });
    return () => { active = false; };
  }, [shopeeAccountId, mode, campaignId, adSetId, state, requestKey, startTransition]);
  useEffect(() => {
    const body = document.body, root = document.documentElement;
    const previousFocus = document.activeElement;
    const x = window.scrollX, y = window.scrollY;
    const previous = { overflow: body.style.overflow, position: body.style.position, top: body.style.top, left: body.style.left, width: body.style.width, paddingRight: body.style.paddingRight };
    const rootOverflow = root.style.overflow;
    const scrollbar = window.innerWidth - root.clientWidth;
    const padding = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    root.style.overflow = "hidden";
    Object.assign(body.style, { overflow: "hidden", position: "fixed", top: `-${y}px`, left: `-${x}px`, width: "100%", paddingRight: `${padding + scrollbar}px` });
    closeButton.current?.focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); }
      if (event.key !== "Tab") return;
      const focusable = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]');
      const first = focusable?.[0], last = focusable?.[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && (document.activeElement === first || !panel.current?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !panel.current?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      Object.assign(body.style, previous); root.style.overflow = rootOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
      window.scrollTo({ left: x, top: y, behavior: "instant" });
    };
  }, []);
  const result = response?.key === requestKey ? response.result : null;
  const detail = result?.success ? result.data : null;
  return <div role="dialog" aria-modal="true" aria-label={`Histori Harian Ad Set ${adSetName}`} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-0 sm:p-2 lg:p-4" onClick={onClose}>
    <div ref={panel} className="flex h-dvh max-h-dvh w-full min-w-0 flex-col overflow-hidden bg-slate-50 shadow-2xl sm:h-[95dvh] sm:w-[98vw] sm:rounded-xl" onClick={event => event.stopPropagation()}>
      <div className="flex min-w-0 items-start justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 sm:items-center sm:gap-4 sm:px-4">
        <div className="min-w-0 flex-1"><p className="text-xs font-medium text-slate-500">Histori Harian</p><h2 className="truncate text-base font-semibold text-slate-950 sm:text-lg">{adSetName}</h2></div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2"><button ref={closeButton} type="button" aria-label="Tutup modal" className="flex size-8 shrink-0 items-center justify-center rounded-md text-xl text-slate-500 hover:bg-slate-100" onClick={onClose}>×</button></div>
      </div>
      <div aria-busy={!result} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden p-2 sm:p-3">
        {!result ? <p role="status" className="p-6 text-center text-sm text-slate-500">Memuat histori…</p> : !result.success ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{result.message}</p> : detail && <AdSetDailyDetail mode={mode} shopeeAccountId={shopeeAccountId} detail={detail} onChange={change => setState(withAdSetHistoryChange(detail.state, change))} />}
      </div>
    </div>
  </div>;
}
