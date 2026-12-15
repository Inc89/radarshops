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
  // Чанками по 200 записей
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    await sbFetch('shops?on_conflict=url', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: sanitizeJsonString(JSON.stringify(chunk)),
    });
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
    const rows = await sbFetch(`shops?select=url,views,title,typ,price,old_price,rating,reviews,n_auth,chart,chart_stage,measures,last_ts,stock,stock_updated_at&limit=1000&offset=${offset}`);
    if (!Array.isArray(rows) || !rows.length) break;
    for (const r of rows) map.set(r.url, r);
    if (rows.length < 1000) break;
  }
  return map;
}

async function getNumericSkusNeedingStock(staleBefore, limit = 10000) {
  const skus = new Set();
  for (let offset = 0; offset < limit; offset += 1000) {
    const rows = await sbFetch(
      `shops?select=sku,stock_updated_at&or=(stock.is.null,stock_updated_at.lt.${staleBefore})&order=pot.desc&limit=1000&offset=${offset}`
    );
    if (!Array.isArray(rows) || !rows.length) break;
    for (const r of rows) {
      if (r.sku && /^\d+$/.test(r.sku)) skus.add(r.sku);
    }
    if (rows.length < 1000) break;
  }
  return [...skus];
}

async function updateStockBySku(sku, stock, updatedAt) {
  await sbFetch(`shops?sku=eq.${encodeURIComponent(sku)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ stock, stock_updated_at: updatedAt }),
  });
}

module.exports = {
  isConfigured,
  sbFetch,
  upsertGroups,
  upsertShops,
  getGroups,
  getShopsMap,
  getNumericSkusNeedingStock,
  updateStockBySku,
};
