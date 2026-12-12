import Decimal from "decimal.js";

export type TotalSource = { name: string; spend: string | null; cost: string | null; commission: string | null };
export type TotalDayInput = { date: string; sources: TotalSource[]; operational: string };
export type TotalFinancials = { spend: string; cost: string; commission: string; operational: string; profit: string; profitPercent: string | null };
export type TotalDay = TotalFinancials & TotalDayInput;

const sum = (values: (string | null)[]) => {
  return values.reduce<Decimal>((total, value) => total.plus(value ?? "0"), new Decimal(0)).toString();
};
function financials(spend: string, cost: string, commission: string, operational: string): TotalFinancials {
  const denominator = new Decimal(cost).plus(operational);
  const profit = new Decimal(commission).minus(denominator);
  return { spend, cost, commission, operational, profit: profit.toString(),
    profitPercent: denominator.isZero() ? null : profit.div(denominator).mul(100).toString() };
}
export function calculateTotalDay(input: TotalDayInput): TotalDay {
  return { ...input, ...financials(sum(input.sources.map((source) => source.spend)), sum(input.sources.map((source) => source.cost)), sum(input.sources.map((source) => source.commission)), input.operational) };
}
export function summarizeTotalDays(days: readonly TotalDay[]): TotalFinancials {
  return financials(sum(days.map((day) => day.spend)), sum(days.map((day) => day.cost)), sum(days.map((day) => day.commission)), sum(days.map((day) => day.operational)));
}
