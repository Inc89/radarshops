const { cors, send, getStats, sb, int, sanitizeQ, ownerPath, ozonUrl, getUserSession, isAdminSession } = require('../../../lib/api');

const CATEGORIES = [
  ['Красота и здоровье', /крем|сыворотк|маск[аи]|шампун|бальзам|помад|тушь|тени|румян|витамин|бад|коллаген|магний|омега|пилюл|капсул|зубн|парфюм|духи|гель для|скраб|эпилятор|космет|уход за|волос|лиц[ао]|ногт|маникюр|массажер|тонометр/i],
  ['Гардероб', /платье|брюки|джинс|куртк|пальто|шуб|пуховик|кофт|свитер|футболк|рубашк|боди|бель[её]|колготк|носк|кроссовк|ботинк|туфл|сумк|рюкзак|шапк|шарф|перчат|одежд|обув|бюстгальтер|пижам|халат/i],
  ['Дом и дача', /швабр|органайзер|постельн|подушк|одеял|плед|штор|полотенц|светильник|лампа|зеркал|коврик|контейнер|посуда|сковород|кастрюл|тарелк|кружк|термос|диффузор|свеч|чистящ|моющее|средство для|от засоров|рассад|семена|теплиц|шланг|садов/i],
  ['Бытовая техника', /пылесос|аэрогриль|мультиварк|блендер|миксер|чайник|кофевар|утюг|отпаривател|фен|выпрямител|увлажнител|обогревател|вентилятор|мясорубк|тостер|микроволнов/i],
  ['Электроника', /наушник|смартфон|телефон|чехол|зарядк|кабель|повербанк|пауэрбанк|колонк|часы|смарт-часы|флешк|роутер|камера|видеорегистратор|штатив|лампа кольцев|микрофон|планшет/i],
  ['Товары для геймеров', /геймер|игров[аоы][ейя]|клавиатур|мыш[ьк]|коврик для мыши|джойстик|геймпад|консол|кресло игровое/i],
  ['Продукты питания', /кофе|чай|шоколад|конфет|печень|орех|м[её]д|специ|приправ|соус|масло|паста|снек|чипс|мармелад|зефир|батончик|напиток|каша|крупа|мука/i],
  ['Детские товары', /детск|игрушк|конструктор|лего|кукл|машинк|коляск|подгузник|памперс|соска|бутылочк|ползунк|комбинезон дет|школьн|рюкзак дет|развивающ|настольн/i],
  ['Товары для животных', /для собак|для кошек|кошач|собач|корм|лоток|наполнител|когтеточк|ошейник|поводок|переноск|лежанк|зоотовар|груминг/i],
  ['Транспорт', /авто|машин|в автомобиль|в салон|антидожд|омывател|полирол|автомобильн|держатель в авто|щетк[аи] стекло|аккумулятор авто|компрессор|домкрат|велосипед|самокат/i],
  ['Ремонт и строительство', /дрель|шуруповерт|отвертк|клей|герметик|краск|кисть|валик|инструмент|рулетк|уровень|паяльник|изолент|скотч|сверл|саморез|дюбел/i],
  ['Спорт и отдых', /гантел|коврик для йоги|фитнес|турник|эспандер|скакалк|палатк|спальник|термобель|удочк|рыбалк|кемпинг|мангал|шампур|рюкзак турист/i],
  ['Хобби и развлечения', /алмазная мозаик|картина по номерам|пряж[аи]|вязани|вышивк|бисер|творчеств|настольная игра|пазл|книг|гитар|музыкальн/i],
  ['Канцелярские товары', /ручк[аи]|тетрад|блокнот|ежедневник|маркер|карандаш|фломастер|папк|степлер|бумага|наклейк|стикер/i],
];

function inferCategory(row) {
  if (row.category && row.category !== 'Другое') return row.category;
  const hay = `${row.title || ''} ${row.head || ''}`;
  for (const [name, rx] of CATEGORIES) {
    if (rx.test(hay)) return name;
  }
  return 'Другое';
}

function readBody(req) {
  let b = req.body;
  if (typeof b === 'string') {
    try { b = JSON.parse(b); } catch { b = {}; }
  }
  return b || {};
}

