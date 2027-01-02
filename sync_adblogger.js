const crypto = require('crypto');
const sb = require('./lib/supabase');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function skuOfUrl(u) {
  const m = /ozon\.ru\/product\/(?:[^/?#]*-)?(\d{5,20})(?:[/?#]|$)/i.exec(String(u || ''));
  return m ? m[1] : '';
}

function price100Of(obj, wantBase = false) {
  if (!obj || typeof obj !== 'object') return 0;
  const pr = obj.price;
  if (pr && typeof pr === 'object') {
    if (wantBase && pr.base100 > 0) return Number(pr.base100);
    if (!wantBase && pr.discount100 > 0) return Number(pr.discount100);
    if (pr.base100 > 0) return Number(pr.base100);
  }
  if (!wantBase) {
    if (obj.discountPrice100 > 0) return Number(obj.discountPrice100);
    if (obj.discount100 > 0) return Number(obj.discount100);
    if (obj.salePrice100 > 0) return Number(obj.salePrice100);
  }
  if (obj.base100 > 0) return Number(obj.base100);
  if (obj.price100 > 0) return Number(obj.price100);
  return 0;
}

function extractPrices(g, fallbackObj, detRoot) {
  let disc100 = price100Of(fallbackObj, false) || price100Of(g, false) || price100Of(detRoot, false);
  const hasExplicitDisc = Boolean(
    (fallbackObj && fallbackObj.price && typeof fallbackObj.price === 'object' && fallbackObj.price.discount100 > 0)
    || (g && g.price && typeof g.price === 'object' && g.price.discount100 > 0)
    || (g && (g.discountPrice100 > 0 || g.discount100 > 0 || g.salePrice100 > 0))
  );
  if (!hasExplicitDisc) {
    const altDisc = price100Of(g, false) || price100Of(fallbackObj, false);
    if (altDisc > 0 && (!disc100 || altDisc < disc100)) disc100 = altDisc;
  }
  const base100 = Math.max(
    price100Of(fallbackObj, true),
    price100Of(g, true),
    price100Of(detRoot, true)
  );
  let price = disc100 > 0 ? Math.round(disc100 / 100) : null;
  if (!price) {
    const plain = (g && typeof g.price === 'number' ? g.price : 0) || (fallbackObj && typeof fallbackObj.price === 'number' ? fallbackObj.price : 0);
    if (plain > 0) price = plain > 50000 ? Math.round(plain / 100) : Math.round(plain);
  }
  const baseRub = base100 > 0 ? Math.round(base100 / 100) : 0;
  const oldPrice = price && baseRub > price ? baseRub : null;
  return { price, oldPrice };
}

async function adbReq(method, path, cookie, body) {
  const r = await fetch(`https://adblogger.vk.ru${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://adblogger.vk.ru',
      Referer: 'https://adblogger.vk.ru/app/ad-products/catalog',
      Cookie: cookie,
      'X-Request-Id': Math.random().toString(36).slice(2, 11),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  let data = null;
  try { data = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, data };
}

async function loadSession() {
  const rows = await sb.sbFetch('settings?key=eq.adblogger_session&select=value&limit=1').catch(() => []);
  const val = (Array.isArray(rows) && rows[0]?.value && typeof rows[0].value === 'object') ? rows[0].value : {};
  return {
    raw: val,
    cookie: String(val.cookie || process.env.ADBLOGGER_COOKIE || '').trim(),
  };
}

async function saveSessionMeta(raw, patch) {
  try {
    const nextVal = { ...raw, ...patch };
    await sb.sbFetch('settings?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ key: 'adblogger_session', value: nextVal, updated_at: new Date().toISOString() }),
    });
  } catch (e) {
    console.error('Ошибка записи adblogger_session:', e.message);
  }
}

async function fetchActivePads(cookie) {
  const r = await adbReq('POST', '/api/v1/author/soco/pad', cookie, { limit: 50, offset: 0 });
  if (r.status === 401 || r.status === 403) return { authError: true, status: r.status, pads: [] };
  if (!r.ok) return { authError: false, status: r.status, pads: [] };
  const items = (r.data && (r.data.items || r.data.pads)) || [];
  const active = items.filter((p) => p && p.id && !p.isMonetizerBlocked);
  return { authError: false, status: 200, pads: active.length ? active : items.filter((p) => p && p.id) };
}

async function lookupSku(sku, padIds, cookie) {
  for (const padId of padIds.slice(0, 2)) {
    const sr = await adbReq('POST', '/api/v1/author/offer/search_v3', cookie, {
      pagination: { limit: 50, offset: 0 },
      filter: { padID: Number(padId), offerName: sku },
      sort: { asc: false, value: 'SortSoCoOfferPopular' },
      scrollSessionUUID: crypto.randomUUID(),
    });
    if (sr.status === 401 || sr.status === 403) return { authError: true };
    if (!sr.ok || !sr.data) continue;
    const found = sr.data;
    const items = found.items || (found.result && found.result.items) || (found.data && found.data.items) || [];
    if (found.searchFallbackAction && found.searchFallbackAction !== 'none') {
      for (const o of items) {
        const inlineG = (o && (o.good || o.product || o)) || {};
        const inlineSku = String(inlineG.externalSKU || inlineG.externalSku || skuOfUrl(inlineG.externalURL || '') || '').trim();
        if (inlineSku === sku && inlineG.stockAmount != null && Number.isFinite(Number(inlineG.stockAmount))) {
          const pr = extractPrices(inlineG, o, null);
          return { sku, stock: Math.max(0, Math.round(Number(inlineG.stockAmount))), price: pr.price, oldPrice: pr.oldPrice };
        }
      }
      continue;
    }
    for (const o of items.slice(0, 5)) {
      const offerId = o && (o.id || o.offerUUID || o.offerId || o.uuid);
      if (!offerId) continue;
      const inlineG = o.good || o.product || o;
      const inlineSku = String(inlineG.externalSKU || inlineG.externalSku || skuOfUrl(inlineG.externalURL || '') || '').trim();
      if (inlineSku === sku && inlineG.stockAmount != null && Number.isFinite(Number(inlineG.stockAmount))) {
        const pr = extractPrices(inlineG, o, null);
        return { sku, stock: Math.max(0, Math.round(Number(inlineG.stockAmount))), price: pr.price, oldPrice: pr.oldPrice };
      }
      const det = await adbReq('GET', `/api/v1/author/offer/detail_v2?communityID=${encodeURIComponent(padId)}&id=${encodeURIComponent(offerId)}`, cookie);
      if (det.status === 401 || det.status === 403) return { authError: true };
      if (!det.ok || !det.data) continue;
      const g = (det.data.good || det.data.product || det.data.result || det.data) || {};
      const detSku = String(g.externalSKU || g.externalSku || skuOfUrl(g.externalURL || '') || '').trim();
      if (detSku && detSku !== sku) continue;
      const stock = g.stockAmount != null && Number.isFinite(Number(g.stockAmount)) ? Math.max(0, Math.round(Number(g.stockAmount))) : null;
      const pr = extractPrices(g, o, det.data);
      return { sku, stock, price: pr.price, oldPrice: pr.oldPrice };
    }
  }
  return { sku, stock: null, price: null, oldPrice: null };
}

async function scanCatalogTop(padId, cookie, maxPages = 6) {
  const offers = [];
  const seenIds = new Set();
  for (let page = 0; page < maxPages; page++) {
    const sr = await adbReq('POST', '/api/v1/author/offer/search_v3', cookie, {
      pagination: { limit: 50, offset: page * 50 },
      filter: { padID: Number(padId) },
      sort: { asc: false, value: 'SortSoCoOfferPopular' },
      scrollSessionUUID: crypto.randomUUID(),
    });
    if (sr.status === 401 || sr.status === 403) return { authError: true, map: new Map() };
    if (!sr.ok || !sr.data) break;
    const items = sr.data.items || (sr.data.result && sr.data.result.items) || [];
    if (!items.length) break;
    for (const o of items) {
      const offerId = o && (o.id || o.offerUUID || o.offerId || o.uuid);
      if (!offerId || seenIds.has(String(offerId))) continue;
      seenIds.add(String(offerId));
      offers.push({ offerId: String(offerId), raw: o });
    }
    if (items.length < 50) break;
    await sleep(100);
  }
  const map = new Map();
  for (let i = 0; i < offers.length; i += 5) {
    const batch = offers.slice(i, i + 5);
    await Promise.all(batch.map(async ({ offerId, raw }) => {
      const det = await adbReq('GET', `/api/v1/author/offer/detail_v2?communityID=${encodeURIComponent(padId)}&id=${encodeURIComponent(offerId)}`, cookie);
      if (!det.ok || !det.data) return;
      const g = (det.data.good || det.data.product || det.data.result || det.data) || {};
      const sku = String(g.externalSKU || g.externalSku || skuOfUrl(g.externalURL || '') || '').replace(/\D/g, '');
      if (!/^\d{5,14}$/.test(sku)) return;
      const stock = g.stockAmount != null && Number.isFinite(Number(g.stockAmount)) ? Math.max(0, Math.round(Number(g.stockAmount))) : null;
      const pr = extractPrices(g, raw, det.data);
      if (stock !== null || pr.price) map.set(sku, { sku, stock, price: pr.price, oldPrice: pr.oldPrice });
    }));
    await sleep(80);
  }
  return { authError: false, map };
}

async function getStaleDbSkus(limitCount = 450) {
  const nowSec = Math.floor(Date.now() / 1000);
  const since14d = nowSec - 14 * 86400;
  const staleBefore = nowSec - 3 * 3600;
  const seen = new Set();
  const list = [];

  for (let offset = 0; offset < 5000 && list.length < limitCount; offset += 1000) {
    const rows = await sb.sbFetch(
      `shops?select=sku,akey,stock,price,stock_updated_at&source=eq.ozon&date=gte.${since14d}&or=(stock.is.null,stock.eq.700,price.eq.0,stock_updated_at.is.null,stock_updated_at.lt.${staleBefore})&order=pot.desc&limit=1000&offset=${offset}`
    ).catch(() => []);
    if (!Array.isArray(rows) || !rows.length) break;
    for (const r of rows) {
      const s = String(r.sku || r.akey || '').replace(/\D/g, '');
      if (/^\d{5,14}$/.test(s) && !seen.has(s)) {
        seen.add(s);
        list.push(s);
        if (list.length >= limitCount) break;
      }
    }
    if (rows.length < 1000) break;
  }
  return list;
}

async function patchRowsBySku(entries) {
  const nowSec = Math.floor(Date.now() / 1000);
  let patched = 0;
  for (let i = 0; i < entries.length; i += 10) {
    const chunk = entries.slice(i, i + 10);
    await Promise.all(chunk.map(async (it) => {
      const patch = { stock_updated_at: nowSec };
      if (it.stock !== null && it.stock !== undefined && Number.isFinite(Number(it.stock))) {
        patch.stock = Math.max(0, Math.round(Number(it.stock)));
      }
      if (it.price !== null && it.price !== undefined && Number(it.price) > 0) {
        patch.price = Math.round(Number(it.price));
      }
      if (it.oldPrice !== null && it.oldPrice !== undefined && Number(it.oldPrice) > (patch.price || 0)) {
        patch.old_price = Math.round(Number(it.oldPrice));
      }
      if (patch.stock === undefined && patch.price === undefined) return;
      try {
        await sb.sbFetch(`shops?or=(sku.eq.${encodeURIComponent(it.sku)},akey.eq.${encodeURIComponent(it.sku)})`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify(patch),
        });
        patched++;
      } catch {}
    }));
  }
  return patched;
}

async function main() {
  if (!sb.isConfigured()) {
    console.error('SUPABASE_URL / SUPABASE_KEY не заданы.');
    process.exit(1);
  }
  const sess = await loadSession();
  if (!sess.cookie) {
    console.log('Cookie adblogger_session пока не задана — пропускаю облачный прогон.');
    return;
  }

  const padsInfo = await fetchActivePads(sess.cookie);
  if (padsInfo.authError || !padsInfo.pads.length) {
    const err = padsInfo.authError ? `HTTP ${padsInfo.status}: сессия истекла` : `Не найдены площадки (HTTP ${padsInfo.status})`;
    console.warn('AdBlogger session invalid:', err);
    await saveSessionMeta(sess.raw, { status: padsInfo.authError ? 'expired' : 'error', last_error: err });
    return;
  }

  const padIds = padsInfo.pads.map((p) => String(p.id));
  const primaryName = String(padsInfo.pads[0].name || '');
  console.log(`Сессия AdBlogger OK (${primaryName}, площадок: ${padIds.length}).`);

  const collected = new Map();
  const cat = await scanCatalogTop(padIds[0], sess.cookie, 6);
  if (cat.authError) {
    await saveSessionMeta(sess.raw, { status: 'expired', last_error: 'HTTP 401/403 при чтении каталога' });
    return;
  }
  for (const [k, v] of cat.map.entries()) collected.set(k, v);
  console.log(`Из топа каталога AdBlogger получено SKU: ${collected.size}`);

  const dbSkus = await getStaleDbSkus(450);
  const needLookup = dbSkus.filter((s) => !collected.has(s));
  console.log(`В базе устаревших/пустых SKU: ${dbSkus.length}, добираю точечно: ${needLookup.length}`);

  let authFailed = false;
  for (let i = 0; i < needLookup.length; i += 4) {
    const batch = needLookup.slice(i, i + 4);
    const res = await Promise.all(batch.map((s) => lookupSku(s, padIds, sess.cookie).catch(() => null)));
    for (const r of res) {
      if (!r) continue;
      if (r.authError) { authFailed = true; break; }
      if (r.stock !== null || r.price) collected.set(r.sku, r);
    }
    if (authFailed) break;
    await sleep(100);
  }

  if (authFailed) {
    await saveSessionMeta(sess.raw, { status: 'expired', last_error: 'Сессия истекла во время обхода' });
    return;
  }

  const entries = [...collected.values()];
  const updated = await patchRowsBySku(entries);
  const checked = Math.max(dbSkus.length, entries.length);
  console.log(`Обновлено SKU в Supabase: ${updated} из ${entries.length} найденных.`);

  await saveSessionMeta(sess.raw, {
    status: 'ok',
    pad_id: padIds[0],
    account_name: primaryName,
    last_error: '',
    last_sync_at: new Date().toISOString(),
    checked_skus: checked,
    updated_skus: updated,
  });
}

main().catch((e) => {
  console.error('Ошибка sync_adblogger:', e);
  process.exit(1);
});
