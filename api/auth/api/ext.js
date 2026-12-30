const { send, sb, cors } = require('../../../lib/api');
const { fetchStocksBySkus, fetchPricesBySkus } = require('../../../lib/mpstats');

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  return body || {};
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  try {
    const urlObj = new URL(req.url, 'http://localhost');
    if (urlObj.pathname.endsWith('/catalog')) {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });
      const body = readBody(req);
      const reqItems = (Array.isArray(body.items) ? body.items : []).slice(0, 40);
      const skus = [...new Set(reqItems.map((x) => String(x.sku || '').trim()).filter((s) => /^\d{5,14}$/.test(s)))];
      const bySku = {};
      if (skus.length) {
        const inList = skus.map((s) => `"${s}"`).join(',');
        const rows = await sb(
          `shops?select=url,sku,grp,members,views,sn,pot,date,title,stock,price&sku=in.(${encodeURIComponent(inList)})&order=pot.desc&limit=500`
        ).catch(() => []);
        for (const r of Array.isArray(rows) ? rows : []) {
          const k = String(r.sku || '');
          if (!bySku[k]) bySku[k] = { stock: null, price: null, shops: [] };
          if (bySku[k].stock === null && r.stock !== null && r.stock !== undefined) bySku[k].stock = r.stock;
          if (bySku[k].price === null && r.price !== null && r.price !== undefined && Number(r.price) > 0) bySku[k].price = Number(r.price);
          bySku[k].shops.push({
            url: r.url,
            grp: r.grp || '',
            members: r.members || 0,
            views: r.views || 0,
            sn: r.sn || 0,
            pot: r.pot || 0,
            date: r.date || 0,
            title: r.title || '',
          });
        }
        const needLive = skus.filter((s) => !bySku[s] || bySku[s].stock === null).slice(0, 15);
        const needPrice = skus.filter((s) => !bySku[s] || bySku[s].price === null).slice(0, 15);
        const [stOut, prOut] = await Promise.all([
          needLive.length ? fetchStocksBySkus(needLive).catch(() => ({ stocks: {} })) : Promise.resolve({ stocks: {} }),
          needPrice.length ? fetchPricesBySkus(needPrice).catch(() => ({ prices: {} })) : Promise.resolve({ prices: {} }),
        ]);
        for (const s of needLive) {
          if (!bySku[s]) bySku[s] = { stock: null, price: null, shops: [] };
          if (stOut?.stocks?.[s] !== undefined) bySku[s].stock = stOut.stocks[s];
        }
        for (const s of needPrice) {
          if (!bySku[s]) bySku[s] = { stock: null, price: null, shops: [] };
          if (prOut?.prices?.[s] !== undefined) bySku[s].price = prOut.prices[s];
        }
      }
      const results = {};
      const titleTasks = [];
      for (const item of reqItems) {
        const key = String(item.key || item.sku || '');
        const s = String(item.sku || '').trim();
        if (s && bySku[s]) {
          results[key] = {
            sku: s,
            stock: bySku[s].stock,
            price: bySku[s].price ?? null,
            shops_count: bySku[s].shops.length,
            shops: bySku[s].shops.slice(0, 25),
          };
        } else if (!s && item.title) {
          titleTasks.push({ key, title: String(item.title) });
        } else {
          results[key] = { sku: s || '', stock: null, price: null, shops_count: 0, shops: [] };
        }
      }

      if (titleTasks.length) {
        const extraSkus = [];
        const extraPriceSkus = [];
        const matchedByKey = {};
        await Promise.all(
          titleTasks.slice(0, 25).map(async ({ key, title }) => {
            const clean = title.replace(/\.\.\.|…/g, '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
            const words = clean.split(' ').filter((w) => w.length >= 3).slice(0, 2);
            const q = words.length ? words.join(' ') : clean.slice(0, 16);
            if (q.length < 4) {
              results[key] = { sku: '', stock: null, price: null, shops_count: 0, shops: [] };
              return;
            }
            const rows = await sb(
              `shops?select=url,sku,grp,members,views,sn,pot,date,title,stock,price&title=ilike.*${encodeURIComponent(q)}*&order=pot.desc&limit=25`
            ).catch(() => []);
            const arr = Array.isArray(rows) ? rows : [];
            const foundSku = (arr.find((r) => /^\d{5,14}$/.test(String(r.sku || ''))) || {}).sku || '';
            const foundStockRow = arr.find((r) => r.stock !== null && r.stock !== undefined);
            const foundStock = foundStockRow ? foundStockRow.stock : null;
            const foundPriceRow = arr.find((r) => r.price !== null && r.price !== undefined && Number(r.price) > 0);
            const foundPrice = foundPriceRow ? Number(foundPriceRow.price) : null;
            if (foundSku && foundStock === null) extraSkus.push(String(foundSku));
            if (foundSku && foundPrice === null) extraPriceSkus.push(String(foundSku));
            matchedByKey[key] = {
              sku: foundSku ? String(foundSku) : '',
              stock: foundStock,
              price: foundPrice,
              shops_count: arr.length,
              shops: arr.map((r) => ({
                url: r.url,
                grp: r.grp || '',
                members: r.members || 0,
                views: r.views || 0,
                sn: r.sn || 0,
                pot: r.pot || 0,
                date: r.date || 0,
                title: r.title || '',
              })),
            };
          })
        );
        const [stOut, prOut] = await Promise.all([
          extraSkus.length ? fetchStocksBySkus(extraSkus.slice(0, 15)).catch(() => ({ stocks: {} })) : Promise.resolve({ stocks: {} }),
          extraPriceSkus.length ? fetchPricesBySkus(extraPriceSkus.slice(0, 15)).catch(() => ({ prices: {} })) : Promise.resolve({ prices: {} }),
        ]);
        for (const entry of Object.values(matchedByKey)) {
          if (entry.sku && entry.stock === null && stOut?.stocks?.[entry.sku] !== undefined) {
            entry.stock = stOut.stocks[entry.sku];
          }
          if (entry.sku && entry.price === null && prOut?.prices?.[entry.sku] !== undefined) {
            entry.price = prOut.prices[entry.sku];
          }
        }
        Object.assign(results, matchedByKey);
      }
      return send(res, 200, { ok: true, results });
    }

    const stockSku = String(urlObj.searchParams.get('sku') || '').trim();
    if (urlObj.pathname.endsWith('/stock') || /^\d{5,14}$/.test(stockSku)) {
      if (!/^\d{5,14}$/.test(stockSku)) {
        return send(res, 400, { ok: false, error: 'Invalid sku' });
      }
      const stOut = await fetchStocksBySkus([stockSku]);
      const val = stOut?.stocks?.[stockSku] !== undefined ? stOut.stocks[stockSku] : null;
      return send(res, 200, {
        ok: !!stOut.ok,
        sku: stockSku,
        stock: val,
        authError: !!stOut.authError,
      });
    }

    const isSync = req.method === 'POST' || urlObj.pathname.endsWith('/sync');

    if (isSync) {
      if (req.method !== 'POST') {
        return send(res, 405, { ok: false, error: 'Method not allowed' });
      }
      const body = readBody(req);
      const items = Array.isArray(body.items) ? body.items : [];
      const acc = body.account || {};
      const uid = 852186094;
      const key = `ext_cabinet_${uid}`;
      const nowSec = Math.floor(Date.now() / 1000);
      const todayMsk = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);

      let prevDays = [];
      try {
        const existing = await sb(`settings?key=eq.${key}&select=value&limit=1`);
        if (Array.isArray(existing) && existing[0]?.value?.days) {
          prevDays = Array.isArray(existing[0].value.days) ? existing[0].value.days : [];
        }
      } catch {}

      let predicted = 0;
      let orders = 0;
      let clicks = 0;
      for (const p of items) {
        predicted += Number(p.predicted || 0);
        orders += Number(p.orders || 0);
        clicks += Number(p.clicks || 0);
      }

      const daysMap = new Map(prevDays.map((d) => [d.day, d]));
      daysMap.set(todayMsk, { day: todayMsk, predicted: Math.round(predicted), orders, clicks });
      const days = [...daysMap.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-60);

      const value = {
        uid,
        ab_vkid: acc.vkid ? String(acc.vkid) : '',
        ab_name: acc.name ? String(acc.name) : '',
        ver: body.ver ? String(body.ver) : '',
        last_sync: nowSec,
        items,
        pads: Array.isArray(body.pads) ? body.pads : [],
        finance: body.finance && typeof body.finance === 'object' ? body.finance : null,
        days,
      };

      await sb('settings?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: { key, value, updated_at: new Date().toISOString() },
      });

      return send(res, 200, { ok: true, count: items.length, last: nowSec });
    }

    const uid = Number(urlObj.searchParams.get('uid') || 852186094);
    const key = `ext_cabinet_${uid}`;
    const rows = await sb(`settings?key=eq.${encodeURIComponent(key)}&select=value&limit=1`);
    const val = Array.isArray(rows) && rows[0]?.value ? rows[0].value : null;

    if (!val) {
      return send(res, 200, { uid, sync: null, items: [], days: [] });
    }

    return send(res, 200, {
      uid,
      sync: {
        ab_name: val.ab_name || '',
        ab_vkid: val.ab_vkid || '',
        last: val.last_sync || 0,
      },
      items: Array.isArray(val.items) ? val.items : [],
      pads: Array.isArray(val.pads) ? val.pads : [],
      finance: val.finance || null,
      days: Array.isArray(val.days) ? val.days : [],
    });
  } catch (e) {
    return send(res, 500, { ok: false, uid: 852186094, sync: null, items: [], days: [], error: e.message });
  }
};