async function sbPaged(baseQuery, maxPages = 10) {
  const pages = await Promise.all(
    Array.from({ length: maxPages }, (_, i) =>
      sb(`${baseQuery}&limit=1000&offset=${i * 1000}`).catch(() => [])
    )
  );
  const out = [];
  for (const p of pages) {
    if (Array.isArray(p) && p.length) out.push(...p);
  }
  return out;
}

async function handleToday(req, res, isAuthed) {
  const nowSec = Math.floor(Date.now() / 1000);
  const since48h = nowSec - 48 * 3600;
  const since24h = nowSec - 86400;

  // Границы 30 календарных дней по МСК (UTC+3)
  const mskOffset = 3 * 3600;
  const mskDayStartNow = Math.floor((nowSec + mskOffset) / 86400) * 86400 - mskOffset;
  const dayRanges = [];
  for (let i = 29; i >= 0; i--) {
    const start = mskDayStartNow - i * 86400;
    const end = start + 86400;
    const iso = new Date((start + mskOffset) * 1000).toISOString().slice(0, 10);
    dayRanges.push({ day: iso, start, end });
  }

  const [recent48h, hotFeed, dayTotals, dayClips] = await Promise.all([
    sbPaged(`shops?select=url,title,head,grp,members,views,sn,pot,hot,date,price,stock,sku,akey,img&date=gte.${since48h}&order=date.desc`, 6),
    sb(`shops?select=*&date=gte.${since48h}&order=sn.desc&limit=16`).catch(() => []),
    Promise.all(dayRanges.map((r) => sb(`shops?select=url&date=gte.${r.start}&date=lt.${r.end}&limit=1`, { count: true }).catch(() => ({ total: 0 })))),
    Promise.all(dayRanges.map((r) => sb(`shops?select=url&kind=eq.clip&date=gte.${r.start}&date=lt.${r.end}&limit=1`, { count: true }).catch(() => ({ total: 0 })))),
  ]);

  const rows48 = Array.isArray(recent48h) ? recent48h : [];
  const todayRows = rows48.filter((r) => (r.date || 0) >= since24h);
  const prevRows = rows48.filter((r) => (r.date || 0) < since24h);

  const new24h = todayRows.length;
  const prev24h = prevRows.length;
  const delta24h = prev24h > 0 ? Math.round(((new24h - prev24h) / prev24h) * 100) : 0;
  const hotNow = todayRows.filter((r) => r.hot === 1 || (r.sn || 0) >= 300).length;
  const channels24h = new Set(todayRows.map((r) => r.grp).filter(Boolean)).size;
  const recordSn = todayRows.reduce((m, r) => Math.max(m, Number(r.sn || 0)), 0);
  const smallHot = todayRows.filter((r) => (r.hot === 1 || (r.sn || 0) >= 300) && (r.members || 0) > 0 && (r.members || 0) <= 1000).length;
  const smallPct = hotNow > 0 ? Math.round((smallHot / hotNow) * 100) : 0;

  const catToday = new Map();
  const catPrev = new Map();
  for (const r of todayRows) {
    const c = inferCategory(r);
    catToday.set(c, (catToday.get(c) || 0) + 1);
  }
  for (const r of prevRows) {
    const c = inferCategory(r);
    catPrev.set(c, (catPrev.get(c) || 0) + 1);
  }
  const niches = [...catToday.entries()]
    .map(([name, count]) => {
      const prev = catPrev.get(name) || 0;
      const delta_pct = prev > 0 ? Math.round(((count - prev) / prev) * 100) : 100;
      return { name, count, prev, delta_pct };
    })
    .sort((a, b) => b.count - a.count);

  let daysTotal = 0;
  const days = dayRanges.map((r, i) => {
    const total = Number(dayTotals[i]?.total || 0);
    const clips = Math.min(total, Number(dayClips[i]?.total || 0));
    const posts = Math.max(0, total - clips);
    daysTotal += total;
    return { day: r.day, posts, clips, total };
  });

  const bestNiche = niches[0] || { name: 'Все товары', count: 0 };
  const advice = [
    {
      tag: 'РЫНОК · ЛИДЕР ДНЯ',
      title: `Ниша «${bestNiche.name}» — ${bestNiche.count} новых шопсов за 24ч`,
      text: 'Самая активная категория последних суток. Отберите товары с хорошим остатком на складе и скоростью от 300/ч.',
    },
    {
      tag: 'МАЛЕНЬКИЕ КАНАЛЫ',
      title: `${smallPct}% горячих шопсов выходят в каналах до 1 000 подп.`,
      text: 'Небольшие паблики активно пробивают ленту рекомендаций ВК — ищите связки через фильтр «до 1 000».',
    },
    {
      tag: 'ДЕЙСТВУЙТЕ СЕЙЧАС',
      title: `${hotNow} шопсов взлетают прямо сейчас`,
      text: 'Проверяйте остатки Ozon перед запуском, чтобы не сливать трафик на товары, которые заканчиваются.',
    },
  ];

  const feedList = Array.isArray(hotFeed) ? hotFeed : [];
  return send(res, 200, {
    ok: true,
    gated: !isAuthed,
    updated_at: nowSec,
    tiles: {
      new_24h: new24h,
      delta_24h_pct: delta24h,
      hot_now: hotNow,
      channels_24h: channels24h,
      record_growth_hour: recordSn,
    },
    niches,
    days,
    days_total: daysTotal,
    advice,
    feed: isAuthed ? feedList : feedList.slice(0, 6).map((x) => ({ ...x, full_text: '' })),
  });
}

