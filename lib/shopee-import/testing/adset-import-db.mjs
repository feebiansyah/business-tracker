import { Decimal, day, loadTs } from "../../filter/sync-baseline.test.mjs";

export function importFixture() {
  const sets = [{ id: 11, metaAdSetId: "m11", name: "SETA", campaignId: 41, accountId: 7 }, { id: 12, metaAdSetId: "m12", name: "SETB", campaignId: 41, accountId: 7 }, { id: 21, metaAdSetId: "m21", name: "OTHER", campaignId: 42, accountId: 8 }];
  const campaigns = [{ id: 41, accountId: 7 }, { id: 42, accountId: 8 }, { id: 43, accountId: 7 }];
  const state = { metrics: new Map(), parents: new Map(), commissions: [], clicks: [], coverage: new Set(), attributions: [] };
  const events = []; let fail = "";
  const key = (id, date) => `${id}:${date instanceof Date ? date.toISOString().slice(0, 10) : date}`;
  const db = {
    shopeeAccount: { findUnique: async ({ where }) => [7, 8].includes(where.id) ? { id: where.id } : null },
    adSet: { findMany: async ({ where }) => { events.push("sets"); return sets.filter(s => s.accountId === where.campaign.metaAccount.shopeeAccountId && (!where.id || where.id.in.includes(s.id))); } },
    campaignDailyMetric: { findMany: async ({ where }) => {
      events.push("legacy"); const metric = Object.hasOwn(where, "commission") ? "commission" : "shopeeClicks", source = metric + "Source";
      return [...state.parents.values()].filter(row => campaigns.find(c => c.id === row.campaignId)?.accountId === where.campaign.metaAccount.shopeeAccountId && row.date >= where.date.gte && row.date <= where.date.lte && row[metric] != null && (where[source] === "ADSET_ROLLUP" ? row[source] === "ADSET_ROLLUP" : row[source] !== "ADSET_ROLLUP"));
    } },
    adSetDailyMetric: { findMany: async ({ where }) => {
      const metric = Object.hasOwn(where, "commission") ? "commission" : "shopeeClicks";
      return [...state.metrics.values()].filter(row => sets.find(s => s.id === row.adSetId)?.accountId === where.adSet.campaign.metaAccount.shopeeAccountId && row.date >= where.date.gte && row.date <= where.date.lte && row[metric] != null);
    } },
    shopeeAdSetAttribution: {
      findMany: async ({ where }) => state.attributions.filter(row => row.metric === where.metric && row.date >= where.date.gte && row.date <= where.date.lte && (where.shopeeAccountId === undefined || row.shopeeAccountId === where.shopeeAccountId) && (!where.adSetId || where.adSetId.in.includes(row.adSetId))),
      createMany: async ({ data }) => {
        events.push("attribution-write");
        for (const row of data) {
          if (state.attributions.some(old => old.metric === row.metric && +old.date === +row.date && (old.adSetId === row.adSetId || old.shopeeAccountId === row.shopeeAccountId && old.tagHash === row.tagHash))) throw Object.assign(Error("duplicate attribution"), { code: "P2002" });
          state.attributions.push(row);
        }
        return { count: data.length };
      },
    },
    clickaduCampaignConfig: { findMany: async () => [] }, adsterraCampaignConfig: { findMany: async () => [] },
    shopeeCommissionImport: { create: async ({ data }) => { events.push("commission-history"); if (fail === "history") throw Error("history fail"); const row = { ...data, id: state.commissions.length + 1, createdAt: day("2026-12-28") }; state.commissions.push(row); return row; } },
    shopeeClickImport: { create: async ({ data }) => { events.push("click-history"); const row = { ...data, id: state.clicks.length + 1, createdAt: day("2026-12-28") }; state.clicks.push(row); return row; } },
    shopeeCommissionImportUnmatched: { createMany: async () => ({ count: 1 }) }, shopeeClickImportUnmatched: { createMany: async () => ({ count: 1 }) },
    shopeeCommissionCoverage: { createMany: async ({ data }) => { for (const row of data) state.coverage.add(key(row.campaignId, row.date)); return { count: data.length }; } },
    $queryRaw: async (query, ...params) => {
      if (Array.isArray(query)) { events.push(query.join("").includes("MetaAccount") ? "lock-wl" : "lock-account"); return [7, 8].includes(params[0]) ? [{ id: params[0] }] : []; }
      events.push("rollup"); const metric = query.sql.includes("SUM(m.`commission`)") ? "commission" : "shopeeClicks";
      const accountId = query.values[0], result = [];
      for (let i = 1; i < query.values.length; i += 2) {
        const [campaignId, date] = query.values.slice(i, i + 2);
        const ids = sets.filter(s => s.accountId === accountId && s.campaignId === campaignId).map(s => s.id);
        const rows = [...state.metrics.values()].filter(row => ids.includes(row.adSetId) && +row.date === +date && row[metric] != null);
        if (rows.length) result.push({ campaignId, date, value: metric === "commission" ? rows.reduce((sum, row) => sum.plus(row.commission), new Decimal(0)) : rows.reduce((sum, row) => sum + row.shopeeClicks, 0) });
      }
      return result;
    },
    $executeRaw: async query => {
      const parent = query.sql.includes("INSERT INTO `CampaignDailyMetric`"), metric = query.sql.includes("`commission`") ? "commission" : "shopeeClicks";
      events.push(parent ? "parent-write" : "set-write"); if (parent && fail === "parent") throw Error("parent fail");
      const width = parent ? 4 : 3;
      for (let i = 0; i < query.values.length; i += width) {
        const [id, date, value, source] = query.values.slice(i, i + width), map = parent ? state.parents : state.metrics;
        const old = map.get(key(id, date)) ?? { [parent ? "campaignId" : "adSetId"]: id, date, spend: null, commission: null, shopeeClicks: null };
        map.set(key(id, date), { ...old, [metric]: value, ...(parent ? { [metric + "Source"]: source } : {}) });
      }
      return query.values.length / width;
    },
  };
  const withTransaction = async work => {
    events.push("tx"); const before = { metrics: new Map(state.metrics), parents: new Map(state.parents), commissions: [...state.commissions], clicks: [...state.clicks], coverage: new Set(state.coverage), attributions: [...state.attributions] };
    try { return await work(db); } catch (e) { Object.assign(state, before); throw e; }
  };
  return { sets, campaigns, state, events, db, deps: { withTransaction }, setFail: value => { fail = value; }, api: loadTs("lib/shopee-import/adset-import.ts") };
}
export const commissionCsv = rows => new TextEncoder().encode("Waktu Pemesanan,Tag_link1,Komisi Bersih Affiliate (Rp)\n" + rows.map(([date, tag, value]) => `${date} 10:00:00,${tag},${value}`).join("\n"));
export const clickCsv = tags => new TextEncoder().encode("Klik ID,Waktu Klik,Wilayah Klik,Tag_link,Perujuk\n" + tags.map((tag, i) => `${i + 1},2026-12-01 10:00:00,ID,${tag}-META---,x`).join("\n"));
