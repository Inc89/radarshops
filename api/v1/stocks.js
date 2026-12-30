const { send, requireKey, sb } = require('../../lib/api');

module.exports = async (req, res) => {
  try {
    if (!(await requireKey(req, res))) return;
    const urlObj = new URL(req.url, 'http://localhost');
    let rawSkus = [];
    const withPrices = urlObj.searchParams.get('with_prices') === '1' || !!req.body?.with_prices;
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      if (Array.isArray(body?.skus)) rawSkus = body.skus;
    } else {
      const s = urlObj.searchParams.get('skus') || '';
      if (s) rawSkus = s.split(',');
    }
    const skus = [...new Set(rawSkus.map((s) => String(s).replace(/\D/g, '')).filter((s) => /^\d{5,14}$/.test(s)))].slice(0, 100);
    const stocks = {};
    const prices = {};
    if (skus.length) {
      const inList = skus.map((s) => `"${s}"`).join(',');
      const rows = await sb(`shops?select=sku,stock,price&sku=in.(${encodeURIComponent(inList)})&limit=500`).catch(() => []);
      for (const r of Array.isArray(rows) ? rows : []) {
        const k = String(r.sku || '');
        if (!k) continue;
        if (stocks[k] === undefined && r.stock !== null && r.stock !== undefined) stocks[k] = Number(r.stock);
        if (withPrices && prices[k] === undefined && r.price && Number(r.price) > 0) prices[k] = Number(r.price);
      }
    }
    const out = { ok: true, configured: true, authError: false, stocks };
    if (withPrices) out.prices = prices;
    send(res, 200, out);
  } catch (e) {
    send(res, 500, { ok: false, error: e.message, stocks: {}, prices: {} });
  }
};
