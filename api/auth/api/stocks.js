const { fetchStocksBySkus } = require('../../../lib/mpstats');

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') return res.status(204).end();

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

  try {
    const out = await fetchStocksBySkus(rawSkus);
    return res.end(JSON.stringify(out));
  } catch (e) {
    return res.end(JSON.stringify({ ok: false, configured: true, error: e.message, stocks: {} }));
  }
};
