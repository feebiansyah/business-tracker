import Decimal from "decimal.js";
import type { CampaignMode } from "./campaign-modes.ts";

const Exact = Decimal.clone({ precision: 65 });
export type CampaignAnalysisLabel = "INSUFFICIENT_DATA" | "REVIEW_OFF" | "UP_CANDIDATE" | "REACTIVATION_CANDIDATE" | "HOLD_OBSERVE" | "ANALYSIS_UNAVAILABLE";
export type AnalysisDay = { date: string; spend: string | null; commission: string | null; commissionCovered: boolean };
export type CampaignAnalysisInput = { mode: CampaignMode; campaignStatus: string | null; wlStatus: string | null; now: string; lastMetaSyncAt: string | null; historySyncedThrough: string | null; daily: readonly AnalysisDay[] };
export type CampaignAnalysisResult = {
  label: CampaignAnalysisLabel; confidence: "SEDANG" | "TIDAK_DINILAI"; reasons: string[];
  cutoffDate: string | null; usedDates: string[]; skippedDates: { date: string; reason: string }[]; completeSpendDays: number;
  totalSpend: string | null; costWithFee: string | null; totalCommission: string | null; profit: string | null; profitPercent: string | null;
  campaignStatus: string | null; wlStatus: string | null; lastMetaSyncAt: string | null; historySyncedThrough: string | null;
  latestCommissionImport: { date: string; covered: boolean } | null;
  reactivation: { eligible: boolean | null; reason: string }; warning: string;
};
export const analysisWarning = "Analisis menggunakan data terakhir yang tersimpan sampai hari kemarin. Nilai dapat berubah setelah Sync Meta berikutnya.";
// Sync persists Meta configured `status` separately from effective_status. Only a
// configured PAUSED campaign is explicitly recoverable; never infer from OFF mode.
export const recoverableCampaignStatuses = Object.freeze(["PAUSED"] as const);
const knownStatuses = new Set(["ACTIVE", ...recoverableCampaignStatuses, "ARCHIVED", "DELETED", "DISAPPROVED", "PENDING_REVIEW", "PREAPPROVED", "PENDING_BILLING_INFO", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "IN_PROCESS", "WITH_ISSUES"]);

