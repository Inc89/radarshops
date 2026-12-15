const { send, queryShops, attachAuthors } = require('../../../lib/api');

module.exports = async (req, res) => {
  try {
    const q = new URL(req.url, 'http://localhost').searchParams;
    const r = await queryShops(q, { perPageDefault: 40, perPageMax: 40 });
    const by = await attachAuthors(r.items);
    const authors = {};
    for (const k of Object.keys(by)) if (by[k].length > 1) authors[k] = by[k].map((a) => [a.name, a.path]);
    send(res, 200, {
      items: r.items,
      total: r.total,
      authors,
      next_offset: r.next_offset,
      has_more: r.has_more,
      stock_filtered: !!r.stock_filtered,
    });
  } catch (e) {
    send(res, 200, { items: [], total: 0, authors: {}, error: e.message });
  }
};
