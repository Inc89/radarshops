const fs = require('fs');
const path = require('path');
const url = require('url');
const sb = require('../../lib/supabase');

const DATA_PATH = path.join(process.cwd(), 'data', 'shops.json');

function loadLocalShops() {
  const raw = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  return raw.map((s) => ({
    ...s,
    date: s.date || now - Math.round((s.age_h || 1) * 3600),
  }));
}

module.exports = async (req, res) => {
  const parsed = url.parse(req.url, true);
  const q = parsed.query;
  const pathname = q.__path ? String(q.__path) : parsed.pathname;

  if (pathname === '/auth/login') {
    res.writeHead(302, { Location: '/app/' });
    return res.end();
  }

  if (pathname === '/auth/me') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({
      auth: true,
      uid: 852186094,
      name: 'VK User',
      avatar: '',
      email: '',
      plan: 'trial',
      until: Math.floor(Date.now() / 1000) + 3 * 86400,
      autopay: false,
      card: '',
      price: 1990,
      trial_days: 3,
      pay_ready: false,
    }));
  }

  if (pathname === '/auth/api/stats') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (sb.isConfigured()) {
      try {
        const [shopsAll, groupsAll] = await Promise.all([
          sb.sbFetch('shops?select=age_h,grp,chart,last_ts&limit=100000'),
          sb.sbFetch('groups?select=id,chart&limit=100000'),
        ]);
        const shops24 = shopsAll.filter((s) => s.age_h <= 24);
        const lastTs = shopsAll.reduce((m, s) => Math.max(m, s.last_ts || 0), 0) || Math.floor(Date.now() / 1000);
        return res.end(JSON.stringify({
          updated: lastTs,
          chart_stage: '01.11-31.12.26',
          stats: {
            shops_24h: shops24.length,
            authors_24h: new Set(shops24.map((s) => s.grp)).size,
            found_old_24h: 0,
            tracked: shopsAll.filter((s) => s.age_h <= 480).length,
            total: shopsAll.length,
            site: shopsAll.length,
            groups: groupsAll.length,
            chart_groups: groupsAll.filter((g) => g.chart > 0).length,
          },
        }));
      } catch (e) {
        console.error('Supabase stats err:', e.message);
      }
    }

    const shops = loadLocalShops();
    const groupsPath = path.join(process.cwd(), 'data', 'groups.json');
    const groups = fs.existsSync(groupsPath) ? JSON.parse(fs.readFileSync(groupsPath, 'utf8')) : [];
    return res.end(JSON.stringify({
      updated: Math.floor(Date.now() / 1000),
      chart_stage: '01.11-31.12.26',
      stats: {
        shops_24h: shops.filter((s) => s.age_h <= 24).length,
        authors_24h: new Set(shops.filter((s) => s.age_h <= 24).map((s) => s.grp)).size,
        found_old_24h: 0,
        tracked: shops.length,
        total: shops.length,
        site: shops.length,
        groups: groups.length,
        chart_groups: new Set(shops.filter((s) => s.chart > 0).map((s) => s.grp)).size,
      },
    }));
  }

  if (pathname === '/auth/api/shops') {
    const age = Number(q.age || 0);
    const mem = Number(q.mem || 0);
    const hot = Number(q.hot || 0);
    const viral = Number(q.viral || 0);
    const chart = Number(q.chart || 0);
    const search = String(q.q || '').trim().toLowerCase();
    const sort = String(q.sort || 'p');
    const page = Math.max(1, Number(q.page || 1));
    const perPage = 40;

    let items = [];
    if (sb.isConfigured()) {
      try {
        items = await sb.sbFetch('shops?select=*&limit=10000');
      } catch (e) {
        console.error('Supabase shops err:', e.message);
        items = loadLocalShops();
      }
    } else {
      items = loadLocalShops();
    }

    if (age > 0) items = items.filter((x) => x.age_h <= age * 24);
    if (mem > 0) items = items.filter((x) => x.members > 0 && x.members <= mem);
    if (mem < 0) items = items.filter((x) => x.members >= Math.abs(mem));
    if (hot) items = items.filter((x) => x.hot);
    if (viral) items = items.filter((x) => x.viral >= 10);
    if (chart) items = items.filter((x) => x.chart > 0);
    if (search) {
      items = items.filter(
        (x) =>
          (x.title || '').toLowerCase().includes(search) ||
          (x.head || '').toLowerCase().includes(search) ||
          (x.grp || '').toLowerCase().includes(search) ||
          (x.akey || '').toLowerCase().includes(search)
      );
    }

    const sorters = {
      p: (a, b) => b.pot - a.pot,
      s: (a, b) => b.sn - a.sn,
      v: (a, b) => b.views - a.views,
      x: (a, b) => b.viral - a.viral,
      d: (a, b) => b.sd - a.sd,
      l: (a, b) => b.likes - a.likes,
      a: (a, b) => a.age_h - b.age_h,
    };
    items.sort(sorters[sort] || sorters.p);

    const total = items.length;
    const paged = items.slice((page - 1) * perPage, page * perPage);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ items: paged, total, authors: {} }));
  }

  if (pathname === '/auth/api/ext/me') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({
      ok: true,
      uid: 852186094,
      name: 'VK User',
      shops: [],
      groups: [],
      summary: { income: 0, clicks: 0, orders: 0, posts: 0 },
    }));
  }

  if (pathname === '/auth/api/ext/users') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: true, users: [] }));
  }

  if (pathname === '/auth/api/admin/info') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (sb.isConfigured()) {
      try {
        const groups = await sb.sbFetch('groups?select=id&limit=1000');
        return res.end(JSON.stringify({ groups: groups.map((g) => g.id) }));
      } catch (e) {}
    }
    const groupsPath = path.join(process.cwd(), 'data', 'groups.json');
    const groups = fs.existsSync(groupsPath) ? JSON.parse(fs.readFileSync(groupsPath, 'utf8')) : [];
    return res.end(JSON.stringify({ groups }));
  }

  if (pathname === '/auth/api/admin/groups') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({
      ok: false,
      message: 'Группы автоматически пополняются непрерывным парсером в Supabase.',
    }));
  }

  if (pathname === '/auth/api/csv') {
    let shops = sb.isConfigured() ? await sb.sbFetch('shops?age_h=lte.24&limit=5000') : loadLocalShops().filter((s) => s.age_h <= 24);
    const header = 'url,title,group,members,views,speed_now,boost,viral,pot,price,rating\n';
    const rows = shops
      .map((s) =>
        [
          `https://vk.com/${s.url}`,
          `"${(s.title || '').replace(/"/g, '""')}"`,
          `"${(s.grp || '').replace(/"/g, '""')}"`,
          s.members,
          s.views,
          s.sn,
          s.boost,
          s.viral,
          s.pot,
          s.price || 0,
          s.rating || 0,
        ].join(',')
      )
      .join('\n');
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="radarshops_24h.csv"',
    });
    return res.end('\uFEFF' + header + rows);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
};
