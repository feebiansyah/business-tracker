type Items = readonly (readonly [label: string, value: string])[];

// Presentation shared by Campaign and Ad Set history; markup follows Barra.
export function HistorySummary({ items, compact = false }: { items: Items; compact?: boolean }) {
  return <dl className={`grid min-w-0 ${compact ? "shrink-0 grid-cols-2 gap-2 pb-2 text-[10px] sm:grid-cols-5" : "gap-2 sm:grid-cols-2 lg:grid-cols-5"}`}>{items.map(([label, value]) => <div key={label} className={`min-w-0 rounded-lg border border-slate-200 ${compact ? "bg-slate-50 p-2" : "bg-white p-4"}`}><dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-1 break-words font-semibold text-slate-950">{value}</dd></div>)}</dl>;
}

export function HistoryMetaSummary({ items }: { items: Items }) {
  return <dl aria-label="Informasi Meta" className="grid min-w-0 shrink-0 grid-cols-2 gap-x-3 gap-y-1 border-b border-slate-200 bg-white px-2 py-2 text-[10px] sm:grid-cols-5">
    {items.map(([label, value]) => <div key={label} className="min-w-0"><dt className="font-medium text-slate-500">{label}</dt><dd className="break-words text-slate-800">{value}</dd></div>)}
  </dl>;
}
