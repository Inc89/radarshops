const { fetchStocksBySkus, fetchPricesBySkus } = require('../../../lib/mpstats');

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') return res.status(204).end();

  const urlObj = new URL(req.url, 'http://localhost');
  let rawSkus = [];
  let withPrices = urlObj.searchParams.get('with_prices') === '1';
  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    if (Array.isArray(body?.skus)) rawSkus = body.skus;
    if (body?.with_prices) withPrices = true;
  } else {
    const s = urlObj.searchParams.get('skus') || '';
    if (s) rawSkus = s.split(',');
  }

  try {
    const [stOut, prOut] = await Promise.all([
      fetchStocksBySkus(rawSkus),
      withPrices ? fetchPricesBySkus(rawSkus) : Promise.resolve(null),
    ]);
    const out = {
      ok: stOut.ok && (!prOut || prOut.ok),
      configured: stOut.configured,
      authError: stOut.authError || !!prOut?.authError,
      stocks: stOut.stocks || {},
    };
    if (prOut) out.prices = prOut.prices || {};
    return res.end(JSON.stringify(out));
  } catch (e) {
    return res.end(JSON.stringify({ ok: false, configured: true, error: e.message, stocks: {}, prices: {} }));
  }
};
