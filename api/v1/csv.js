const { send, requireKey, queryShops, shopsCsv, sendCsv } = require('../../lib/api');

module.exports = async (req, res) => {
  try {
    if (!(await requireKey(req, res))) return;
    const q = new URL(req.url, 'http://localhost').searchParams;
    const r = await queryShops(q, { perPageDefault: 40, perPageMax: 1000 });
    sendCsv(res, shopsCsv(r.items), 'radarshops.csv');
  } catch (e) {
    send(res, 500, { ok: false, error: e.message });
  }
};
