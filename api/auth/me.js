const crypto = require('crypto');
const {
  cors, send, sb, readCookie,
  USER_COOKIE, PKCE_COOKIE, isSecureReq, signPayload, verifySignedPayload,
  getUserSession, clearUserSession, getVkAuthConfig,
} = require('../../lib/api');

function originOf(req) {
  const host = String((req.headers || {})['x-forwarded-host'] || (req.headers || {}).host || 'radarshops-live.vercel.app');
  const proto = /^localhost(?::|$)|^127\.0\.0\.1(?::|$)/i.test(host) ? 'http' : 'https';
  return `${proto}://${host}`;
}

function safeNext(raw) {
  const s = String(raw || '').trim();
  if (!s.startsWith('/') || s.startsWith('//')) return '/app/';
  return s;
}

function redirect(res, loc, cookies) {
  res.statusCode = 302;
  if (cookies && cookies.length) res.setHeader('Set-Cookie', cookies);
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Location', loc);
  res.end();
}

async function saveVkUser(u) {
  try {
    const rows = await sb('settings?key=eq.vk_users&select=value&limit=1');
    const prev = (Array.isArray(rows) && rows[0] && rows[0].value && typeof rows[0].value === 'object') ? rows[0].value : {};
    const nowIso = new Date().toISOString();
    const existing = prev[u.uid] || {};
    const nextMap = {
      ...prev,
      [u.uid]: {
        uid: u.uid,
        name: u.name,
        avatar: u.avatar || existing.avatar || '',
        email: u.email || existing.email || '',
        first_seen: existing.first_seen || nowIso,
        last_seen: nowIso,
      },
    };
    await sb('settings?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: { key: 'vk_users', value: nextMap, updated_at: nowIso },
    });
  } catch (e) {
    console.error('saveVkUser:', e.message);
  }
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }

  try {
    const urlObj = new URL(req.url, 'http://localhost');
    const action = String(urlObj.searchParams.get('action') || '').trim().toLowerCase();
    const origin = originOf(req);
    const redirectUri = `${origin}/auth/vkid/callback`;

    if (action === 'login') {
      const next = safeNext(urlObj.searchParams.get('next'));
      const cfg = await getVkAuthConfig();
      if (!cfg.clientId) {
        return redirect(res, '/app/?auth_err=no_vkid');
      }
      const cv = crypto.randomBytes(48).toString('base64url');
      const st = crypto.randomBytes(24).toString('base64url');
      const challenge = crypto.createHash('sha256').update(cv).digest('base64url');
      const pkceVal = signPayload({ cv, st, next, exp: Math.floor(Date.now() / 1000) + 600 });
      const sec = isSecureReq(req) ? '; Secure' : '';
      const authUrl = new URL('https://id.vk.ru/authorize');
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('client_id', cfg.clientId);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('state', st);
      authUrl.searchParams.set('code_challenge', challenge);
      authUrl.searchParams.set('code_challenge_method', 'S256');
      authUrl.searchParams.set('scope', 'vkid.personal_info');
      return redirect(res, authUrl.toString(), [
        `${PKCE_COOKIE}=${pkceVal}; Path=/; Max-Age=600; HttpOnly${sec}; SameSite=Lax`,
      ]);
    }

    if (action === 'callback') {
      const err = String(urlObj.searchParams.get('error') || '').trim();
      const code = String(urlObj.searchParams.get('code') || '').trim();
      const state = String(urlObj.searchParams.get('state') || '').trim();
      const deviceId = String(urlObj.searchParams.get('device_id') || '').trim();
      const sec = isSecureReq(req) ? '; Secure' : '';
      const clearPkce = `${PKCE_COOKIE}=; Path=/; Max-Age=0; HttpOnly${sec}; SameSite=Lax`;

      if (err) {
        return redirect(res, `/app/?auth_err=${encodeURIComponent(err)}`, [clearPkce]);
      }
      const pkce = verifySignedPayload(readCookie(req, PKCE_COOKIE));
      if (!pkce || !pkce.cv || !pkce.st || pkce.st !== state) {
        return redirect(res, '/app/?auth_err=invalid_state', [clearPkce]);
      }
      if (!code || !deviceId) {
        return redirect(res, '/app/?auth_err=missing_code', [clearPkce]);
      }
      const cfg = await getVkAuthConfig();
      if (!cfg.clientId) {
        return redirect(res, '/app/?auth_err=no_vkid', [clearPkce]);
      }

      const tokenBody = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: pkce.cv,
        client_id: cfg.clientId,
        device_id: deviceId,
        redirect_uri: redirectUri,
        state,
      });
      const tokRes = await fetch('https://id.vk.ru/oauth2/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
      });
      const tokData = await tokRes.json().catch(() => ({}));
      if (!tokRes.ok || !tokData.access_token) {
        const msg = tokData.error_description || tokData.error || 'token_exchange';
        return redirect(res, `/app/?auth_err=${encodeURIComponent(String(msg).slice(0, 80))}`, [clearPkce]);
      }

      const infoBody = new URLSearchParams({
        client_id: cfg.clientId,
        access_token: String(tokData.access_token),
      });
      const infoRes = await fetch('https://id.vk.ru/oauth2/user_info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: infoBody.toString(),
      });
      const infoData = await infoRes.json().catch(() => ({}));
      const u = (infoData && infoData.user) || {};
      const uid = String(u.user_id || tokData.user_id || '').replace(/\D/g, '');
      if (!uid) {
        return redirect(res, '/app/?auth_err=no_user_id', [clearPkce]);
      }
      const name = [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || `VK #${uid}`;
      const avatar = String(u.avatar || '');
      const email = String(u.email || '');

      await saveVkUser({ uid, name, avatar, email });

      const userExp = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
      const userCookieVal = signPayload({ uid, name, avatar, exp: userExp });
      const userCookieStr = `${USER_COOKIE}=${userCookieVal}; Path=/; Max-Age=${30 * 24 * 3600}; HttpOnly${sec}; SameSite=Lax`;

      return redirect(res, safeNext(pkce.next), [clearPkce, userCookieStr]);
    }

    if (action === 'logout') {
      clearUserSession(res, req);
      if (req.method === 'POST' || String(req.headers.accept || '').includes('application/json')) {
        return send(res, 200, { ok: true });
      }
      return redirect(res, '/app/');
    }

    const [user, cfg] = await Promise.all([
      Promise.resolve(getUserSession(req)),
      getVkAuthConfig(),
    ]);

    if (!user) {
      return send(res, 200, {
        auth: false,
        uid: null,
        name: '',
        avatar: '',
        is_admin: false,
        vkid_ready: !!cfg.clientId,
      });
    }

    const isAdmin = cfg.adminUids.has(String(user.uid));
    return send(res, 200, {
      auth: true,
      uid: user.uid,
      name: user.name,
      avatar: user.avatar,
      is_admin: isAdmin,
      vkid_ready: !!cfg.clientId,
    });
  } catch (e) {
    return send(res, 500, { auth: false, error: e.message });
  }
};
