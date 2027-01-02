const crypto = require('crypto');
const { send, sb, cors, requireAdminAny, sameSecret, setAdminSession, clearAdminSession, getVkAuthConfig } = require('../../lib/api');

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  return body || {};
}

function originOf(req) {
  const host = String((req.headers || {})['x-forwarded-host'] || (req.headers || {}).host || 'radarshops-live.vercel.app');
  const proto = /^localhost(?::|$)|^127\.0\.0\.1(?::|$)/i.test(host) ? 'http' : 'https';
  return `${proto}://${host}`;
}

function parseCookieInput(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return '';
  if (txt.startsWith('[') || txt.startsWith('{')) {
    try {
      const parsed = JSON.parse(txt);
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.cookies) ? parsed.cookies : []);
      if (arr.length) {
        const map = new Map();
        for (const c of arr) {
          if (c && c.name && c.value !== undefined) map.set(String(c.name), String(c.value));
        }
        if (map.size) return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
      }
    } catch {}
  }
  return txt.replace(/^cookie:\s*/i, '').replace(/[\r\n]+/g, ' ').trim();
}

async function testAdBloggerCookie(cookie, explicitPadId = '') {
  if (!cookie) return { ok: false, status: 'missing', error: 'Cookie не задана' };
  try {
    const r = await fetch('https://adblogger.vk.ru/api/v1/author/soco/pad', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://adblogger.vk.ru',
        Referer: 'https://adblogger.vk.ru/app/ad-products/catalog',
        Cookie: cookie,
        'X-Request-Id': Math.random().toString(36).slice(2, 11),
      },
      body: JSON.stringify({ limit: 50, offset: 0 }),
    });
    if (r.status === 401 || r.status === 403) {
      return { ok: false, status: 'expired', error: `HTTP ${r.status}: сессия истекла` };
    }
    if (!r.ok) return { ok: false, status: 'error', error: `HTTP ${r.status}` };
    const j = await r.json().catch(() => ({}));
    const items = (j && (j.items || j.pads)) || [];
    const active = items.find((p) => p && p.id && !p.isMonetizerBlocked) || items[0];
    const padId = explicitPadId || (active && active.id ? String(active.id) : '');
    if (!padId) return { ok: false, status: 'error', error: 'Нет доступных площадок в кабинете' };
    return { ok: true, status: 'ok', padId, padsCount: items.length, accountName: active && active.name ? String(active.name) : '' };
  } catch (e) {
    return { ok: false, status: 'error', error: e.message };
  }
}

