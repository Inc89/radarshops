const crypto = require('crypto');
const { send, sb, cors, requireAdmin, sameSecret, setAdminSession, clearAdminSession } = require('../../lib/api');

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  return body || {};
}

function extractMpAuth(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return '';
  if (txt.startsWith('[') || txt.startsWith('{')) {
    try {
      const parsed = JSON.parse(txt);
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.cookies) ? parsed.cookies : [parsed]);
      const found = arr.find((c) => c && c.name === 'mp_auth' && c.value);
      if (found) return String(found.value).trim();
    } catch {}
  }
  const m = txt.match(/mp_auth=([^;\s\r\n"']+)/);
  if (m) return m[1].trim();
  const jwt = txt.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
  return jwt ? jwt[0] : txt.split(/\s+/)[0];
}

function decodeJwtExp(token) {
  try {
    const part = token.split('.')[1];
    if (!part) return 0;
    const json = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return Number(json.exp || 0);
  } catch {
    return 0;
  }
}

async function testMpAuth(mpAuth) {
  if (!mpAuth) return { ok: false, status: 'missing', error: 'Кука не задана' };
  try {
    const r = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/warehouses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: `mp_auth=${mpAuth}` },
      body: JSON.stringify({ skus: [2233278522] }),
    });
    if (r.status === 401 || r.status === 403) {
      return { ok: false, status: 'expired', error: `HTTP ${r.status}: кука истекла или сброшена` };
    }
    if (!r.ok) {
      return { ok: false, status: 'error', error: `HTTP ${r.status}` };
    }
    return { ok: true, status: 'ok', error: '' };
  } catch (e) {
    return { ok: false, status: 'error', error: e.message };
  }
}

module.exports = async (req, res) => {
  try {
    const action = new URL(req.url, 'http://localhost').searchParams.get('action') || '';

    // Вход: пароль = ADMIN_TOKEN, в ответ долгоживущая HttpOnly cookie.
    if (action === 'login' && req.method === 'POST') {
      cors(res);
      const expected = process.env.ADMIN_TOKEN || '';
      if (!expected) return send(res, 503, { ok: false, error: 'ADMIN_TOKEN не задан в Vercel' });
      const password = String(readBody(req).password || '').trim();
      if (!password || !sameSecret(password, expected)) {
        await new Promise((r) => setTimeout(r, 1500)); // замедляем подбор пароля
        return send(res, 401, { ok: false, need_login: true, error: 'Неверный пароль' });
      }
      setAdminSession(res, expected);
      return send(res, 200, { ok: true });
    }
    if (action === 'logout' && req.method === 'POST') {
      clearAdminSession(res);
      return send(res, 200, { ok: true });
    }

    if (!requireAdmin(req, res)) return;

    if (action === 'mpstats_status' && req.method === 'GET') {
      const rows = await sb('settings?key=eq.mpstats_mp_auth&select=value,updated_at&limit=1');
      const row = Array.isArray(rows) ? rows[0] : null;
      const val = (row && row.value) || {};
      const mp = String(val.mp_auth || '');
      return send(res, 200, {
        ok: true,
        status: mp ? (val.status || 'ok') : 'missing',
        exp: Number(val.exp || 0),
        last_error: val.last_error || '',
        updated_at: row?.updated_at || null,
        preview: mp ? `${mp.slice(0, 12)}…${mp.slice(-6)}` : '',
      });
    }

    if (action === 'mpstats_check' && req.method === 'POST') {
      const rows = await sb('settings?key=eq.mpstats_mp_auth&select=value&limit=1');
      const val = (Array.isArray(rows) && rows[0]?.value) || {};
      const mp = String(val.mp_auth || '');
      const check = await testMpAuth(mp);
      const nextVal = { ...val, status: check.status, last_error: check.error };
      await sb('settings?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: { key: 'mpstats_mp_auth', value: nextVal, updated_at: new Date().toISOString() },
      });
      return send(res, 200, { ok: true, status: check.status, exp: Number(val.exp || 0), last_error: check.error });
    }

    if (action === 'mpstats_cookie' && req.method === 'POST') {
      const mp = extractMpAuth(readBody(req).raw);
      if (!mp || !mp.includes('.')) {
        return send(res, 400, { ok: false, error: 'Не удалось найти куку mp_auth (JWT) в файле или тексте' });
      }
      const exp = decodeJwtExp(mp);
      const check = await testMpAuth(mp);
      const nextVal = { mp_auth: mp, status: check.status, exp, last_error: check.error };
      await sb('settings?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: { key: 'mpstats_mp_auth', value: nextVal, updated_at: new Date().toISOString() },
      });
      return send(res, 200, {
        ok: true,
        status: check.status,
        exp,
        last_error: check.error,
        preview: `${mp.slice(0, 12)}…${mp.slice(-6)}`,
      });
    }

    if (req.method === 'GET') {
      const rows = await sb('api_keys?select=id,name,api_key,created_at,last_used_at&order=id.desc');
      const items = (Array.isArray(rows) ? rows : []).map((k) => ({
        id: k.id,
        name: k.name,
        created_at: k.created_at,
        last_used_at: k.last_used_at,
        key_preview: k.api_key.slice(0, 12) + '…' + k.api_key.slice(-4),
      }));
      return send(res, 200, { ok: true, items });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      const name = String((body && body.name) || 'Внешний софт').trim().slice(0, 80);
      const api_key = 'rs_live_' + crypto.randomBytes(24).toString('hex');
      const created = await sb('api_keys', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: { name, api_key },
      });
      const row = Array.isArray(created) ? created[0] : created;
      return send(res, 201, {
        ok: true,
        item: { id: row.id, name: row.name, created_at: row.created_at, api_key: row.api_key },
      });
    }

    if (req.method === 'DELETE') {
      const id = Number(new URL(req.url, 'http://localhost').searchParams.get('id') || 0);
      if (!Number.isInteger(id) || id <= 0) return send(res, 400, { ok: false, error: 'Missing id' });
      await sb(`api_keys?id=eq.${id}`, { method: 'DELETE' });
      return send(res, 200, { ok: true });
    }

    send(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (e) {
    send(res, 500, { ok: false, error: e.message });
  }
};
