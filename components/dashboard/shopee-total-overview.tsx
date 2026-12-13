"use client";

import { useRef, useState, type FormEvent } from "react";
import Decimal from "decimal.js";
import Link from "next/link";
import { DashboardPageSizeSelect } from "./dashboard-page-size-select.tsx";
import { saveOperationalExpenseAction } from "@/app/shopee/[id]/operational-actions";
import { calculateTotalDay, summarizeTotalDays, type TotalDay } from "@/lib/dashboard/total-overview";
import { getTotalOverviewPage, parseTotalOverviewParams, totalOverviewParamsToSearch, withTotalOverviewChange, type TotalOverviewParams, type TotalOverviewSortKey } from "@/lib/dashboard/total-overview-params";

const columns: { key: TotalOverviewSortKey; label: string }[] = [
  { key: "date", label: "Tanggal" }, { key: "spend", label: "Spend" }, { key: "cost", label: "Total Biaya Iklan" },
  { key: "operational", label: "Operasional" }, { key: "commission", label: "Komisi" }, { key: "profit", label: "Profit" }, { key: "profitPercent", label: "% Profit" },
];

const idr = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const dateFormatter = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const money = (value: string | null) => value === null ? "—" : idr.format(Number(value));
const percent = (value: string | null) => value === null ? "—" : `${new Decimal(value).toFixed(2)}%`;
const tone = (value: string | null) => value === null || new Decimal(value).isZero() ? "text-slate-950" : new Decimal(value).isNegative() ? "text-red-600" : "text-emerald-600";

function OperationalInput({ accountId, amount, onSaved }: { accountId: number; amount: string; onSaved: (amount: string) => void }) {
  const [input, setInput] = useState({ amount, draft: amount });
  if (input.amount !== amount) setInput({ amount, draft: input.draft === input.amount ? amount : input.draft });
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const locked = useRef(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true; setPending(true); setFeedback(null);
    try {
      const result = await saveOperationalExpenseAction(accountId, input.draft);
      if (result.success) {
        setInput({ amount: result.amount, draft: result.amount }); onSaved(result.amount); setFeedback({ error: false, message: result.message });
      } else setFeedback({ error: true, message: result.message });
    } catch {
      setFeedback({ error: true, message: "Penyimpanan belum dapat dipastikan. Muat ulang untuk memeriksa nilai sebelum mencoba kembali." });
    } finally { locked.current = false; setPending(false); }
  }
  return <form onSubmit={save} className="mt-3 max-w-full" aria-busy={pending}>
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={`operational-${accountId}`} className="text-sm text-slate-700">Operasional harian</label>
      <input id={`operational-${accountId}`} type="text" inputMode="numeric" pattern="[0-9]*" maxLength={15} value={input.draft} disabled={pending}
        onChange={(event) => { setInput({ amount, draft: event.target.value }); setFeedback(null); }}
        className="h-8 w-28 min-w-0 rounded-md border border-slate-300 bg-white px-2 text-right text-sm disabled:opacity-60" />
      <button type="submit" disabled={pending} className="h-8 rounded-md border border-slate-300 px-2 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50">{pending ? "Menyimpan…" : "Simpan"}</button>
      <span className="text-xs text-slate-500">{money(amount)}</span>
    </div>
    {feedback && <p role={feedback.error ? "alert" : "status"} className={`mt-1 whitespace-normal text-xs ${feedback.error ? "text-red-600" : "text-emerald-600"}`}>{feedback.message}</p>}
  </form>;
}

