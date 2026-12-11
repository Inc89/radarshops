const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

async function verifyKey(apiKey) {
  if (!apiKey) return null;
  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/api_keys?api_key=eq.${encodeURIComponent(apiKey)}&select=id,name&limit=1`,
    {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
      },
    }
  );
  const rows = await r.json();
  if (!Array.isArray(rows) || !rows.length) return null;

  fetch(`${SUPABASE_URL}/rest/v1/api_keys?id=eq.${rows[0].id}`, {
    method: 'PATCH',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ last_used_at: new Date().toISOString() }),
  }).catch(() => {});

  return rows[0];
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, X-API-Key, Content-Type');

  if (req.method === 'OPTIONS') return res.status(204).end();

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.status(500).end(JSON.stringify({ error: 'Supabase not configured' }));
  }

  const urlObj = new URL(req.url, 'http://localhost');
  const q = urlObj.searchParams;
  const authHeader = req.headers['authorization'] || '';
  const apiKey =
    req.headers['x-api-key'] ||
    (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '') ||
    q.get('api_key') ||
    '';

  const keyRow = await verifyKey(apiKey);
  if (!keyRow) {
    return res.status(401).end(JSON.stringify({ error: 'Invalid or missing API key' }));
  }

  const limit = Math.min(1000, Math.max(1, Number(q.get('limit') || 100)));
  const offset = Math.max(0, Number(q.get('offset') || 0));
  const chartOnly = Number(q.get('chart') || 0) === 1;
  const minMembers = Math.max(0, Number(q.get('min_members') || 0));

  const filters = ['select=id,name,members,chart,chart_stage,updated_at'];
  if (chartOnly) filters.push('chart=gt.0');
  if (minMembers > 0) filters.push(`members=gte.${minMembers}`);
  filters.push('order=chart.desc,members.desc');
  filters.push(`limit=${limit}`);
  filters.push(`offset=${offset}`);

  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/groups?${filters.join('&')}`, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Prefer: 'count=exact',
      },
    });
    const cr = r.headers.get('content-range') || '';
    const m = cr.match(/\/(\d+)/);
    const total = m ? Number(m[1]) : 0;
    const items = await r.json();

    return res.end(
      JSON.stringify({
        ok: true,
        total,
        limit,
        offset,
        items: Array.isArray(items) ? items : [],
      })
    );
  } catch (e) {
    return res.status(500).end(JSON.stringify({ error: e.message }));
  }
};
