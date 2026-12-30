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

module.exports = async (req, res) => {
  try {
    const action = new URL(req.url, 'http://localhost').searchParams.get('action') || '';

    // Вход по ADMIN_TOKEN или cookie
    if (action === 'login' && req.method === 'POST') {
      cors(res);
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
