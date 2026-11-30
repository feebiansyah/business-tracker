"use client";

import { useEffect, useRef, useState } from "react";
import Decimal from "decimal.js";
import { getWlDailySpendAction } from "@/app/shopee/[id]/overview-actions";
import type { WlDailySpendDetail } from "@/lib/dashboard/wl-daily-spend";
import { StatusBadge } from "@/components/shopee/status-badge";
import { modalShouldClose } from "./wl-daily-spend-modal-state";

const dateFormatter = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" });
const displayDate = (date: string) => dateFormatter.format(new Date(`${date}T00:00:00.000Z`));
const rupiah = new Intl.NumberFormat("id-ID", { style: "currency",currency: "IDR",maximumFractionDigits: 0 });
const money = (value: string | null) => value === null ? "Tidak ada data" : rupiah.format(BigInt(new Decimal(value).toFixed(0)));
const commission = (value: string | null) => value === null ? "Belum import" : money(value);
const percent = (value: string | null) => value === null ? "—" : `${new Decimal(value).toFixed(2)}%`;
const profitTone = (value: string | null) => value === null || new Decimal(value).isZero() ? "text-slate-950" : new Decimal(value).isPositive() ? "text-emerald-600" : "text-red-600";

export function WlDailySpendModal({ shopeeAccountId, date, onClose }: { shopeeAccountId: number; date: string; onClose: () => void }) {
  const [detail, setDetail] = useState<WlDailySpendDetail | null>(null);
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    getWlDailySpendAction({ shopeeAccountId, date }).then((result) => {
      if (!active) return;
      if (result.success) setDetail(result.data);
      else setError(result.message);
    }).catch(() => {
      if (active) setError("Rincian Spend per WL gagal dimuat.");
    });
    return () => { active = false; };
  }, [date, shopeeAccountId]);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    function keydown(event: KeyboardEvent) {
      if (modalShouldClose("keydown", event.key)) { onClose(); return; }
      if (event.key === "Tab") {
        const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
        if (!focusable?.length) { event.preventDefault(); return; }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener("keydown", keydown);
    return () => { document.removeEventListener("keydown", keydown); previousFocus?.focus(); };
  }, [onClose]);

  const hasStoredSpend = detail?.rows.some((row) => row.spend !== null) ?? false;
  return <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={`Spend per WL ${displayDate(date)}`} className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-slate-950/60 p-0 sm:p-3" onClick={() => { if (modalShouldClose("overlay")) onClose(); }}>
    <div className="flex h-dvh max-h-dvh w-full max-w-5xl min-w-0 flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[90dvh] sm:rounded-xl" onClick={(event) => event.stopPropagation()}>
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="min-w-0"><p className="text-xs font-medium text-slate-500">Spend per WL</p><h2 className="truncate text-lg font-semibold text-slate-950">{displayDate(date)}</h2></div>
        <button ref={closeButtonRef} type="button" aria-label="Tutup modal" className="flex size-8 shrink-0 items-center justify-center rounded-md text-xl text-slate-500 hover:bg-slate-100" onClick={() => { if (modalShouldClose("close-button")) onClose(); }}>×</button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3 sm:p-4">
        {error ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : !detail ? <p className="p-6 text-center text-sm text-slate-500">Memuat rincian…</p> : <div className="flex min-h-0 flex-1 flex-col">
          {!detail.complete && <p role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><span className="font-semibold">Data sebagian.</span> {detail.missingCount} WL tidak memiliki data Spend pada tanggal ini.</p>}
          <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-slate-200">
            <div className="min-h-0 flex-1 overflow-auto overscroll-contain"><table className="w-full min-w-220 text-left text-sm"><thead className="sticky top-0 z-10 bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2 font-medium">WL</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 text-right font-medium">Spend</th><th className="px-3 py-2 text-right font-medium">+5%</th><th className="px-3 py-2 text-right font-medium">Komisi</th><th className="px-3 py-2 text-right font-medium">Profit</th><th className="px-3 py-2 text-right font-medium">% Profit</th></tr></thead><tbody className="divide-y divide-slate-200">{detail.rows.map((row) => <tr key={row.metaAccountId}><td className="px-3 py-2 font-medium text-slate-950">{row.name}</td><td className="px-3 py-2"><StatusBadge status={row.status} /></td><td className="whitespace-nowrap px-3 py-2 text-right">{row.spend === null ? <span className="text-slate-500">Tidak ada data</span> : money(row.spend)}</td><td className="whitespace-nowrap px-3 py-2 text-right">{row.costWithFee === null ? <span className="text-slate-500">Tidak ada data</span> : money(row.costWithFee)}</td><td className="whitespace-nowrap px-3 py-2 text-right">{commission(row.commission)}</td><td className={`whitespace-nowrap px-3 py-2 text-right ${profitTone(row.profit)}`}>{row.profit === null ? "—" : money(row.profit)}</td><td className={`whitespace-nowrap px-3 py-2 text-right ${profitTone(row.profitPercent === null ? null : row.profit)}`}>{percent(row.profitPercent)}</td></tr>)}{detail.rows.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-500">Belum ada WL terhubung.</td></tr>}</tbody><tfoot className="sticky bottom-0 z-10 border-t border-slate-300 bg-slate-50 font-semibold"><tr><td colSpan={2} className="px-3 py-3">Total</td><td className="whitespace-nowrap px-3 py-3 text-right"><span className="sr-only">Total Spend: </span>{hasStoredSpend ? money(detail.totalSpend) : "Tidak ada data"}</td><td className="whitespace-nowrap px-3 py-3 text-right"><span className="sr-only">Total +5%: </span>{hasStoredSpend ? money(detail.totalCostWithFee) : "Tidak ada data"}</td><td className="whitespace-nowrap px-3 py-3 text-right"><span className="sr-only">Total Komisi: </span>{commission(detail.totalCommission)}</td><td className={`whitespace-nowrap px-3 py-3 text-right ${profitTone(detail.totalProfit)}`}><span className="sr-only">Total Profit: </span>{detail.totalProfit === null ? "—" : money(detail.totalProfit)}</td><td className={`whitespace-nowrap px-3 py-3 text-right ${profitTone(detail.totalProfitPercent === null ? null : detail.totalProfit)}`}><span className="sr-only">Total % Profit: </span>{percent(detail.totalProfitPercent)}</td></tr></tfoot></table></div>
          </div>
        </div>}
      </div>
    </div>
  </div>;
}
