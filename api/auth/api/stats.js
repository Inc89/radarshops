const fs = require('fs');
const path = require('path');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (SUPABASE_URL && SUPABASE_KEY) {
    try {
      const h = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
      const [shopsAll, groupsAll] = await Promise.all([
        fetch(`${SUPABASE_URL}/rest/v1/shops?select=age_h,grp,chart,last_ts&limit=100000`, { headers: h }).then((r) => r.json()),
        fetch(`${SUPABASE_URL}/rest/v1/groups?select=id,chart&limit=100000`, { headers: h }).then((r) => r.json()),
      ]);
      const shops24 = shopsAll.filter((s) => s.age_h <= 24);
      const lastTs = shopsAll.reduce((m, s) => Math.max(m, s.last_ts || 0), 0) || Math.floor(Date.now() / 1000);
      return res.end(JSON.stringify({
        updated: lastTs,
        chart_stage: '01.11-31.12.26',
        stats: {
          shops_24h: shops24.length,
          authors_24h: new Set(shops24.map((s) => s.grp)).size,
          found_old_24h: 0,
          tracked: shopsAll.filter((s) => s.age_h <= 480).length,
          total: shopsAll.length,
          site: shopsAll.length,
          groups: groupsAll.length,
          chart_groups: groupsAll.filter((g) => g.chart > 0).length,
        },
      }));
    } catch (e) {
      return res.end(JSON.stringify({ error: e.message }));
    }
  }

  return res.end(JSON.stringify({ error: 'SUPABASE_URL/KEY not set' }));
};
