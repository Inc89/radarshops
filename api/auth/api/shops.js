const { send, queryShops, attachAuthors, getUserSession, isAdminSession } = require('../../../lib/api');

module.exports = async (req, res) => {
  try {
    const isAuthed = !!getUserSession(req) || await isAdminSession(req);
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (!isAuthed) {
      const preview = new URLSearchParams({ sort: 'growth_hour', order: 'desc', per_page: '6', offset: '0' });
      const r = await queryShops(preview, { perPageDefault: 6, perPageMax: 6 });
      const items = (r.items || []).slice(0, 6).map((x) => ({ ...x, full_text: '' }));
      const by = await attachAuthors(items);
      const authors = {};
      for (const k of Object.keys(by)) if (by[k].length > 1) authors[k] = by[k].map((a) => [a.name, a.path]);
      return send(res, 200, { items, total: r.total, authors, gated: true });
    }
    const r = await queryShops(q, { perPageDefault: 40, perPageMax: 40 });
    const by = await attachAuthors(r.items);
    const authors = {};
    for (const k of Object.keys(by)) if (by[k].length > 1) authors[k] = by[k].map((a) => [a.name, a.path]);
    send(res, 200, { items: r.items, total: r.total, authors, gated: false });
  } catch (e) {
    send(res, 200, { items: [], total: 0, authors: {}, error: e.message });
  }
};
