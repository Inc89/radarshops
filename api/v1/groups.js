const { send, requireKey, queryGroups } = require('../../lib/api');

module.exports = async (req, res) => {
  try {
    if (!(await requireKey(req, res))) return;
    const q = new URL(req.url, 'http://localhost').searchParams;
    const r = await queryGroups(q);
    send(res, 200, { ok: true, total: r.total, limit: r.limit, offset: r.offset, items: r.items });
  } catch (e) {
    send(res, 500, { ok: false, error: e.message });
  }
};
