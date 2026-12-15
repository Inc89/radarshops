const { sb } = require('../../../lib/api');

const ENV_MP_AUTH = (process.env.MPSTATS_MP_AUTH || '').trim();
let cache = { ts: 0, mp_auth: '', status: 'missing', rawVal: {} };

async function getMpAuthSetting() {
  const now = Date.now();
  if (now - cache.ts < 30000 && cache.mp_auth) return cache;
  try {
    const rows = await sb('settings?key=eq.mpstats_mp_auth&select=value&limit=1');
    const val = (Array.isArray(rows) && rows[0]?.value) || {};
    const mp = String(val.mp_auth || ENV_MP_AUTH || '').trim();
    cache = { ts: now, mp_auth: mp, status: mp ? (val.status || 'ok') : 'missing', rawVal: val };
    return cache;
  } catch {
    return { ts: now, mp_auth: ENV_MP_AUTH, status: ENV_MP_AUTH ? 'ok' : 'missing', rawVal: {} };
  }
}

async function setMpAuthStatus(status, lastError) {
  if (cache.status === status && !lastError) return;
  cache.status = status;
  cache.ts = Date.now();
  try {
    const nextVal = { ...cache.rawVal, mp_auth: cache.mp_auth, status, last_error: lastError || '' };
    await sb('settings?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: { key: 'mpstats_mp_auth', value: nextVal, updated_at: new Date().toISOString() },
    });
  } catch {}
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') return res.status(204).end();

  const cfg = await getMpAuthSetting();
  if (!cfg.mp_auth) {
    return res.end(JSON.stringify({ ok: false, configured: false, stocks: {} }));
  }
  if (cfg.status === 'expired') {
    return res.end(JSON.stringify({ ok: false, configured: true, authError: true, status: 401, stocks: {} }));
  }

  let rawSkus = [];
  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    if (Array.isArray(body?.skus)) rawSkus = body.skus;
  } else {
    const urlObj = new URL(req.url, 'http://localhost');
    const s = urlObj.searchParams.get('skus') || '';
    if (s) rawSkus = s.split(',');
  }

  const skus = [...new Set(rawSkus.map((s) => String(s).trim()).filter((s) => /^\d+$/.test(s)))].slice(0, 50).map(Number);
  if (!skus.length) {
    return res.end(JSON.stringify({ ok: true, configured: true, stocks: {} }));
  }

  try {
    const r = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/warehouses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `mp_auth=${cfg.mp_auth}`,
      },
      body: JSON.stringify({ skus }),
    });

    if (r.status === 401 || r.status === 403) {
      await setMpAuthStatus('expired', `HTTP ${r.status}: кука истекла или сброшена (${new Date().toLocaleString('ru-RU')})`);
      return res.end(JSON.stringify({ ok: false, configured: true, authError: true, status: r.status, stocks: {} }));
    }
    if (!r.ok) {
      return res.end(JSON.stringify({ ok: false, configured: true, status: r.status, stocks: {} }));
    }

    if (cfg.status !== 'ok') {
      await setMpAuthStatus('ok', '');
    }

    const json = await r.json();
    const data = json?.data || {};
    const stocks = {};
    for (const [skuKey, entry] of Object.entries(data)) {
      const st = entry?.stocks;
      if (!st) continue;
      const fbs = Number(st.fbs || 0);
      const fbo = Array.isArray(st.fbo) ? st.fbo.reduce((sum, item) => sum + Number(item?.count || 0), 0) : 0;
      stocks[String(skuKey)] = fbs + fbo;
    }

    return res.end(JSON.stringify({ ok: true, configured: true, stocks }));
  } catch (e) {
    return res.end(JSON.stringify({ ok: false, configured: true, error: e.message, stocks: {} }));
  }
};
