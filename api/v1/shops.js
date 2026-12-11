const { send, requireKey, queryShops } = require('../../lib/api');

module.exports = async (req, res) => {
  try {
    if (!(await requireKey(req, res))) return;
    const q = new URL(req.url, 'http://localhost').searchParams;
    const r = await queryShops(q, { perPageDefault: 40, perPageMax: 1000 });
    send(res, 200, { ok: true, total: r.total, page: r.page, per_page: r.per_page, items: r.items });
  } catch (e) {
    send(res, 500, { ok: false, error: e.message });
  }
};
