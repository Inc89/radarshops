const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.end(JSON.stringify({ items: [], total: 0, authors: {} }));
  }

  const urlObj = new URL(req.url, 'http://localhost');
  const q = urlObj.searchParams;
  const age = Number(q.get('age') || 0);
  const mem = Number(q.get('mem') || 0);
  const hot = Number(q.get('hot') || 0);
  const viral = Number(q.get('viral') || 0);
  const chart = Number(q.get('chart') || 0);
  const search = String(q.get('q') || '').trim();
  const sort = String(q.get('sort') || 'p');
  const page = Math.max(1, Number(q.get('page') || 1));
  const perPage = 40;
  const offset = (page - 1) * perPage;

  const filters = ['select=*'];
  if (age > 0) filters.push(`age_h=lte.${age * 24}`);
  if (mem > 0) filters.push(`members=gt.0`, `members=lte.${mem}`);
  if (mem < 0) filters.push(`members=gte.${Math.abs(mem)}`);
  if (hot) filters.push('hot=eq.1');
  if (viral) filters.push('viral=gte.10');
  if (chart) filters.push('chart=gt.0');
  if (search) {
    const enc = encodeURIComponent(`*${search}*`);
    filters.push(`or=(title.ilike.${enc},head.ilike.${enc},grp.ilike.${enc},akey.ilike.${enc})`);
  }

  const orderMap = {
    p: 'pot.desc',
    s: 'sn.desc',
    v: 'views.desc',
    x: 'viral.desc',
    d: 'sd.desc',
    l: 'likes.desc',
    a: 'age_h.asc',
  };
  filters.push(`order=${orderMap[sort] || 'pot.desc'}`);
  filters.push(`limit=${perPage}`);
  filters.push(`offset=${offset}`);

  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/shops?${filters.join('&')}`, {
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
    return res.end(JSON.stringify({ items: Array.isArray(items) ? items : [], total, authors: {} }));
  } catch (e) {
    return res.end(JSON.stringify({ items: [], total: 0, authors: {}, error: e.message }));
  }
};
