const { send, requireKey } = require('../../lib/api');
const { fetchStocksBySkus } = require('../../lib/mpstats');

module.exports = async (req, res) => {
  try {
    if (!(await requireKey(req, res))) return;
    let rawSkus = [];
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      if (Array.isArray(body?.skus)) rawSkus = body.skus;
    } else {
      const s = new URL(req.url, 'http://localhost').searchParams.get('skus') || '';
      if (s) rawSkus = s.split(',');
    }
    const out = await fetchStocksBySkus(rawSkus);
    send(res, 200, out);
  } catch (e) {
    send(res, 500, { ok: false, error: e.message, stocks: {} });
  }
};
