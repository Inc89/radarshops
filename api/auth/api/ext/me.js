const { send, sb, cors } = require('../../../../lib/api');

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  try {
    const q = new URL(req.url, 'http://localhost').searchParams;
    const uid = Number(q.get('uid') || 852186094);
    const key = `ext_cabinet_${uid}`;

    const rows = await sb(`settings?key=eq.${encodeURIComponent(key)}&select=value&limit=1`);
    const val = Array.isArray(rows) && rows[0]?.value ? rows[0].value : null;

    if (!val) {
      return send(res, 200, { uid, sync: null, items: [], days: [] });
    }

    return send(res, 200, {
      uid,
      sync: {
        ab_name: val.ab_name || '',
        ab_vkid: val.ab_vkid || '',
        last: val.last_sync || 0,
      },
      items: Array.isArray(val.items) ? val.items : [],
      days: Array.isArray(val.days) ? val.days : [],
    });
  } catch (e) {
    return send(res, 500, { uid: 852186094, sync: null, items: [], days: [], error: e.message });
  }
};
