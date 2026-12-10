const fs = require('fs');
const path = require('path');
const url = require('url');

const DATA_PATH = path.join(process.cwd(), 'data', 'shops.json');

function loadShops() {
  const raw = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  return raw.map((s) => ({
    ...s,
    date: s.date || now - Math.round((s.age_h || 1) * 3600),
  }));
}

module.exports = (req, res) => {
  const parsed = url.parse(req.url, true);
  const q = parsed.query;
  const pathname = q.__path ? String(q.__path) : parsed.pathname;

  if (pathname === '/' || pathname === '/index.html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(fs.readFileSync(path.join(process.cwd(), 'radarshops_landing.html'), 'utf8'));
  }

  if (pathname === '/app' || pathname === '/app/' || pathname === '/app/index.html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(fs.readFileSync(path.join(process.cwd(), 'radarshops_app.html'), 'utf8'));
  }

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
    const shops = loadShops();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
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
        groups: 24400,
        chart_groups: 2476,
      },
    }));
  }

  if (pathname === '/auth/api/shops') {
    let items = loadShops();
    const age = Number(q.age || 0);
    const mem = Number(q.mem || 0);
    const hot = Number(q.hot || 0);
    const viral = Number(q.viral || 0);
    const chart = Number(q.chart || 0);
    const search = String(q.q || '').trim().toLowerCase();
    const sort = String(q.sort || 'p');
    const page = Math.max(1, Number(q.page || 1));
    const perPage = 40;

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

  if (pathname === '/auth/api/admin/info') {
    const groupsPath = path.join(process.cwd(), 'data', 'groups.json');
    const groups = fs.existsSync(groupsPath) ? JSON.parse(fs.readFileSync(groupsPath, 'utf8')) : [];
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ groups }));
  }

  if (pathname === '/auth/api/admin/groups') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({
      ok: false,
      message: 'На Vercel файловая система только для чтения. Обновите data/groups.json в GitHub-репозитории.',
    }));
  }

  if (pathname === '/auth/api/csv') {
    const shops = loadShops().filter((s) => s.age_h <= 24);
    const header = 'id,url,title,group,members,views,speed_now,boost,viral,pot,price,rating\n';
    const rows = shops
      .map((s) =>
        [
          s.id,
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