async function handleCategories(req, res) {
  const rows = await sb('shops?select=title,head&order=date.desc&limit=3000').catch(() => []);
  const counts = new Map();
  for (const [name] of CATEGORIES) counts.set(name, 0);
  counts.set('Другое', 0);
  for (const r of Array.isArray(rows) ? rows : []) {
    const c = inferCategory(r);
    counts.set(c, (counts.get(c) || 0) + 1);
  }
  const items = [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  return send(res, 200, { ok: true, items });
}

async function handleProducts(req, res, isAuthed) {
  const q = new URL(req.url, 'http://localhost').searchParams;
  const search = sanitizeQ(q.get('q')).toLowerCase();
  const sort = String(q.get('sort') || 'potential');
  const onlyStock = q.get('only_stock') === '1';
  const day = int(q.get('day'), 0, 0, 365);
  const limit = int(q.get('limit'), 40, 1, 100);
  const offset = int(q.get('offset'), 0, 0, 50000);

  const nowSec = Math.floor(Date.now() / 1000);
  const since24h = nowSec - 86400;
  let filter = 'select=url,sku,akey,title,head,img,price,old_price,stock,stock_updated_at,views,sn,pot,grp,date&order=date.desc';
  if (day > 0) filter += `&date=gte.${nowSec - day * 86400}`;
  const rows = await sbPaged(`shops?${filter}`, 12);

  const byKey = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const key = String(r.sku || r.akey || '').trim();
    if (!key) continue;
    let p = byKey.get(key);
    if (!p) {
      p = {
        key,
        sku: r.sku || key,
        title: r.title || r.head || `Товар #${key}`,
        category: inferCategory(r),
        cover: r.img || '',
        price: r.price > 0 ? r.price : null,
        old_price: r.old_price > 0 ? r.old_price : null,
        stock: r.stock !== undefined && r.stock !== null ? r.stock : null,
        stock_updated_at: r.stock_updated_at || 0,
        ozon_url: ozonUrl(r),
        shops_count: 0,
        communities: new Set(),
        new_24h: 0,
        views: 0,
        max_pot: 0,
        max_sn: 0,
        last_published: 0,
        top_shop_url: r.url,
        top_communities: [],
      };
      byKey.set(key, p);
    }
    p.shops_count++;
    if (r.grp) {
      if (!p.communities.has(r.grp) && p.top_communities.length < 4) p.top_communities.push(r.grp);
      p.communities.add(r.grp);
    }
    if ((r.date || 0) >= since24h) p.new_24h++;
    p.views += Number(r.views || 0);
    if ((r.pot || 0) > p.max_pot) {
      p.max_pot = r.pot || 0;
      p.top_shop_url = r.url;
      if (r.img) p.cover = r.img;
    }
    p.max_sn = Math.max(p.max_sn, r.sn || 0);
    p.last_published = Math.max(p.last_published, r.date || 0);
    if (p.price === null && r.price > 0) p.price = r.price;
    if (p.stock === null && r.stock !== undefined && r.stock !== null) {
      p.stock = r.stock;
      p.stock_updated_at = r.stock_updated_at || 0;
    } else if (r.stock_updated_at && Number(r.stock_updated_at) > (p.stock_updated_at || 0) && r.stock !== undefined && r.stock !== null) {
      p.stock = r.stock;
      p.stock_updated_at = Number(r.stock_updated_at);
    }
  }

  let list = [...byKey.values()].map((p) => {
    const commCount = p.communities.size || 1;
    const potential = Math.min(100, Math.round(p.max_pot * 0.65 + Math.min(25, commCount * 4) + Math.min(10, p.new_24h * 3)));
    return {
      key: p.key,
      sku: p.sku,
      title: p.title,
      category: p.category,
      cover: p.cover,
      price: p.price,
      old_price: p.old_price,
      stock: p.stock,
      stock_updated_at: p.stock_updated_at || 0,
      ozon_url: p.ozon_url,
      shops_count: p.shops_count,
      communities_count: commCount,
      new_24h: p.new_24h,
      views: p.views,
      potential,
      last_published: p.last_published,
      top_shop_url: p.top_shop_url,
      top_communities: p.top_communities,
    };
  });

  if (search) {
    list = list.filter((p) => p.title.toLowerCase().includes(search) || String(p.sku).includes(search));
  }
  if (onlyStock) {
    list = list.filter((p) => p.stock !== null && p.stock > 0);
  }

  const sorters = {
    potential: (a, b) => b.potential - a.potential || b.shops_count - a.shops_count,
    shops: (a, b) => b.shops_count - a.shops_count || b.views - a.views,
    views: (a, b) => b.views - a.views,
    price: (a, b) => (b.price || 0) - (a.price || 0),
    stock: (a, b) => (b.stock ?? -1) - (a.stock ?? -1),
    new: (a, b) => b.last_published - a.last_published,
  };
  list.sort(sorters[sort] || sorters.potential);

  const total = list.length;
  if (!isAuthed) {
    return send(res, 200, { ok: true, gated: true, total, items: list.slice(0, 9) });
  }
  return send(res, 200, { ok: true, gated: false, total, items: list.slice(offset, offset + limit) });
}

