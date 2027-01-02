const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function cors(res, req) {
  const origin = String((req && req.headers && req.headers.origin) || '');
  const allowed = origin && (
    /^https:\/\/radarshops-live\.vercel\.app$/i.test(origin)
    || /^chrome-extension:\/\//i.test(origin)
    || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(origin)
  );
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, X-API-Key, X-Admin-Token, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(obj));
}

async function sb(path, { method = 'GET', headers = {}, body, count = false } = {}) {
  const h = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    ...headers,
  };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (count) h.Prefer = h.Prefer ? `${h.Prefer},count=exact` : 'count=exact';
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  if (!r.ok) {
    let detail = '';
    try { detail = (await r.text()).slice(0, 200); } catch {}
    throw new Error(`Supabase ${r.status} ${r.statusText}${detail ? ': ' + detail : ''}`);
  }
  const text = await r.text();
  let rows = null;
  if (text) { try { rows = JSON.parse(text); } catch { rows = null; } }
  if (count) {
    const m = (r.headers.get('content-range') || '').match(/\/(\d+)/);
    return { rows: Array.isArray(rows) ? rows : [], total: m ? Number(m[1]) : 0 };
  }
  return rows;
}

function getApiKey(req) {
  const h = req.headers || {};
  const x = h['x-api-key'];
  if (x) return String(x).trim();
  const a = String(h['authorization'] || '');
  if (/^Bearer\s/i.test(a)) return a.slice(7).trim();
  return '';
}

async function verifyKey(key) {
  if (!key || !/^rs_live_[a-f0-9]{48}$/.test(key)) return null;
  const rows = await sb(`api_keys?api_key=eq.${key}&select=id,name&limit=1`);
  if (!Array.isArray(rows) || !rows.length) return null;
  try {
    await sb(`api_keys?id=eq.${rows[0].id}`, {
      method: 'PATCH',
      body: { last_used_at: new Date().toISOString() },
    });
  } catch {}
  return rows[0];
}

async function requireKey(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return null;
  }
  const row = await verifyKey(getApiKey(req));
  if (!row) {
    send(res, 401, { ok: false, error: 'Invalid or missing API key' });
    return null;
  }
  return row;
}

function requireAdmin(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return false;
  }
  const expected = process.env.ADMIN_TOKEN || '';
  if (!expected) {
    send(res, 503, { ok: false, error: 'ADMIN_TOKEN is not configured on the server' });
    return false;
  }
  const given = String((req.headers || {})['x-admin-token'] || '');
  if (!(given && sameSecret(given, expected)) && !validAdminSession(req, expected)) {
    send(res, 401, { ok: false, need_login: true, error: 'Нужен вход администратора' });
    return false;
  }
  return true;
}