export function getAnalysisCutoff(now: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(now));
  const part = (name: string) => parts.find(item => item.type === name)!.value;
  const day = new Date(`${part("year")}-${part("month")}-${part("day")}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

export function unavailableCampaignAnalysis(input: Pick<CampaignAnalysisInput, "now" | "campaignStatus" | "wlStatus" | "lastMetaSyncAt" | "historySyncedThrough">): CampaignAnalysisResult {
  let cutoffDate: string | null = null;
  try { cutoffDate = getAnalysisCutoff(input.now); } catch { /* No invented cutoff for an invalid clock. */ }
  return { label: "ANALYSIS_UNAVAILABLE", confidence: "TIDAK_DINILAI", reasons: ["Analisis gagal dibaca atau dihitung. Tidak ada rekomendasi bisnis yang dihasilkan."], cutoffDate, usedDates: [], skippedDates: [], completeSpendDays: 0,
    totalSpend: null, costWithFee: null, totalCommission: null, profit: null, profitPercent: null,
    campaignStatus: input.campaignStatus, wlStatus: input.wlStatus, lastMetaSyncAt: input.lastMetaSyncAt, historySyncedThrough: input.historySyncedThrough, latestCommissionImport: null,
    reactivation: { eligible: null, reason: "Belum dapat dinilai." }, warning: analysisWarning };
}

function totals(days: readonly AnalysisDay[]) {
  const spend = days.reduce((sum, day) => sum.plus(day.spend!), new Exact(0));
  const covered = days.every(day => day.commissionCovered);
  const commission = covered ? days.reduce((sum, day) => sum.plus(day.commission ?? "0"), new Exact(0)) : null;
  const cost = spend.mul("1.05"), profit = commission?.minus(cost) ?? null;
  return { totalSpend: spend.toString(), costWithFee: cost.toString(), totalCommission: commission?.toString() ?? null, profit: profit?.toString() ?? null, profitPercent: profit === null || cost.isZero() ? null : profit.div(cost).mul(100).toString() };
}

export function analyzeCampaign(input: CampaignAnalysisInput): CampaignAnalysisResult {
  try {
    const cutoffDate = getAnalysisCutoff(input.now);
    if (!input.historySyncedThrough || input.historySyncedThrough < cutoffDate) {
      return { ...unavailableCampaignAnalysis(input), label: "INSUFFICIENT_DATA",
        reasons: [`Sync Meta campaign belum mencakup D-1 (${cutoffDate}). Checkpoint: ${input.historySyncedThrough ?? "belum tersedia"}. Histori lama tidak digunakan untuk menghasilkan sinyal.`] };
    }
    const seen = new Set<string>(), skippedDates: CampaignAnalysisResult["skippedDates"] = [];
    const ordered = [...input.daily].sort((a, b) => b.date.localeCompare(a.date));
    const spendDays: AnalysisDay[] = [];
    for (const day of ordered) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day.date) || new Date(`${day.date}T00:00:00Z`).toISOString().slice(0, 10) !== day.date || seen.has(day.date)) throw new Error("Invalid daily mapping");
      seen.add(day.date);
      if (day.date > cutoffDate) { skippedDates.push({ date: day.date, reason: "Hari berjalan/masa depan tidak dianalisis." }); continue; }
      if ((day.spend !== null && !new Exact(day.spend).isFinite()) || (day.commission !== null && !new Exact(day.commission).isFinite()) || typeof day.commissionCovered !== "boolean") throw new Error("Invalid metric");
      if (day.spend === null || new Exact(day.spend).lte(0)) { skippedDates.push({ date: day.date, reason: day.spend === null ? "Spend tidak tersedia." : "Tidak ada Spend positif." }); continue; }
      spendDays.push(day);
    }
    if (!seen.has(cutoffDate)) skippedDates.unshift({ date: cutoffDate, reason: "Tidak ada baris Spend positif yang tersimpan untuk D-1." });
    const known = input.campaignStatus !== null && knownStatuses.has(input.campaignStatus) && ["ACTIVE", "INACTIVE", "UNAVAILABLE"].includes(input.wlStatus ?? "");
    const eligible = known ? input.wlStatus === "ACTIVE" && input.campaignStatus === "PAUSED" : null;
    const reactivation = { eligible, reason: !known ? "Status campaign/WL belum diketahui dengan jelas." : eligible ? "WL ACTIVE dan configured status campaign PAUSED; wajib diperiksa manual." : "Tidak memenuhi allowlist PAUSED pada WL ACTIVE; tidak disarankan diaktifkan." };
    const latest = spendDays[0];
    const result: CampaignAnalysisResult = { label: "INSUFFICIENT_DATA", confidence: "TIDAK_DINILAI", reasons: [], cutoffDate, usedDates: [], skippedDates, completeSpendDays: 0,
      totalSpend: null, costWithFee: null, totalCommission: null, profit: null, profitPercent: null,
      campaignStatus: input.campaignStatus, wlStatus: input.wlStatus, lastMetaSyncAt: input.lastMetaSyncAt, historySyncedThrough: input.historySyncedThrough,
      latestCommissionImport: latest ? { date: latest.date, covered: latest.commissionCovered } : null, reactivation, warning: analysisWarning };
    const summarizeWindow = (days: AnalysisDay[]) => {
      result.usedDates = days.map(day => day.date);
      result.completeSpendDays = days.filter(day => day.commissionCovered).length;
      if (days.length) Object.assign(result, totals(days));
    };
    const incomplete = (days: AnalysisDay[], required: number) => {
      summarizeWindow(days);
      const missing = days.find(day => !day.commissionCovered);
      if (missing) { result.reasons = [`Komisi ${missing.date} belum diimpor untuk campaign ini; hari tersebut tidak dilewati untuk mencari sinyal lama.`]; return true; }
      if (days.length < required) { result.reasons = [`Baru ${days.length} hari spend lengkap; aturan ini memerlukan ${required} hari.`]; return true; }
      return false;
    };
    const three = spendDays.slice(0, 3);
    if (incomplete(three, 3)) return result;
    if (!known || ((input.mode === "filter" || input.mode === "fix") && (input.campaignStatus !== "ACTIVE" || input.wlStatus !== "ACTIVE"))) {
      result.reasons = ["Status penting atau eligibility belum dapat ditentukan untuk kelompok campaign ini."]; return result;
    }
    const profit = (day: AnalysisDay) => new Exact(day.commission ?? "0").minus(new Exact(day.spend!).mul("1.05"));
    const allNegative = three.every(day => profit(day).lt(0));
    if ((input.mode === "filter" || input.mode === "off-filter") && allNegative) {
      const five = spendDays.slice(0, 5);
      if (incomplete(five, 5)) return result;
      if (five.every(day => profit(day).lt(0)) && new Exact(result.totalSpend!).gte(150000) && new Exact(result.profitPercent!).lte(-40)) {
        result.label = "REVIEW_OFF"; result.confidence = "SEDANG";
        result.reasons = ["Lima hari spend terbaru seluruhnya rugi; total Spend ≥ Rp150.000 dan % Profit gabungan ≤ -40%.", input.mode === "off-filter" ? "Pertahankan OFF / risiko historis tinggi. Tidak meminta campaign di-OFF-kan kembali." : "Periksa manual untuk kemungkinan OFF; analisis tidak melakukan tindakan."];
        return result;
      }
    }
    const candidate = totals(three);
    if (three.every(day => profit(day).gt(0)) && new Exact(candidate.totalSpend).gte(75000) && new Exact(candidate.profitPercent!).gte(20)) {
      summarizeWindow(three);
      if (input.mode === "filter" || input.mode === "fix") result.label = "UP_CANDIDATE";
      else if (eligible) result.label = "REACTIVATION_CANDIDATE";
      else result.label = "HOLD_OBSERVE";
      result.confidence = "SEDANG";
      result.reasons = ["Tiga hari spend terbaru seluruhnya profit; total Spend ≥ Rp75.000 dan % Profit gabungan ≥ 20%.", result.label === "REACTIVATION_CANDIDATE" ? "Ini hanya kandidat dengan keyakinan sedang. Wajib diperiksa manual, tidak boleh otomatis diaktifkan." : result.label === "HOLD_OBSERVE" ? reactivation.reason : "Hanya kandidat review manual; tidak ada saran nominal atau perubahan budget."];
      return result;
    }
    result.label = "HOLD_OBSERVE"; result.confidence = "SEDANG";
    result.reasons = ["Jendela terbaru yang relevan lengkap, tetapi tidak memenuhi seluruh batas sinyal tervalidasi. Tidak mencari pola pengganti pada histori lama."];
    return result;
  } catch { return unavailableCampaignAnalysis(input); }
}
