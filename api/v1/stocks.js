const { send, requireKey } = require('../../lib/api');
const { fetchStocksBySkus, fetchPricesBySkus } = require('../../lib/mpstats');

module.exports = async (req, res) => {
  try {
    if (!(await requireKey(req, res))) return;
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
    send(res, 200, out);
  } catch (e) {
    send(res, 500, { ok: false, error: e.message, stocks: {}, prices: {} });
  }
};
