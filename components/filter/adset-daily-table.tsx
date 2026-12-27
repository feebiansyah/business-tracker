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
const missing = "Belum tersedia";
function currency(value: number | null) { return value === null ? missing : formatRupiah(value); }
function numeric(value: number | null) { return value === null ? missing : number.format(value); }
function percent(value: number | null) { return value === null ? missing : `${value.toFixed(2)}%`; }
function completeSum(rows: AdSetDailyRow[], field: "spend" | "costWithFee" | "clickFp") {
  return rows.length && rows.every(row => row[field] !== null) ? rows.reduce((sum, row) => sum + row[field]!, 0) : null;
}

export function AdSetDailyTable({ rows, pagination, state, onChange }: { rows: AdSetDailyRow[]; pagination: PageInfo; state: AdSetHistoryParams; onChange: (change: Partial<AdSetHistoryParams>) => void }) {
  const totalSpend = completeSum(rows, "spend"), totalFee = completeSum(rows, "costWithFee"), totalClickFp = completeSum(rows, "clickFp");
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <div className="min-h-0 max-w-full flex-1 overflow-auto overscroll-contain"><table className="w-full min-w-[1180px] text-left text-[11px] [&_td]:whitespace-nowrap [&_td]:px-1.5 [&_td]:py-2 [&_th]:px-1.5 [&_th]:py-2">
      <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{columns.map(column => column.sort
        ? <SortableHeader key={column.key} label={column.label} active={state.sort === column.sort} direction={state.dir} onSort={() => onChange({ sort: column.sort, dir: state.sort === column.sort && state.dir === "asc" ? "desc" : "asc" })} className={column.key === "date" ? "sticky left-0 top-0 z-30 bg-slate-50 shadow-sm" : "sticky top-0 z-20 bg-slate-50 shadow-sm"} />
        : <th key={column.key} scope="col" className="sticky top-0 z-20 bg-slate-50 font-medium shadow-sm">{column.label}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-200">{rows.map(row => <tr key={row.id} className="odd:bg-white even:bg-slate-50">
        <td className="sticky left-0 z-10 border-r border-slate-200 bg-inherit font-medium text-slate-950">{row.date}</td>
        <td>{currency(row.spend)}</td><td>{currency(row.costWithFee)}</td><td>{currency(row.commission)}</td><td>{currency(row.profit)}</td><td>{percent(row.profitPercent)}</td>
        <td>{numeric(row.clickFp)}</td><td>{numeric(row.shopeeClicks)}</td><td>{percent(row.clickPercent)}</td><td>{currency(row.cpcFp)}</td><td>{currency(row.cpcShopee)}</td>
      </tr>)}{pagination.total === 0 && <tr><td colSpan={11} className="px-6 py-10 text-center text-slate-500">Belum ada histori harian Ad Set tersimpan. Histori Campaign tidak digunakan sebagai pengganti.</td></tr>}</tbody>
      {rows.length > 0 && <tfoot className="sticky bottom-0 z-20 bg-slate-100 font-semibold text-slate-800 shadow-[0_-1px_0_0_#cbd5e1]"><tr>
        <td className="sticky left-0 z-20 bg-slate-100">TOTAL HALAMAN</td><td>{currency(totalSpend)}</td><td>{currency(totalFee)}</td><td>{missing}</td><td>{missing}</td><td>{missing}</td>
        <td>{numeric(totalClickFp)}</td><td>{missing}</td><td>{missing}</td><td>{currency(totalSpend === null || !totalClickFp ? null : totalSpend / totalClickFp)}</td><td>{missing}</td>
      </tr></tfoot>}
    </table></div>
    <div className="shrink-0"><TablePagination {...pagination} onPageChange={page => onChange({ page })} onPageSizeChange={pageSize => onChange({ pageSize: pageSize as 25 | 50 | 100 })} /></div>
  </div>;
}
