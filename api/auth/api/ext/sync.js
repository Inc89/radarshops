const { send, sb, cors } = require('../../../../lib/api');

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  return body || {};
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'POST') {
    return send(res, 405, { ok: false, error: 'Method not allowed' });
  }

  try {
    const body = readBody(req);
    const items = Array.isArray(body.items) ? body.items : [];
    const acc = body.account || {};
    const uid = 852186094;
    const key = `ext_cabinet_${uid}`;
    const nowSec = Math.floor(Date.now() / 1000);
    const todayMsk = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);

    let prevDays = [];
    try {
      const existing = await sb(`settings?key=eq.${key}&select=value&limit=1`);
      if (Array.isArray(existing) && existing[0]?.value?.days) {
        prevDays = Array.isArray(existing[0].value.days) ? existing[0].value.days : [];
      }
    } catch {}

    let predicted = 0;
    let orders = 0;
    let clicks = 0;
    for (const p of items) {
      predicted += Number(p.predicted || 0);
      orders += Number(p.orders || 0);
      clicks += Number(p.clicks || 0);
    }

    const daysMap = new Map(prevDays.map((d) => [d.day, d]));
    daysMap.set(todayMsk, { day: todayMsk, predicted: Math.round(predicted), orders, clicks });
    const days = [...daysMap.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-60);

    const value = {
      uid,
      ab_vkid: acc.vkid ? String(acc.vkid) : '',
      ab_name: acc.name ? String(acc.name) : '',
      ver: body.ver ? String(body.ver) : '',
      last_sync: nowSec,
      items,
      days,
    };

    await sb('settings?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: { key, value, updated_at: new Date().toISOString() },
    });

    return send(res, 200, { ok: true, count: items.length, last: nowSec });
  } catch (e) {
    return send(res, 500, { ok: false, error: e.message });
  }
};
