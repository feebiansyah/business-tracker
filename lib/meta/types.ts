export type MetaBusiness = { id: string; name: string };

export type MetaAdAccount = {
  id: string;
  account_id?: string;
  name: string;
  account_status?: number;
};

export type MetaCampaign = {
  id: string;
  name: string;
  status?: string;
  effective_status?: string;
  start_time?: string;
  daily_budget?: string;
  lifetime_budget?: string;
};

export type MetaAdSet = {
  id: string;
  campaign_id: string;
  name: string;
  status?: string;
  effective_status?: string;
  daily_budget?: string;
  lifetime_budget?: string;
  start_time?: string;
  end_time?: string;
  created_time?: string;
  updated_time?: string;
};

export type MetaAd = {
  id: string;
  campaign_id: string;
  adset_id: string;
  name: string;
  status?: string;
  effective_status?: string;
  created_time?: string;
  updated_time?: string;
};

export type MetaAdSetInsight = Omit<MetaCampaignInsight, "campaign_name" | "spend" | "inline_link_clicks" | "cost_per_inline_link_click"> & {
  adset_id: string;
  spend?: string | null;
  inline_link_clicks?: string | null;
  cost_per_inline_link_click?: string | null;
};

export type MetaInsightRange = { since: string; until: string };

export type MetaCampaignInsight = {
  campaign_id: string;
  campaign_name?: string;
  spend?: string;
  inline_link_clicks?: string;
  cost_per_inline_link_click?: string;
  date_start: string;
  date_stop: string;
};

export type MetaAccountDailySpend = { spend?: string; date_start: string; date_stop: string };

export type MetaSyncSummary = {
  metaAccountsFromApi: number;
  uniqueMetaAccounts: number;
  metaAccountsCreated: number;
  metaAccountsUpdated: number;
  metaAccountsExisting: number;
};

export type MetaBusinessMappingSummary = {
  businessesProcessed: number;
  metaAccountsFound: number;
  metaAccountsMapped: number;
  metaAccountsWithMultipleBusinesses: number;
  businessesRemaining: number;
  completed: boolean;
};