module.exports = async (req, res) => {
  try {
    const action = new URL(req.url, 'http://localhost').searchParams.get('action') || '';

    // Вход по ADMIN_TOKEN или cookie
    if (action === 'login' && req.method === 'POST') {
      cors(res, req);
      const expected = process.env.ADMIN_TOKEN || '';
      if (!expected) return send(res, 503, { ok: false, error: 'ADMIN_TOKEN не задан в Vercel' });
      const password = String(readBody(req).password || '').trim();
      if (!password || !sameSecret(password, expected)) {
        await new Promise((r) => setTimeout(r, 1500));
        return send(res, 401, { ok: false, need_login: true, error: 'Неверный пароль' });
      }
      setAdminSession(res, expected);
      return send(res, 200, { ok: true });
    }
    if (action === 'logout' && req.method === 'POST') {
      clearAdminSession(res);
      return send(res, 200, { ok: true });
    }

    if (!(await requireAdminAny(req, res))) return;

    if (action === 'adblogger' || action === 'adblogger_check') {
      const rows = await sb('settings?key=eq.adblogger_session&select=value&limit=1').catch(() => []);
      const cur = (Array.isArray(rows) && rows[0]?.value && typeof rows[0].value === 'object') ? rows[0].value : {};
      const cookie = String(cur.cookie || process.env.ADBLOGGER_COOKIE || '').trim();

      if (req.method === 'GET' && action === 'adblogger') {
        return send(res, 200, {
          ok: true,
          has_cookie: !!cookie,
          status: cookie ? (cur.status || 'ok') : 'missing',
          pad_id: cur.pad_id || '',
          account_name: cur.account_name || '',
          updated_at: cur.updated_at || '',
          last_sync_at: cur.last_sync_at || '',
          last_error: cur.last_error || '',
          checked_skus: cur.checked_skus || 0,
          updated_skus: cur.updated_skus || 0,
        });
      }

      if (req.method === 'POST' && action === 'adblogger_check') {
        const chk = await testAdBloggerCookie(cookie, cur.pad_id || '');
        const nextVal = {
          ...cur,
          cookie,
          status: chk.status,
          pad_id: chk.padId || cur.pad_id || '',
          account_name: chk.accountName || cur.account_name || '',
          last_error: chk.error || '',
        };
        await sb('settings?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: { key: 'adblogger_session', value: nextVal, updated_at: new Date().toISOString() },
        });
        return send(res, 200, { ok: chk.ok, status: chk.status, pad_id: nextVal.pad_id, account_name: nextVal.account_name, error: chk.error || '' });
      }

      if (req.method === 'POST' && action === 'adblogger') {
        const body = readBody(req);
        const parsedCookie = parseCookieInput(body.cookie);
        const nextCookie = parsedCookie || cookie;
        const explicitPad = body.pad_id !== undefined ? String(body.pad_id || '').replace(/\D/g, '') : (cur.pad_id || '');
        if (!nextCookie) return send(res, 400, { ok: false, error: 'Вставьте Cookie из браузера или JSON-экспорт' });
        const chk = await testAdBloggerCookie(nextCookie, explicitPad);
        const nextVal = {
          ...cur,
          cookie: nextCookie,
          status: chk.status,
          pad_id: chk.padId || explicitPad || '',
          account_name: chk.accountName || cur.account_name || '',
          last_error: chk.error || '',
          updated_at: new Date().toISOString(),
        };
        await sb('settings?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: { key: 'adblogger_session', value: nextVal, updated_at: new Date().toISOString() },
        });
        return send(res, 200, { ok: chk.ok, status: chk.status, pad_id: nextVal.pad_id, account_name: nextVal.account_name, error: chk.error || '' });
      }

      return send(res, 405, { ok: false, error: 'Method not allowed' });
    }

    if (action === 'vkid') {
      const cfg = await getVkAuthConfig();
      if (req.method === 'GET') {
        let usersMap = {};
        try {
          const rows = await sb('settings?key=eq.vk_users&select=value&limit=1');
          if (Array.isArray(rows) && rows[0] && rows[0].value && typeof rows[0].value === 'object') {
            usersMap = rows[0].value;
          }
        } catch {}
        const users = Object.values(usersMap)
          .sort((a, b) => String(b.last_seen || '').localeCompare(String(a.last_seen || '')))
          .map((u) => ({
            ...u,
            is_admin: cfg.adminUids.has(String(u.uid)),
            is_env_admin: cfg.envAdminUids.includes(String(u.uid)),
          }));
        return send(res, 200, {
          ok: true,
          client_id: cfg.clientId,
          db_client_id: cfg.dbClientId,
          has_env_client_id: cfg.hasEnvClientId,
          admin_uids: [...cfg.adminUids],
          db_admin_uids: cfg.dbAdminUids,
          env_admin_uids: cfg.envAdminUids,
          callback_url: `${originOf(req)}/auth/vkid/callback`,
          users,
        });
      }
      if (req.method === 'POST') {
        const body = readBody(req);
        let nextClientId = cfg.dbClientId;
        if (body.client_id !== undefined) {
          nextClientId = String(body.client_id || '').replace(/\D/g, '').trim();
        }
        const adminSet = new Set(cfg.dbAdminUids);
        if (Array.isArray(body.admin_uids)) {
          adminSet.clear();
          body.admin_uids.forEach((x) => {
            const c = String(x || '').replace(/\D/g, '');
            if (c) adminSet.add(c);
          });
        }
        if (body.add_admin_uid) {
          const c = String(body.add_admin_uid).replace(/\D/g, '');
          if (c) adminSet.add(c);
        }
        if (body.remove_admin_uid) {
          const c = String(body.remove_admin_uid).replace(/\D/g, '');
          if (c) adminSet.delete(c);
        }
        const nextVal = { client_id: nextClientId, admin_uids: [...adminSet] };
        await sb('settings?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: { key: 'vkid_config', value: nextVal, updated_at: new Date().toISOString() },
        });
        return send(res, 200, { ok: true, ...nextVal });
      }
      return send(res, 405, { ok: false, error: 'Method not allowed' });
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
      const name = String((readBody(req) && readBody(req).name) || 'Внешний софт').trim().slice(0, 80);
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
