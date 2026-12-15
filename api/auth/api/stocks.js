const MPSTATS_MP_AUTH = (process.env.MPSTATS_MP_AUTH || '').trim();

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') return res.status(204).end();

  if (!MPSTATS_MP_AUTH) {
    return res.end(JSON.stringify({ ok: false, configured: false, stocks: {} }));
  }

  let rawSkus = [];
  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    if (Array.isArray(body?.skus)) rawSkus = body.skus;
  } else {
    const urlObj = new URL(req.url, 'http://localhost');
    const s = urlObj.searchParams.get('skus') || '';
    if (s) rawSkus = s.split(',');
  }

  const skus = [...new Set(rawSkus.map((s) => String(s).trim()).filter((s) => /^\d+$/.test(s)))].slice(0, 50).map(Number);
  if (!skus.length) {
    return res.end(JSON.stringify({ ok: true, configured: true, stocks: {} }));
  }

  try {
    const r = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/warehouses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `mp_auth=${MPSTATS_MP_AUTH}`,
      },
      body: JSON.stringify({ skus }),
    });

    if (r.status === 401 || r.status === 403) {
      return res.end(JSON.stringify({ ok: false, configured: true, authError: true, status: r.status, stocks: {} }));
    }
    if (!r.ok) {
      return res.end(JSON.stringify({ ok: false, configured: true, status: r.status, stocks: {} }));
    }

    const json = await r.json();
    const data = json?.data || {};
    const stocks = {};
    for (const [skuKey, entry] of Object.entries(data)) {
      const st = entry?.stocks;
      if (!st) continue;
      const fbs = Number(st.fbs || 0);
      const fbo = Array.isArray(st.fbo) ? st.fbo.reduce((sum, item) => sum + Number(item?.count || 0), 0) : 0;
      stocks[String(skuKey)] = fbs + fbo;
    }

    return res.end(JSON.stringify({ ok: true, configured: true, stocks }));
  } catch (e) {
    return res.end(JSON.stringify({ ok: false, configured: true, error: e.message, stocks: {} }));
  }
};