function sameSecret(given, expected) {
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

// Сессия администратора: cookie rs_admin = "<exp>.<hmac>", подпись ключом ADMIN_TOKEN.
// Смена ADMIN_TOKEN в Vercel сразу делает все старые сессии недействительными.
const ADMIN_COOKIE = 'rs_admin';
const ADMIN_SESSION_SEC = 365 * 24 * 3600;

function signSession(exp, secret) {
  return crypto.createHmac('sha256', secret).update('rs-admin:' + exp).digest('hex');
}

function readCookie(req, name) {
  const raw = String((req.headers || {}).cookie || '');
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

function validAdminSession(req, secret) {
  const v = readCookie(req, ADMIN_COOKIE);
  const m = v.match(/^(\d{10})\.([a-f0-9]{64})$/);
  if (!m || Number(m[1]) < Date.now() / 1000) return false;
  const good = Buffer.from(signSession(m[1], secret), 'hex');
  return crypto.timingSafeEqual(good, Buffer.from(m[2], 'hex'));
}

function setAdminSession(res, secret) {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_SESSION_SEC;
  res.setHeader('Set-Cookie', `${ADMIN_COOKIE}=${exp}.${signSession(String(exp), secret)}; Path=/api/admin; Max-Age=${ADMIN_SESSION_SEC}; HttpOnly; Secure; SameSite=Strict`);
}

function clearAdminSession(res) {
  res.setHeader('Set-Cookie', `${ADMIN_COOKIE}=; Path=/api/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
}

function int(v, def, min, max) {
  let n = Number(v);
  if (v === null || v === undefined || v === '' || !Number.isFinite(n)) n = def;
  n = Math.trunc(n);
  if (min !== undefined && n < min) n = min;
  if (max !== undefined && n > max) n = max;
  return n;
}

async function getStats() {
  const nowSec = Math.floor(Date.now() / 1000);
  const since24h = nowSec - 86400;
  const since20d = nowSec - 480 * 3600;
  const [groups, chartGroups, total, tracked, shops24, authorRows, latest] = await Promise.all([
    sb('groups?select=id&limit=1', { count: true }),
    sb('groups?select=id&chart=gt.0&limit=1', { count: true }),
    sb('shops?select=url&limit=1', { count: true }),
    sb(`shops?select=url&date=gte.${since20d}&limit=1`, { count: true }),
    sb(`shops?select=url&date=gte.${since24h}&limit=1`, { count: true }),
    sb(`shops?select=grp&date=gte.${since24h}&limit=10000`),
    sb('shops?select=last_ts&order=last_ts.desc&limit=1'),
  ]);
  const authors = new Set((authorRows || []).map((r) => r.grp)).size;
  const updated = (latest && latest[0] && latest[0].last_ts) || Math.floor(Date.now() / 1000);
  return {
    updated,
    chart_stage: '01.11-31.12.26',
    stats: {
      shops_24h: shops24.total,
      authors_24h: authors,
      found_old_24h: 0,
      tracked: tracked.total,
      total: total.total,
      site: total.total,
      groups: groups.total,
      chart_groups: chartGroups.total,
    },
  };
}

function sanitizeQ(s) {
  return String(s || '').replace(/[,()*"'`\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

const SHOP_ORDER = {
  p: 'pot.desc',
  pot: 'pot.desc',
  s: 'sn.desc',
  growth_hour: 'sn.desc',
  v: 'views.desc',
  views: 'views.desc',
  x: 'viral.desc',
  d: 'sd.desc',
  l: 'likes.desc',
  a: 'date.desc',
  new: 'date.desc',
  price: 'price.desc',
  stock: 'stock.desc.nullslast',
  power: 'power.desc',
};

async function queryShops(params, { perPageDefault = 40, perPageMax = 40 } = {}) {
  const get = (k) => (typeof params.get === 'function' ? params.get(k) : params[k]);
  const age = int(get('age'), 0, 0, 3650);
  const day = String(get('day') || '').trim();
  const mem = int(get('mem'), 0, -100000000, 100000000);
  const memMin = int(get('mem_min'), 0, 0, 100000000);
  const memMax = int(get('mem_max'), 0, 0, 100000000);
  const hot = int(get('hot'), 0, 0, 1) || (get('show') === 'hot' ? 1 : 0);
  const growing = get('show') === 'growing' ? 1 : 0;
  const viral = int(get('viral'), 0, 0, 1);
  const chart = int(get('chart'), 0, 0, 1);
  const search = sanitizeQ(get('q'));
  const sort = String(get('sort') || 'p');
  const orderDir = get('order') === 'asc' ? 'asc' : 'desc';
  const perPage = int(get('per_page') ?? get('limit'), perPageDefault, 1, perPageMax);
  const page = int(get('page'), 1, 1, 1000000);
  const offsetParam = get('offset');
  const since = int(get('since'), 0, 0);
  const sku = String(get('sku') || get('product') || '').trim();
  const url = String(get('url') || '').trim();
  const kind = String(get('kind') || '').trim();
  const source = String(get('source') || '').trim();
  const category = String(get('category') || '').trim();
  const reaction = String(get('reaction') || '').trim();
  const viewsMin = int(get('views_min'), 0, 0, 1000000000);
  const viewsMax = int(get('views_max'), 0, 0, 1000000000);
  const rawMinPrice = get('min_price') ?? get('price_min') ?? get('price_from');
  const minPrice = int(rawMinPrice, 0, 0, 10000000);
  const rawMaxPrice = get('max_price') ?? get('price_to') ?? get('price_max');
  const hasMaxPriceParam = rawMaxPrice !== null && rawMaxPrice !== undefined && rawMaxPrice !== '';
  const maxPrice = int(rawMaxPrice, 0, 0, 10000000);
  const priceOn = int(get('price_on'), 0, 0, 1) || (hasMaxPriceParam && maxPrice > 0 ? 1 : 0);
  const onlyPrice = int(get('only_price'), 0, 0, 1);
  const onlyDiscount = int(get('only_discount'), 0, 0, 1);
  const rawMinStock = get('min_stock') ?? get('stock_min') ?? get('stock_from');
  const hasMinStockParam = rawMinStock !== null && rawMinStock !== undefined && rawMinStock !== '';
  const minStock = int(rawMinStock, 0, 0, 100000);
  const stockOn = int(get('stock_on'), 0, 0, 1) || (hasMinStockParam && minStock > 0 ? 1 : 0);

  const nowSec = Math.floor(Date.now() / 1000);
  const filters = ['select=*'];
  if (day === 'archive') {
    filters.push('deleted=eq.true');
  } else if (/^\d+$/.test(day) && Number(day) >= 1 && Number(day) <= 30) {
    const dNum = Number(day);
    filters.push(`date=gte.${nowSec - dNum * 86400}`);
    if (dNum > 1) filters.push(`date=lt.${nowSec - (dNum - 1) * 86400}`);
  } else if (age > 0) {
    filters.push(`date=gte.${nowSec - age * 86400}`);
  }
  if (mem > 0) filters.push('members=gt.0', `members=lte.${mem}`);
  if (mem < 0) filters.push(`members=gte.${Math.abs(mem)}`);
  if (memMin > 0) filters.push(`members=gte.${memMin}`);
  if (memMax > 0) filters.push(`members=lte.${memMax}`);
  if (hot) filters.push('hot=eq.1');
  if (growing) filters.push('boost=gte.1.5');
  if (viral) filters.push('viral=gte.10');
  if (chart) filters.push('chart=gt.0');
  if (since > 0) filters.push(`last_ts=gte.${since}`);
  if (url) filters.push(`url=eq.${encodeURIComponent(url)}`);
  if (kind && (kind === 'post' || kind === 'clip')) filters.push(`kind=eq.${kind}`);
  if (source && (source === 'ozon' || source === 'vk_shop')) filters.push(`source=eq.${source}`);
  if (category && category !== 'Любая') filters.push(`category=eq.${encodeURIComponent(category)}`);
  if (reaction && reaction !== 'Любая') filters.push(`reaction=eq.${encodeURIComponent(reaction.toLowerCase())}`);
  if (viewsMin > 0) filters.push(`views=gte.${viewsMin}`);
  if (viewsMax > 0) filters.push(`views=lte.${viewsMax}`);
  if (stockOn) filters.push(`stock=gte.${minStock}`);
  if (onlyPrice) filters.push('price=gt.0');
  if (onlyDiscount) filters.push('old_price=gt.0');
  if (minPrice > 0) filters.push(`price=gte.${minPrice}`);
  if (priceOn && maxPrice > 0) filters.push('price=gt.0', `price=lte.${maxPrice}`);
  if (sku && search) {
    const skuEnc = encodeURIComponent(sku);
    const qEnc = encodeURIComponent(`*${search}*`);
    filters.push(`and=(or(sku.eq.${skuEnc},akey.eq.${skuEnc}),or(title.ilike.${qEnc},head.ilike.${qEnc},grp.ilike.${qEnc},akey.ilike.${qEnc},sku.ilike.${qEnc}))`);
  } else if (sku) {
    const skuEnc = encodeURIComponent(sku);
    filters.push(`or=(sku.eq.${skuEnc},akey.eq.${skuEnc})`);
  } else if (search) {
    const enc = encodeURIComponent(`*${search}*`);
    filters.push(`or=(title.ilike.${enc},head.ilike.${enc},grp.ilike.${enc},akey.ilike.${enc},sku.ilike.${enc})`);
  }
  let orderClause = SHOP_ORDER[sort] || 'pot.desc';
  if (orderDir === 'asc') orderClause = orderClause.replace('.desc', '.asc');
  const offset = offsetParam !== null && offsetParam !== undefined ? int(offsetParam, 0, 0, 1000000) : (page - 1) * perPage;
  filters.push(`order=${orderClause},url.asc`);
  filters.push(`limit=${perPage}`, `offset=${offset}`);

  const { rows, total } = await sb(`shops?${filters.join('&')}`, { count: true });
  for (const row of rows || []) {
    if (row.date > 0) {
      row.age_h = Number(Math.max(0.1, (nowSec - row.date) / 3600).toFixed(1));
    }
  }
  return { total, page, per_page: perPage, items: rows };
}

// Сообщество-владелец поста: wall-123_45 -> club123, wall123_45 -> id123.
function ownerPath(url) {
  const m = String(url || '').match(/(?:wall|clip)(-?)(\d+)_/);
  return m ? (m[1] ? 'club' : 'id') + m[2] : '';
}

// Ссылка на товар Ozon по полю sku/akey (коллектор хранит артикул или хвост короткой ссылки ozon.ru/t/...).
function ozonUrl(x) {
  const sku = String(x.sku || x.akey || '');
  if (/^\d{6,12}$/.test(sku)) return 'https://ozon.ru/product/' + sku;
  const t = sku.match(/(?:^|\/)t\/([A-Za-z0-9_-]+)$/);
  return t ? 'https://ozon.ru/t/' + t[1] : null;
}

// «Этот товар у N авторов»: все разные сообщества, у которых в базе есть пост с тем же товаром (akey).
// Пересчитывает n_auth у каждой записи и возвращает { akey: [{ name, path, members, post }] }.
async function attachAuthors(items) {
  const keys = [...new Set((items || []).map((x) => x.akey).filter(Boolean))];
  const byKey = {};
  for (let i = 0; i < keys.length; i += 80) {
    const list = keys.slice(i, i + 80).map((k) => '"' + String(k).replace(/["\\]/g, '') + '"').join(',');
    let rows = [];
    try {
      rows = await sb(`shops?select=akey,url,grp,members&akey=in.(${encodeURIComponent(list)})&order=members.desc&limit=10000`);
    } catch (e) {
      console.error('attachAuthors:', e.message); // список авторов не должен ломать ленту
      return {};
    }
    for (const r of rows || []) {
      const path = ownerPath(r.url);
      if (!path) continue;
      const arr = (byKey[r.akey] = byKey[r.akey] || []);
      if (!arr.some((a) => a.path === path)) arr.push({ name: r.grp || path, path, members: r.members || 0, post: r.url });
    }
  }
  for (const x of items || []) {
    const n = (byKey[x.akey] || []).length;
    x.n_auth = Math.max(1, n);
  }
  return byKey;
}

const GROUP_ORDER = {
  chart: 'chart.desc,members.desc',
  members: 'members.desc',
  updated: 'updated_at.desc',
};

async function queryGroups(params) {
  const get = (k) => (typeof params.get === 'function' ? params.get(k) : params[k]);
  const limit = int(get('limit'), 100, 1, 1000);
  const offset = int(get('offset'), 0, 0);
  const chartOnly = int(get('chart'), 0, 0, 1) === 1;
  const minMembers = int(get('min_members'), 0, 0);
  const search = sanitizeQ(get('q'));
  const sort = String(get('sort') || 'chart');

  const filters = ['select=id,name,members,chart,chart_stage,updated_at'];
  if (chartOnly) filters.push('chart=gt.0');
  if (minMembers > 0) filters.push(`members=gte.${minMembers}`);
  if (search) filters.push(`name=ilike.${encodeURIComponent(`*${search}*`)}`);
  filters.push(`order=${GROUP_ORDER[sort] || GROUP_ORDER.chart},id.asc`);
  filters.push(`limit=${limit}`, `offset=${offset}`);

  const { rows, total } = await sb(`groups?${filters.join('&')}`, { count: true });
  return { total, limit, offset, items: rows };
}

function shopsCsv(items) {
  const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const header = 'id,url,title,group,members,views,speed_now,boost,viral,pot,price,rating,stock\n';
  const rows = (items || [])
    .map((s) =>
      [
        s.id,
        `https://vk.com/${s.url}`,
        q(s.title),
        q(s.grp),
        s.members,
        s.views,
        s.sn,
        s.boost,
        s.viral,
        s.pot,
        s.price || 0,
        s.rating || 0,
        s.stock === null || s.stock === undefined ? '' : s.stock,
      ]
        .map((v) => (v === undefined || v === null ? '' : v))
        .join(',')
    )
    .join('\n');
  return '\uFEFF' + header + rows;
}

function sendCsv(res, csv, filename) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(csv);
}

const USER_COOKIE = 'rs_user';
const PKCE_COOKIE = 'rs_pkce';
const USER_SESSION_SEC = 30 * 24 * 3600;

function sessionSecret() {
  return String(process.env.SESSION_SECRET || process.env.ADMIN_TOKEN || SUPABASE_KEY || 'radarshops-secret');
}

function signPayload(obj, secret = sessionSecret()) {
  const b64 = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(b64).digest('base64url');
  return `${b64}.${sig}`;
}

function verifySignedPayload(token, secret = sessionSecret()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  if (!b64 || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(b64).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const obj = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (obj && obj.exp && obj.exp < Date.now() / 1000) return null;
    return obj;
  } catch {
    return null;
  }
}

function isSecureReq(req) {
  const host = String((req.headers || {})['x-forwarded-host'] || (req.headers || {}).host || '');
  return !/^localhost(?::|$)|^127\.0\.0\.1(?::|$)/i.test(host);
}

function getUserSession(req) {
  const raw = readCookie(req, USER_COOKIE);
  const obj = verifySignedPayload(raw);
  if (!obj || !obj.uid) return null;
  return { uid: String(obj.uid), name: String(obj.name || 'Пользователь VK'), avatar: String(obj.avatar || '') };
}

function setUserSession(res, req, user) {
  const exp = Math.floor(Date.now() / 1000) + USER_SESSION_SEC;
  const val = signPayload({ uid: String(user.uid), name: String(user.name || ''), avatar: String(user.avatar || ''), exp });
  const sec = isSecureReq(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${USER_COOKIE}=${val}; Path=/; Max-Age=${USER_SESSION_SEC}; HttpOnly${sec}; SameSite=Lax`);
}

function clearUserSession(res, req) {
  const sec = isSecureReq(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${USER_COOKIE}=; Path=/; Max-Age=0; HttpOnly${sec}; SameSite=Lax`);
}

async function getVkAuthConfig() {
  let row = {};
  try {
    const rows = await sb('settings?key=eq.vkid_config&select=value&limit=1');
    if (Array.isArray(rows) && rows[0] && rows[0].value && typeof rows[0].value === 'object') {
      row = rows[0].value;
    }
  } catch {}
  const envClientId = String(process.env.VK_ID_CLIENT_ID || process.env.VK_CLIENT_ID || '').trim();
  const dbClientId = String(row.client_id || '').trim();
  const envAdmins = String(process.env.ADMIN_VK_IDS || '')
    .split(/[\s,;]+/)
    .map((x) => x.replace(/\D/g, ''))
    .filter(Boolean);
  const dbAdmins = (Array.isArray(row.admin_uids) ? row.admin_uids : [])
    .map((x) => String(x || '').replace(/\D/g, ''))
    .filter(Boolean);
  return {
    clientId: envClientId || dbClientId,
    dbClientId,
    hasEnvClientId: !!envClientId,
    adminUids: new Set([...envAdmins, ...dbAdmins]),
    dbAdminUids: [...new Set(dbAdmins)],
    envAdminUids: [...new Set(envAdmins)],
  };
}

function hasAdminTokenOrCookie(req) {
  const expected = process.env.ADMIN_TOKEN || '';
  if (!expected) return false;
  const given = String((req.headers || {})['x-admin-token'] || '');
  return (given && sameSecret(given, expected)) || validAdminSession(req, expected);
}

async function isAdminSession(req) {
  if (hasAdminTokenOrCookie(req)) return true;
  const user = getUserSession(req);
  if (!user) return false;
  const cfg = await getVkAuthConfig();
  return cfg.adminUids.has(String(user.uid));
}

async function requireAdminAny(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return false;
  }
  if (await isAdminSession(req)) return true;
  send(res, 401, { ok: false, need_login: true, error: 'Нужен вход администратора' });
  return false;
}

module.exports = {
  cors, send, sb, getApiKey, verifyKey, requireKey, requireAdmin, requireAdminAny, isAdminSession, int, sanitizeQ,
  ownerPath, ozonUrl, attachAuthors,
  sameSecret, setAdminSession, clearAdminSession, readCookie,
  USER_COOKIE, PKCE_COOKIE, isSecureReq, signPayload, verifySignedPayload,
  getUserSession, setUserSession, clearUserSession, getVkAuthConfig,
  getStats, queryShops, queryGroups, shopsCsv, sendCsv,
};
