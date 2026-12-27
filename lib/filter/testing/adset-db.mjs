// In-memory boundary for the production persistence functions; never loads PrismaClient.
export function adSetDb() {
  const sets = new Map(), ads = new Map(), metrics = new Map(), coverages = new Map();
  const copy = value => structuredClone(value);
  function model(rows, identity, defaults = {}) {
    return {
      async findUnique({ where }) { return copy([...rows.values()].find(row => row[identity] === where[identity]) ?? null); },
      async findMany() { return copy([...rows.values()]); },
      async upsert({ where, create, update }) {
        const key = where[identity];
        const old = rows.get(key);
        const stored = old ? { ...old, ...copy(update) } : { id: rows.size + 1, ...copy(defaults), ...copy(create) };
        rows.set(key, stored); return copy(stored);
      },
      async updateMany({ where, data }) {
        let count = 0;
        for (const row of rows.values()) if (where.id.in.includes(row.id) && (!row.historySyncedThrough || row.historySyncedThrough < data.historySyncedThrough)) {
          Object.assign(row, copy(data)); count++;
        }
        return { count };
      },
    };
  }
  const compound = (rows, field, keyOf) => ({
    async upsert({ where, create, update }) {
      const key = keyOf(where[field]), old = rows.get(key);
      const stored = old ? { ...old, ...copy(update) } : { id: rows.size + 1, ...copy(create) };
      rows.set(key, stored); return copy(stored);
    },
  });
  const db = {
    adSet: model(sets, "metaAdSetId", { historySyncedThrough: null }),
    ad: model(ads, "metaAdId"),
    adSetDailyMetric: compound(metrics, "adSetId_date", v => `${v.adSetId}:${v.date.toISOString().slice(0,10)}`),
    adSetInsightCoverage: compound(coverages, "adSetId_since_until", v => `${v.adSetId}:${v.since.toISOString().slice(0,10)}:${v.until.toISOString().slice(0,10)}`),
  };
  async function transaction(work) {
    const maps = [sets, ads, metrics, coverages], before = maps.map(m => copy([...m]));
    try { return await work(db); }
    catch (error) { maps.forEach((m, i) => { m.clear(); before[i].forEach(([k,v]) => m.set(k,v)); }); throw error; }
  }
  return { db, sets, ads, metrics, coverages, transaction };
}
