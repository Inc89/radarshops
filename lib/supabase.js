const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function isConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

async function sbFetch(path, options = {}) {
  const url = `${SUPABASE_URL}/rest/v1/${path}`;
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Supabase ${res.status}: ${txt}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function sanitizeJsonString(str) {
  return str
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/\u0000/g, '');
}

const LEGACY_SHOP_KEYS = new Set([
  'url', 'img', 'pot', 'hot', 'sn', 'sd', 'boost', 'views', 'likes', 'comments', 'reposts',
  'viral', 'age_h', 'date', 'title', 'typ', 'head', 'price', 'old_price', 'rating', 'reviews',
  'n_auth', 'akey', 'sku', 'grp', 'members', 'chart', 'chart_stage', 'measures', 'last_ts',
  'stock', 'stock_updated_at',
]);

function stripToLegacyShop(row) {
  const out = {};
  for (const k of Object.keys(row)) {
    if (LEGACY_SHOP_KEYS.has(k)) out[k] = row[k];
  }
  return out;
}

async function upsertGroups(rows) {
  if (!rows.length) return;
  await sbFetch('groups?on_conflict=id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: sanitizeJsonString(JSON.stringify(rows)),
  });
}

async function upsertShops(rows) {
  if (!rows.length) return;
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    try {
      await sbFetch('shops?on_conflict=url', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: sanitizeJsonString(JSON.stringify(chunk)),
      });
    } catch (e) {
      // Если новые колонки ещё не добавлены в БД, откатываемся на базовый набор полей
      if (String(e.message || '').includes('column') || String(e.message || '').includes('400')) {
        const legacy = chunk.map(stripToLegacyShop);
        await sbFetch('shops?on_conflict=url', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: sanitizeJsonString(JSON.stringify(legacy)),
        });
      } else {
        throw e;
      }
    }
  }
}

async function insertSnapshots(rows) {
  if (!rows.length) return;
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    try {
      await sbFetch('shop_snapshots?on_conflict=shop_url,ts', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: sanitizeJsonString(JSON.stringify(chunk)),
      });
    } catch {
      // Таблица shop_snapshots может быть ещё не создана — не роняем коллектор
      break;
    }
  }
}

async function getGroups() {
  const all = [];
  for (let offset = 0; ; offset += 1000) {
    const rows = await sbFetch(`groups?select=id,name,members,chart,chart_stage,updated_at&order=updated_at.asc&limit=1000&offset=${offset}`);
    if (!Array.isArray(rows) || !rows.length) break;
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}

async function getShopsMap() {
  const map = new Map();
  for (let offset = 0; ; offset += 1000) {
    const rows = await sbFetch(`shops?select=url,date,views,title,typ,price,old_price,rating,reviews,n_auth,chart,chart_stage,measures,last_ts,stock,stock_updated_at&limit=1000&offset=${offset}`);
    if (!Array.isArray(rows) || !rows.length) break;
    for (const r of rows) map.set(r.url, r);
    if (rows.length < 1000) break;
  }
  return map;
}

module.exports = {
  isConfigured,
  sbFetch,
  upsertGroups,
  upsertShops,
  insertSnapshots,
  getGroups,
  getShopsMap,
};
