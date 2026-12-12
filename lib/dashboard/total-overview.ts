import Decimal from "decimal.js";

export type TotalSource = { name: string; spend: string | null; cost: string | null; commission: string | null; complete: boolean };
export type TotalDayInput = { date: string; sources: TotalSource[]; operational: string };
export type TotalFinancials = { spend: string | null; cost: string | null; commission: string | null; operational: string; profit: string | null; profitPercent: string | null };
export type TotalDay = TotalFinancials & TotalDayInput & { incompleteSources: string[] };

const sum = (values: (string | null)[]) => {
  const known = values.filter((value): value is string => value !== null);
  return known.length ? known.reduce((total, value) => total.plus(value), new Decimal(0)).toString() : null;
};
function financials(spend: string | null, cost: string | null, commission: string | null, operational: string, complete: boolean): TotalFinancials {
  const denominator = cost === null ? null : new Decimal(cost).plus(operational);
  const profit = !complete || denominator === null || commission === null ? null : new Decimal(commission).minus(denominator);
  return { spend, cost, commission, operational, profit: profit?.toString() ?? null,
    profitPercent: profit === null || denominator === null || denominator.isZero() ? null : profit.div(denominator).mul(100).toString() };
}
export function calculateTotalDay(input: TotalDayInput): TotalDay {
  const incompleteSources = input.sources.filter((source) => !source.complete).map((source) => source.name);
  return { ...input, incompleteSources, ...financials(sum(input.sources.map((source) => source.spend)), sum(input.sources.map((source) => source.cost)), sum(input.sources.map((source) => source.commission)), input.operational, incompleteSources.length === 0) };
}
export function summarizeTotalDays(days: readonly TotalDay[]): TotalFinancials {
  return financials(sum(days.map((day) => day.spend)), sum(days.map((day) => day.cost)), sum(days.map((day) => day.commission)), sum(days.map((day) => day.operational)) ?? "0", days.length > 0 && days.every((day) => day.profit !== null));
}