async function handleShopDetail(req, res, isAuthed) {
  if (!isAuthed) return send(res, 401, { ok: false, need_auth: true, error: 'Авторизуйтесь через VK ID' });
  const q = new URL(req.url, 'http://localhost').searchParams;
  const shopUrl = String(q.get('url') || '').trim();
  if (!shopUrl) return send(res, 400, { ok: false, error: 'Missing url' });

  const rows = await sb(`shops?url=eq.${encodeURIComponent(shopUrl)}&limit=1`).catch(() => []);
  const item = Array.isArray(rows) && rows[0] ? rows[0] : null;
  if (!item) return send(res, 404, { ok: false, error: 'Shop not found' });

  const nowSec = Math.floor(Date.now() / 1000);
  const ageH = item.date > 0 ? Math.max(0.1, (nowSec - item.date) / 3600) : (item.age_h || 1);
  const err = item.err || (item.views > 0 ? Number((((item.likes + item.comments + item.reposts) / item.views) * 100).toFixed(2)) : 0);
  const reaction = item.reaction || (err >= 2 ? 'огонь' : err >= 0.8 ? 'высокая' : err >= 0.25 ? 'средняя' : 'слабая');
  const power = item.power || Math.min(100, Math.max(1, Math.round((item.pot || 0))));

  let series = await sb(`shop_snapshots?shop_url=eq.${encodeURIComponent(shopUrl)}&order=ts.asc&limit=200`).catch(() => []);
  if (!Array.isArray(series) || series.length < 2) {
    // Если таблица снимков пока пуста для старого шопса — строим аппроксимацию по возрасту и текущим просмотрам
    const pts = [];
    const steps = Math.min(24, Math.max(2, Math.round(ageH)));
    const startTs = item.date > 0 ? item.date : nowSec - steps * 3600;
    for (let i = 0; i <= steps; i++) {
      const ratio = i / steps;
      pts.push({
        ts: Math.round(startTs + ratio * (nowSec - startTs)),
        views: Math.round((item.views || 0) * Math.pow(ratio, 0.85)),
      });
    }
    series = pts;
  }

  let others = [];
  if (item.akey || item.sku) {
    const k = encodeURIComponent(item.sku || item.akey);
    others = await sb(`shops?or=(sku.eq.${k},akey.eq.${k})&url=neq.${encodeURIComponent(shopUrl)}&order=pot.desc&limit=30`).catch(() => []);
  }

  const chRows = item.grp
    ? await sb(`shops?select=url&grp=eq.${encodeURIComponent(item.grp)}&limit=1`, { count: true }).catch(() => ({ total: 1 }))
    : { total: 1 };

  const owner = ownerPath(item.url);
  return send(res, 200, {
    ok: true,
    item: {
      ...item,
      age_h: Number(ageH.toFixed(1)),
      days_left: Math.max(0, Math.ceil(30 - ageH / 24)),
      category: inferCategory(item),
      err,
      reaction,
      power,
      post_url: 'https://vk.com/' + item.url,
      group_url: owner ? 'https://vk.com/' + owner : null,
      ozon_url: ozonUrl(item),
      channel_shops_count: chRows.total || 1,
    },
    series,
    others: Array.isArray(others) ? others : [],
  });
}

