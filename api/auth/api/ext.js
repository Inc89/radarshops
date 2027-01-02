const { send, sb, cors, getUserSession, isAdminSession } = require('../../../lib/api');

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  return body || {};
}

module.exports = async (req, res) => {
  cors(res, req);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  try {
    const urlObj = new URL(req.url, 'http://localhost');

    if (urlObj.pathname.endsWith('/adb-session')) {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });
      if (!(await isAdminSession(req))) {
        return send(res, 401, { ok: false, error: 'Нужен вход администратора на сайте' });
      }
      const body = readBody(req);
      const cookie = String(body.cookie || '').trim();
      if (!cookie || cookie.length < 15) {
        return send(res, 400, { ok: false, error: 'Empty cookie' });
      }
      const rows = await sb('settings?key=eq.adblogger_session&select=value&limit=1').catch(() => []);
      const prev = (Array.isArray(rows) && rows[0]?.value && typeof rows[0].value === 'object') ? rows[0].value : {};
      const nextVal = {
        ...prev,
        cookie,
        pad_id: body.padId ? String(body.padId).replace(/\D/g, '') : (prev.pad_id || ''),
        account_name: body.accountName ? String(body.accountName).slice(0, 120) : (prev.account_name || ''),
        status: 'ok',
        last_error: '',
        updated_at: new Date().toISOString(),
      };
      await sb('settings?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: { key: 'adblogger_session', value: nextVal, updated_at: new Date().toISOString() },
      });
      return send(res, 200, { ok: true, status: 'ok' });
    }

    if (urlObj.pathname.endsWith('/stock-save')) {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });
      const body = readBody(req);
      const rawMap = body.results && typeof body.results === 'object' ? body.results : {};
      const entries = Object.values(rawMap).slice(0, 60);
      const nowSec = Math.floor(Date.now() / 1000);
      let updated = 0;
      await Promise.all(
        entries.map(async (it) => {
          const sku = String(it?.sku || '').replace(/\D/g, '');
          if (!/^\d{5,14}$/.test(sku)) return;
          const patch = { stock_updated_at: nowSec };
          if (it.stock !== null && it.stock !== undefined && Number.isFinite(Number(it.stock))) {
            patch.stock = Math.max(0, Math.round(Number(it.stock)));
          }
          if (it.price !== null && it.price !== undefined && Number(it.price) > 0) {
            patch.price = Math.round(Number(it.price));
          }
          const oldP = Number(it.oldPrice ?? it.old_price ?? 0);
          if (Number.isFinite(oldP) && oldP > (patch.price || 0)) {
            patch.old_price = Math.round(oldP);
          }
          if (patch.stock === undefined && patch.price === undefined) return;
          await sb(`shops?or=(sku.eq.${encodeURIComponent(sku)},akey.eq.${encodeURIComponent(sku)})`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: patch,
          }).then(() => { updated++; }).catch(() => {});
        })
      );
      return send(res, 200, { ok: true, updated });
    }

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
        Object.assign(results, matchedByKey);
      }
      return send(res, 200, { ok: true, results });
    }

    if (urlObj.pathname.endsWith('/stock') && urlObj.searchParams.get('stale') === '1') {
      const nowSec = Math.floor(Date.now() / 1000);
      const staleBefore = nowSec - 4 * 3600;
      const since72h = nowSec - 72 * 3600;
      const rows = await sb(
        `shops?select=sku,akey,stock,stock_updated_at&date=gte.${since72h}&or=(stock.is.null,stock.eq.700,stock_updated_at.is.null,stock_updated_at.lt.${staleBefore})&order=pot.desc&limit=120`
      ).catch(() => []);
      const seen = new Set();
      const skus = [];
      for (const r of Array.isArray(rows) ? rows : []) {
        const s = String(r.sku || r.akey || '').replace(/\D/g, '');
        if (/^\d{5,14}$/.test(s) && !seen.has(s)) {
          seen.add(s);
          skus.push(s);
          if (skus.length >= 20) break;
        }
      }
      return send(res, 200, { ok: true, skus });
    }

    const stockSku = String(urlObj.searchParams.get('sku') || '').trim();
    if (urlObj.pathname.endsWith('/stock') || /^\d{5,14}$/.test(stockSku)) {
      if (!/^\d{5,14}$/.test(stockSku)) {
        return send(res, 400, { ok: false, error: 'Invalid sku' });
      }
      const rows = await sb(`shops?select=stock&sku=eq.${encodeURIComponent(stockSku)}&stock=not.is.null&limit=1`).catch(() => []);
      const val = Array.isArray(rows) && rows[0] && rows[0].stock !== undefined ? Number(rows[0].stock) : null;
      return send(res, 200, { ok: true, sku: stockSku, stock: val, authError: false });
    }

    const isSync = req.method === 'POST' || urlObj.pathname.endsWith('/sync');

    if (isSync) {
      if (req.method !== 'POST') {
        return send(res, 405, { ok: false, error: 'Method not allowed' });
      }
      const user = getUserSession(req);
      const body = readBody(req);
      const items = Array.isArray(body.items) ? body.items : [];
      const acc = body.account || {};
      const uid = String(acc.vkid || (user && user.uid) || '852186094').replace(/\D/g, '') || '852186094';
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

    const user = getUserSession(req);
    const isAdmin = await isAdminSession(req);
    if (!user && !isAdmin) {
      return send(res, 401, { ok: false, need_auth: true, uid: null, sync: null, items: [], days: [] });
    }
    const uid = String((user && user.uid) || urlObj.searchParams.get('uid') || 852186094).replace(/\D/g, '') || '852186094';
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
