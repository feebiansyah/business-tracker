import { normalizeMetaAccountPath } from "./account-id.ts";
import type { MetaInsightRange } from "./types.ts";

export function campaignsRequest(accountId: string) {
  return {
    path: `/${normalizeMetaAccountPath(accountId)}/campaigns`,
    fields: ["id", "name", "status", "effective_status", "start_time", "daily_budget", "lifetime_budget"],
  };
}

export function adSetsRequest(accountId: string) {
  return {
    path: `/${normalizeMetaAccountPath(accountId)}/adsets`,
    fields: ["id", "campaign_id", "name", "status", "effective_status", "daily_budget", "lifetime_budget", "start_time", "end_time", "created_time", "updated_time"],
  };
}

export function adsRequest(accountId: string) {
  return {
    path: `/${normalizeMetaAccountPath(accountId)}/ads`,
    fields: ["id", "campaign_id", "adset_id", "name", "status", "effective_status", "created_time", "updated_time"],
  };
}

export function adSetInsightsRequest(accountId: string, range: MetaInsightRange) {
  return {
    path: `/${normalizeMetaAccountPath(accountId)}/insights`,
    fields: ["campaign_id", "adset_id", "spend", "inline_link_clicks", "cost_per_inline_link_click", "date_start", "date_stop"],
    params: { level: "adset", time_increment: "1", time_range: JSON.stringify(range) },
  };
}

export function campaignInsightsRequest(accountId: string, range: MetaInsightRange) {
  return {
    path: `/${normalizeMetaAccountPath(accountId)}/insights`,
    fields: ["campaign_id", "campaign_name", "spend", "inline_link_clicks", "cost_per_inline_link_click", "date_start", "date_stop"],
    params: { level: "campaign", time_increment: "1", time_range: JSON.stringify(range) },
  };
}

export function accountDailySpendRequest(accountId: string, range: MetaInsightRange) {
  return {
    path: `/${normalizeMetaAccountPath(accountId)}/insights`,
    fields: ["spend", "date_start", "date_stop"],
    params: { level: "account", time_increment: "1", time_range: JSON.stringify(range) },
  };
}
