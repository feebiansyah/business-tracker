import assert from "node:assert/strict";
import test from "node:test";
import * as requests from "./campaign-requests.ts";
const { adSetsRequest, campaignsRequest, campaignInsightsRequest } = requests;

test("campaign metadata request uses the normalized account edge and narrow fields", () => {
  assert.deepEqual(campaignsRequest("act_123"), {
    path: "/act_123/campaigns",
    fields: ["id", "name", "status", "effective_status", "start_time", "daily_budget", "lifetime_budget"],
  });
});

test("ad-set metadata request stays account-level", () => {
  assert.deepEqual(adSetsRequest("123"), {
    path: "/act_123/adsets",
    fields: ["id", "campaign_id", "name", "status", "effective_status", "daily_budget", "lifetime_budget", "start_time", "end_time", "created_time", "updated_time"],
  });
});

test("hierarchy requests fetch all Ads once per account and daily Ad Set insights", () => {
  assert.equal(typeof requests.adsRequest, "function");
  assert.deepEqual(requests.adsRequest("act_123"), {
    path: "/act_123/ads",
    fields: ["id", "campaign_id", "adset_id", "name", "status", "effective_status", "created_time", "updated_time"],
  });
  assert.deepEqual(requests.adSetInsightsRequest("123", { since: "2026-12-01", until: "2026-12-27" }), {
    path: "/act_123/insights",
    fields: ["campaign_id", "adset_id", "spend", "inline_link_clicks", "cost_per_inline_link_click", "date_start", "date_stop"],
    params: { level: "adset", time_increment: "1", time_range: '{"since":"2026-12-01","until":"2026-12-27"}' },
  });
});

test("insight request is daily and account-level for one bounded range", () => {
  assert.deepEqual(campaignInsightsRequest("123", { since: "2026-08-01", until: "2026-08-31" }), {
    path: "/act_123/insights",
    fields: ["campaign_id", "campaign_name", "spend", "inline_link_clicks", "cost_per_inline_link_click", "date_start", "date_stop"],
    params: { level: "campaign", time_increment: "1", time_range: '{"since":"2026-08-01","until":"2026-08-31"}' },
  });
});
