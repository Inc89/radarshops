const { send, queryShops } = require('../../../lib/api');

module.exports = async (req, res) => {
  try {
    const q = new URL(req.url, 'http://localhost').searchParams;
    const r = await queryShops(q, { perPageDefault: 40, perPageMax: 40 });
    send(res, 200, { items: r.items, total: r.total, authors: {} });
  } catch (e) {
    send(res, 200, { items: [], total: 0, authors: {}, error: e.message });
  }
};
