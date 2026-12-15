const { send, requireKey, queryShops, attachAuthors, ownerPath, ozonUrl } = require('../../lib/api');
const { fetchStocksBySkus } = require('../../lib/mpstats');

module.exports = async (req, res) => {
  try {
    if (!(await requireKey(req, res))) return;
    const q = new URL(req.url, 'http://localhost').searchParams;
    const r = await queryShops(q, { perPageDefault: 40, perPageMax: 1000 });
    const withAuthors = q.get('authors') !== '0';
    const wantStocks = !r.stock_filtered && q.get('stocks') !== '0' && (q.get('stocks') === '1' || r.items.length <= 100);

    const [by, stockRes] = await Promise.all([
      withAuthors ? attachAuthors(r.items) : Promise.resolve({}),
      wantStocks ? fetchStocksBySkus(r.items.map((x) => x.sku)) : Promise.resolve({ stocks: {} }),
    ]);
    const stocksMap = stockRes?.stocks || {};

    const items = r.items.map((x) => {
      const group = ownerPath(x.url);
      const skuKey = String(x.sku || '');
      const stockVal = x.stock !== undefined ? x.stock : (stocksMap[skuKey] !== undefined ? stocksMap[skuKey] : null);
      const out = Object.assign({}, x, {
        stock: stockVal,
        post_url: 'https://vk.com/' + x.url,
        group_url: group ? 'https://vk.com/' + group : null,
        ozon_url: ozonUrl(x),
        thumb_url: x.img || null,
      });
      if (withAuthors) {
        out.authors = (by[x.akey] || []).map((a) => ({
          name: a.name,
          group_url: 'https://vk.com/' + a.path,
          members: a.members,
          post_url: 'https://vk.com/' + a.post,
        }));
      }
      return out;
    });
    send(res, 200, { ok: true, total: r.total, page: r.page, per_page: r.per_page, items });
  } catch (e) {
    send(res, 500, { ok: false, error: e.message });
  }
};
