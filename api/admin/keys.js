const crypto = require('crypto');
const { send, sb, cors, requireAdmin, sameSecret, setAdminSession, clearAdminSession } = require('../../lib/api');

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  return body || {};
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
