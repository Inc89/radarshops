const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

async function sbFetch(path, options = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.status(500).end(JSON.stringify({ error: 'Supabase not configured' }));
  }

  if (req.method === 'GET') {
    const r = await sbFetch('api_keys?select=id,name,api_key,created_at,last_used_at&order=id.desc');
    const items = await r.json();
    return res.end(JSON.stringify({ items: Array.isArray(items) ? items : [] }));
  }

  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const name = String(body?.name || 'Внешний софт').trim().slice(0, 80);
    const api_key = 'rs_live_' + crypto.randomBytes(24).toString('hex');

    const r = await sbFetch('api_keys', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ name, api_key }),
    });
    const created = await r.json();
    return res.status(201).end(JSON.stringify({ item: Array.isArray(created) ? created[0] : created }));
  }

  if (req.method === 'DELETE') {
    const urlObj = new URL(req.url, 'http://localhost');
    const id = Number(urlObj.searchParams.get('id') || 0);
    if (!id) return res.status(400).end(JSON.stringify({ error: 'Missing id' }));

    await sbFetch(`api_keys?id=eq.${id}`, { method: 'DELETE' });
    return res.end(JSON.stringify({ ok: true }));
  }

  return res.status(405).end(JSON.stringify({ error: 'Method not allowed' }));
};