async function handleFavorites(req, res, user) {
  if (!user || !user.uid) {
    if (req.method === 'GET') {
      return send(res, 200, { ok: true, need_auth: true, shops: [], products: [], shop_items: [] });
    }
    return send(res, 401, { ok: false, need_auth: true, error: 'Авторизуйтесь через VK ID' });
  }
  const KEY = `favorites_${String(user.uid).replace(/\D/g, '') || 'default'}`;
  const loadList = async () => {
    const rows = await sb(`settings?key=eq.${KEY}&select=value&limit=1`).catch(() => []);
    const val = Array.isArray(rows) && rows[0]?.value ? rows[0].value : { shops: [], products: [] };
    return {
      shops: Array.isArray(val.shops) ? val.shops : [],
      products: Array.isArray(val.products) ? val.products : [],
    };
  };
  const saveList = async (val) => {
    await sb('settings?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: { key: KEY, value: val, updated_at: new Date().toISOString() },
    });
  };

  if (req.method === 'GET') {
    const fav = await loadList();
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (q.get('full') === '1') {
      let shopItems = [];
      if (fav.shops.length) {
        const inList = fav.shops.slice(0, 60).map((u) => `"${String(u).replace(/["\\]/g, '')}"`).join(',');
        shopItems = await sb(`shops?url=in.(${encodeURIComponent(inList)})&order=date.desc`).catch(() => []);
      }
      return send(res, 200, { ok: true, ...fav, shop_items: Array.isArray(shopItems) ? shopItems : [] });
    }
    return send(res, 200, { ok: true, ...fav });
  }

  if (req.method === 'POST') {
    const body = readBody(req);
    const kind = body.kind === 'product' ? 'products' : 'shops';
    const key = String(body.key || '').trim();
    if (!key) return send(res, 400, { ok: false, error: 'Missing key' });
    const fav = await loadList();
    const arr = fav[kind];
    const idx = arr.indexOf(key);
    let added = false;
    if (idx >= 0) {
      arr.splice(idx, 1);
    } else {
      arr.unshift(key);
      if (arr.length > 200) arr.length = 200;
      added = true;
    }
    await saveList(fav);
    return send(res, 200, { ok: true, added, ...fav });
  }

  return send(res, 405, { ok: false, error: 'Method not allowed' });
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  try {
    const user = getUserSession(req);
    const isAuthed = !!user || await isAdminSession(req);
    const urlObj = new URL(req.url, 'http://localhost');
    const p = urlObj.pathname;
    if (p.endsWith('/today')) return await handleToday(req, res, isAuthed);
    if (p.endsWith('/categories')) return await handleCategories(req, res);
    if (p.endsWith('/products')) return await handleProducts(req, res, isAuthed);
    if (p.endsWith('/shop')) return await handleShopDetail(req, res, isAuthed);
    if (p.endsWith('/favorites')) return await handleFavorites(req, res, user);
    return send(res, 200, await getStats());
  } catch (e) {
    send(res, 500, { error: e.message });
  }
};
