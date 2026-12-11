const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

async function countRows(query) {
  const h = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    Prefer: 'count=exact',
  };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${query}&limit=1`, { headers: h });
  const cr = res.headers.get('content-range') || '';
  const m = cr.match(/\/(\d+)/);
  return m ? Number(m[1]) : 0;
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.end(JSON.stringify({ error: 'SUPABASE_URL/KEY not set' }));
  }

  try {
    const h = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
    const [groups, chartGroups, total, tracked, shops24, latest] = await Promise.all([
      countRows('groups?select=id'),
      countRows('groups?select=id&chart=gt.0'),
      countRows('shops?select=url'),
      countRows('shops?select=url&age_h=lte.480'),
      countRows('shops?select=url&age_h=lte.24'),
      fetch(`${SUPABASE_URL}/rest/v1/shops?select=last_ts&order=last_ts.desc&limit=1`, { headers: h }).then((r) => r.json()),
    ]);

    const updated = latest?.[0]?.last_ts || Math.floor(Date.now() / 1000);
    return res.end(JSON.stringify({
      updated,
      chart_stage: '01.11-31.12.26',
      stats: {
        shops_24h: shops24,
        authors_24h: shops24,
        found_old_24h: 0,
        tracked,
        total,
        site: total,
        groups,
        chart_groups: chartGroups,
      },
    }));
  } catch (e) {
    return res.end(JSON.stringify({ error: e.message }));
  }
};