export function ShopeeTotalOverview({ accountId, initialDays, initialOperationalAmount, state = parseTotalOverviewParams({}), preservedSearch = "" }: { accountId: number; initialDays: TotalDay[]; initialOperationalAmount: string; state?: TotalOverviewParams; preservedSearch?: string }) {
  const [local, setLocal] = useState({ initialDays, initialOperationalAmount, amount: initialOperationalAmount });
  // A refreshed server snapshot is authoritative; keep local successful writes
  // only until that snapshot arrives, never over a newer server value.
  if (local.initialDays !== initialDays || local.initialOperationalAmount !== initialOperationalAmount) setLocal({ initialDays, initialOperationalAmount, amount: initialOperationalAmount });
  const operationalAmount = local.initialDays === initialDays && local.initialOperationalAmount === initialOperationalAmount ? local.amount : initialOperationalAmount;
  const days = initialDays.map((day) => calculateTotalDay({ ...day, operational: operationalAmount }));
  const summary = summarizeTotalDays(days);
  const page = getTotalOverviewPage(days, state);
  const href = (change: Partial<TotalOverviewParams>) => `?${totalOverviewParamsToSearch(withTotalOverviewChange(page.state, change), preservedSearch)}`;
  const stats = [
    { label: "Total Spend", value: money(summary.spend) },
    { label: "Total Biaya Iklan", value: money(summary.cost) },
    { label: "Total Komisi", value: money(summary.commission) },
    { label: "Total Operasional", value: money(summary.operational) },
    { label: "Total Profit", value: money(summary.profit), tone: tone(summary.profit) },
    { label: "% Profit Total", value: percent(summary.profitPercent), tone: tone(summary.profit) },
  ];
  return <article className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <header className="border-b border-slate-200 p-4 sm:p-6">
      <h2 className="text-xl font-semibold tracking-tight text-slate-950">Overview Total</h2>
      <dl className="mt-4 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map((stat) => <div key={stat.label} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{stat.label}</dt>
          <dd className={`mt-1 break-words text-base font-semibold ${stat.tone ?? "text-slate-950"}`}>{stat.value}</dd>
        </div>)}
      </dl>
      <OperationalInput accountId={accountId} amount={operationalAmount} onSaved={(amount) => setLocal((current) => ({ ...current, amount }))} />
    </header>
    <div className="max-w-full overflow-x-auto overscroll-x-contain">
      <table className="w-full min-w-225 text-right text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>
          {columns.map((column) => {
            const active = page.state.sort === column.key, dir = active && page.state.dir === "asc" ? "desc" : "asc";
            return <th key={column.key} aria-sort={active ? page.state.dir === "asc" ? "ascending" : "descending" : "none"} className={`whitespace-nowrap px-3 py-3 font-medium ${column.key === "date" ? "text-left" : ""}`}>
              <Link href={href({ sort: column.key, dir })} className="inline-flex items-center gap-1 whitespace-nowrap">{column.label}<span aria-hidden="true">{active ? page.state.dir === "asc" ? "↑" : "↓" : "↕"}</span></Link>
            </th>;
          })}
        </tr></thead>
        <tbody className="divide-y divide-slate-200">
          {page.days.map((day) => <tr key={day.date} className="odd:bg-white even:bg-slate-50/60">
            <td className="px-3 py-3 text-left text-slate-950">
              <span className="whitespace-nowrap font-medium">{dateFormatter.format(new Date(`${day.date}T00:00:00.000Z`))}</span>
            </td>
            <td className="whitespace-nowrap px-3 py-3">{money(day.spend)}</td>
            <td className="whitespace-nowrap px-3 py-3">{money(day.cost)}</td>
            <td className="whitespace-nowrap px-3 py-3">{money(day.operational)}</td>
            <td className="whitespace-nowrap px-3 py-3">{money(day.commission)}</td>
            <td className={`whitespace-nowrap px-3 py-3 ${tone(day.profit)}`}>{money(day.profit)}</td>
            <td className={`whitespace-nowrap px-3 py-3 ${tone(day.profit)}`}>{percent(day.profitPercent)}</td>
          </tr>)}
          {days.length === 0 && <tr><td colSpan={7} className="px-3 py-10 text-center text-slate-500">Belum ada data tersimpan dalam rentang tanggal ini.</td></tr>}
        </tbody>
      </table>
    </div>
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-3 py-3 text-sm text-slate-600 sm:px-4">
      <span>{page.pagination.from}–{page.pagination.to} dari {page.pagination.total} tanggal · Halaman {page.pagination.page} dari {page.pagination.pageCount}</span>
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <label className="flex items-center gap-2">Baris <DashboardPageSizeSelect value={page.pagination.pageSize} hrefs={Object.fromEntries([25, 50, 100].map((size) => [size, href({ pageSize: size as 25 | 50 | 100 })]))} /></label>
        <Link aria-disabled={page.pagination.page <= 1} href={page.pagination.page <= 1 ? "#" : href({ page: page.pagination.page - 1 })} className={`rounded-md border border-slate-300 px-3 py-1 ${page.pagination.page <= 1 ? "pointer-events-none opacity-40" : ""}`}>Sebelumnya</Link>
        <Link aria-disabled={page.pagination.page >= page.pagination.pageCount} href={page.pagination.page >= page.pagination.pageCount ? "#" : href({ page: page.pagination.page + 1 })} className={`rounded-md border border-slate-300 px-3 py-1 ${page.pagination.page >= page.pagination.pageCount ? "pointer-events-none opacity-40" : ""}`}>Berikutnya</Link>
      </div>
    </footer>
  </article>;
}
