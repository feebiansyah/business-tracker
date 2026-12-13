import Decimal from "decimal.js";

export type TotalSource = { name: string; spend: string | null; cost: string | null; commission: string | null };
export type TotalDayInput = { date: string; sources: TotalSource[]; operational: string };
export type TotalFinancials = { spend: string; cost: string; commission: string | null; operational: string; profit: string | null; profitPercent: string | null };
export type TotalDay = TotalFinancials & TotalDayInput;

const sum = (values: (string | null)[]) => {
  return values.reduce<Decimal>((total, value) => total.plus(value ?? "0"), new Decimal(0)).toString();
};
const sumCommission = (values: (string | null)[]) => values.some((value) => value !== null) ? sum(values) : null;
function financials(spend: string, cost: string, commission: string | null, operational: string): TotalFinancials {
  const denominator = new Decimal(cost).plus(operational);
  const profit = commission === null ? null : new Decimal(commission).minus(denominator);
  return { spend, cost, commission, operational, profit: profit?.toString() ?? null,
    profitPercent: profit === null || denominator.isZero() ? null : profit.div(denominator).mul(100).toString() };
}
export function calculateTotalDay(input: TotalDayInput): TotalDay {
  return { ...input, ...financials(sum(input.sources.map((source) => source.spend)), sum(input.sources.map((source) => source.cost)), sumCommission(input.sources.map((source) => source.commission)), input.operational) };
}
export function summarizeTotalDays(days: readonly TotalDay[]): TotalFinancials {
  const available = days.filter((day) => day.commission !== null);
  return { ...financials(sum(available.map((day) => day.spend)), sum(available.map((day) => day.cost)), sumCommission(available.map((day) => day.commission)), sum(available.map((day) => day.operational))),
    spend: sum(days.map((day) => day.spend)), cost: sum(days.map((day) => day.cost)) };
}
