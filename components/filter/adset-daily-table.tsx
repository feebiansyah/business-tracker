"use client";

import { SortableHeader } from "@/components/filter/sortable-header";
import { TablePagination } from "@/components/filter/table-pagination";
import type { AdSetDailyRow } from "@/lib/filter/adset-queries";
import type { PageInfo } from "@/lib/filter/queries";
import type { AdSetHistoryParams, AdSetHistorySortKey } from "@/lib/filter/adset-history";
import { formatRupiah } from "@/lib/filter/table-utils";

const columns: { key: keyof AdSetDailyRow; label: string; sort?: AdSetHistorySortKey }[] = [
  { key: "date", label: "Tanggal", sort: "date" }, { key: "spend", label: "Spend", sort: "spend" }, { key: "costWithFee", label: "+5%", sort: "costWithFee" },
  { key: "commission", label: "Komisi" }, { key: "profit", label: "Profit" }, { key: "profitPercent", label: "% Profit" },
  { key: "clickFp", label: "Klik FP", sort: "clickFp" }, { key: "shopeeClicks", label: "Klik Shopee" }, { key: "clickPercent", label: "% Klik" },
  { key: "cpcFp", label: "CPC FP", sort: "cpcFp" }, { key: "cpcShopee", label: "CPC Shopee" },
];
const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const missing = "—";
function currency(value: number | null) { return value === null ? missing : formatRupiah(value); }
function numeric(value: number | null) { return value === null ? missing : number.format(value); }
function percent(value: number | null) { return value === null ? missing : `${value.toFixed(2)}%`; }
function completeSum(rows: AdSetDailyRow[], field: "spend" | "costWithFee" | "clickFp") {
  return rows.length && rows.every(row => row[field] !== null) ? rows.reduce((sum, row) => sum + row[field]!, 0) : null;
}

export function AdSetDailyTable({ rows, pagination, state, onChange }: { rows: AdSetDailyRow[]; pagination: PageInfo; state: AdSetHistoryParams; onChange: (change: Partial<AdSetHistoryParams>) => void }) {
  const totalSpend = completeSum(rows, "spend"), totalFee = completeSum(rows, "costWithFee"), totalClickFp = completeSum(rows, "clickFp");
  return <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 max-w-full flex-1 overflow-auto overscroll-contain"><table className="w-full min-w-[1180px] text-left text-[11px] [&_td]:whitespace-nowrap [&_td]:px-1.5 [&_td]:py-2 [&_th]:px-1.5 [&_th]:py-2">
      <thead className="sticky top-0 z-10 shadow-sm bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{columns.map(column => column.sort
        ? <SortableHeader key={column.key} label={column.label} active={state.sort === column.sort} direction={state.dir} onSort={() => onChange({ sort: column.sort, dir: state.sort === column.sort && state.dir === "asc" ? "desc" : "asc" })} />
        : <th key={column.key} scope="col" className="px-4 py-3 font-medium">{column.label}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-200">{rows.map(row => <tr key={row.id} className="odd:bg-white even:bg-slate-50">
        <td className="px-4 py-3 font-medium text-slate-950">{row.date}</td>
        <td className="px-4 py-3">{currency(row.spend)}</td><td className="px-4 py-3">{currency(row.costWithFee)}</td><td className="px-4 py-3">{currency(row.commission)}</td><td className={`px-4 py-3 ${row.profit === null || row.profit === 0 ? "text-slate-600" : row.profit > 0 ? "text-emerald-700" : "text-red-700"}`}>{currency(row.profit)}</td><td className={`px-4 py-3 ${row.profitPercent === null || row.profitPercent === 0 || row.profit === null || row.profit === 0 ? "text-slate-600" : row.profit > 0 ? "text-emerald-700" : "text-red-700"}`}>{percent(row.profitPercent)}</td>
        <td className="px-4 py-3">{numeric(row.clickFp)}</td><td className="px-4 py-3">{numeric(row.shopeeClicks)}</td><td className="px-4 py-3">{percent(row.clickPercent)}</td><td className="px-4 py-3">{currency(row.cpcFp)}</td><td className="px-4 py-3">{currency(row.cpcShopee)}</td>
      </tr>)}{pagination.total === 0 && <tr><td colSpan={11} className="px-6 py-10 text-center text-slate-500">Belum ada histori harian Ad Set.</td></tr>}</tbody>
      <tfoot aria-label="Total halaman ini" className="sticky bottom-0 z-10 bg-slate-100 font-semibold text-slate-800 shadow-[0_-1px_0_0_#cbd5e1]"><tr className="border-t-2 border-slate-300">
        <td className="px-4 py-3">TOTAL</td><td className="px-4 py-3">{currency(totalSpend)}</td><td className="px-4 py-3">{currency(totalFee)}</td><td className="px-4 py-3">{missing}</td><td className="px-4 py-3 text-slate-600">{missing}</td><td className="px-4 py-3 text-slate-600">{missing}</td>
        <td className="px-4 py-3">{numeric(totalClickFp)}</td><td className="px-4 py-3">{missing}</td><td className="px-4 py-3">{missing}</td><td className="px-4 py-3">{currency(totalSpend === null || !totalClickFp ? null : totalSpend / totalClickFp)}</td><td className="px-4 py-3">{missing}</td>
      </tr></tfoot>
    </table></div>
    <div className="shrink-0"><TablePagination {...pagination} onPageChange={page => onChange({ page })} onPageSizeChange={pageSize => onChange({ pageSize: pageSize as 25 | 50 | 100 })} /></div>
  </div>;
}
