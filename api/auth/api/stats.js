const crypto = require('crypto');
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
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, X-API-Key, Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.end(JSON.stringify({ error: 'SUPABASE_URL/KEY not set' }));
  }

  const urlObj = new URL(req.url, 'http://localhost');
  const action = urlObj.searchParams.get('action') || '';

  if (action === 'keys') {
    const h = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' };
    if (req.method === 'GET') {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/api_keys?select=id,name,api_key,created_at,last_used_at&order=id.desc`, { headers: h });
      const items = await r.json();
      return res.end(JSON.stringify({ items: Array.isArray(items) ? items : [] }));
    }
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      const name = String(body?.name || 'Внешний софт').trim().slice(0, 80);
      const api_key = 'rs_live_' + crypto.randomBytes(24).toString('hex');
      const r = await fetch(`${SUPABASE_URL}/rest/v1/api_keys`, {
        method: 'POST',
        headers: { ...h, Prefer: 'return=representation' },
        body: JSON.stringify({ name, api_key }),
      });
      const created = await r.json();
      return res.status(201).end(JSON.stringify({ item: Array.isArray(created) ? created[0] : created }));
    }
    if (req.method === 'DELETE') {
      const id = Number(urlObj.searchParams.get('id') || 0);
      if (!id) return res.status(400).end(JSON.stringify({ error: 'Missing id' }));
      await fetch(`${SUPABASE_URL}/rest/v1/api_keys?id=eq.${id}`, { method: 'DELETE', headers: h });
      return res.end(JSON.stringify({ ok: true }));
    }
    return res.status(405).end(JSON.stringify({ error: 'Method not allowed' }));
  }

  if (action === 'groups') {
    const q = urlObj.searchParams;
    const authHeader = req.headers['authorization'] || '';
    const apiKey = req.headers['x-api-key'] || (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '') || q.get('api_key') || '';
    if (!apiKey) return res.status(401).end(JSON.stringify({ error: 'Invalid or missing API key' }));
    const kr = await fetch(`${SUPABASE_URL}/rest/v1/api_keys?api_key=eq.${encodeURIComponent(apiKey)}&select=id&limit=1`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
    });
    const krows = await kr.json();
    if (!Array.isArray(krows) || !krows.length) return res.status(401).end(JSON.stringify({ error: 'Invalid or missing API key' }));

    const limit = Math.min(1000, Math.max(1, Number(q.get('limit') || 100)));
    const offset = Math.max(0, Number(q.get('offset') || 0));
    const chartOnly = Number(q.get('chart') || 0) === 1;
    const minMembers = Math.max(0, Number(q.get('min_members') || 0));
    const filters = ['select=id,name,members,chart,chart_stage,updated_at'];
    if (chartOnly) filters.push('chart=gt.0');
    if (minMembers > 0) filters.push(`members=gte.${minMembers}`);
    filters.push('order=chart.desc,members.desc', `limit=${limit}`, `offset=${offset}`);

    const r = await fetch(`${SUPABASE_URL}/rest/v1/groups?${filters.join('&')}`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, Prefer: 'count=exact' },
    });
    const cr = r.headers.get('content-range') || '';
    const m = cr.match(/\/(\d+)/);
    const total = m ? Number(m[1]) : 0;
    const items = await r.json();
    return res.end(JSON.stringify({ ok: true, total, limit, offset, items: Array.isArray(items) ? items : [] }));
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
