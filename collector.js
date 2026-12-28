const fs = require('fs');
const path = require('path');
const sb = require('./lib/supabase');

const TOKENS = (() => {
  const raw = [
    process.env.VK_TOKENS || '',
    process.env.VK_TOKEN || '',
    ...Array.from({ length: 8 }, (_, i) => process.env[`VK_TOKEN_${i + 1}`] || ''),
  ]
    .join(',')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(raw)];
})();

const VK_API_V = '5.199';
const GROUPS_PATH = path.join(__dirname, 'data', 'groups.json');
const SHOPS_PATH = path.join(__dirname, 'data', 'shops.json');
const IS_LOOP = process.argv.includes('--loop');
const SHARD_TOTAL = Math.max(1, parseInt(process.env.SHARD_TOTAL || '1', 10) || 1);
const SHARD_INDEX = Math.min(SHARD_TOTAL - 1, Math.max(0, parseInt(process.env.SHARD_INDEX || '0', 10) || 0));
const COLLECT_MODE = String(process.env.COLLECT_MODE || 'all').toLowerCase(); // 'discover' | 'collect' | 'all'

if (!TOKENS.length) {
  console.error('Ошибка: не задан VK_TOKEN / VK_TOKENS.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tokenCursor = SHARD_INDEX % TOKENS.length;

function nextToken() {
  const t = TOKENS[tokenCursor % TOKENS.length];
  tokenCursor = (tokenCursor + 1) % TOKENS.length;
  return t;
}

// Задержка под лимит ~3 req/s на один токен ВК с учётом числа параллельных шардов
const REQ_DELAY_MS = COLLECT_MODE === 'collect'
  ? Math.max(360, Math.round(390 * (SHARD_TOTAL / TOKENS.length)))
  : 380;

async function vk(method, params = {}, attempt = 0) {
  const token = nextToken();
  const url = new URL(`https://api.vk.com/method/${method}`);
  url.searchParams.set('access_token', token);
  url.searchParams.set('v', VK_API_V);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }
  const res = await fetch(url);
  const json = await res.json();
  if (json.error) {
    if ((json.error.error_code === 6 || json.error.error_code === 10) && attempt < 4) {
      await sleep(600 * (attempt + 1) + Math.floor(Math.random() * 250));
      return vk(method, params, attempt + 1);
    }
    throw new Error(`VK API ${method}: [${json.error.error_code}] ${json.error.error_msg}`);
  }
  return json.response;
}

function decodeVkAway(rawUrl = '') {
  try {
    if (/vk\.(?:com|ru)\/away\.php/i.test(rawUrl)) {
      const u = new URL(rawUrl);
      return u.searchParams.get('to') || rawUrl;
    }
  } catch {}
  return rawUrl;
}

function extractProductFromPost(text = '', attachments = []) {
  const urls = [];
  const rx = /https?:\/\/[^\s"'<>]+/gi;
  for (const m of text.matchAll(rx)) urls.push(decodeVkAway(m[0]));
  for (const att of attachments) {
    if (att.type === 'link' && att.link?.url) urls.push(decodeVkAway(att.link.url));
    if (att.type === 'video' && att.video?.description) {
      for (const m of att.video.description.matchAll(rx)) urls.push(decodeVkAway(m[0]));
    }
  }
  const ozonUrl = urls.find((u) => /ozon\.ru/i.test(u));
  if (ozonUrl) {
    const skuMatch = ozonUrl.match(/-(\d{5,14})\/?(?:\?|$)/) || ozonUrl.match(/\/product\/[^/]*?(\d{5,14})/);
    const tMatch = ozonUrl.match(/ozon\.ru\/t\/([A-Za-z0-9_-]+)/i);
    const sku = skuMatch ? skuMatch[1] : (tMatch ? `t/${tMatch[1]}` : ozonUrl.slice(-12));
    return {
      source: 'ozon',
      ozonUrl,
      sku,
      akey: sku,
      title: '',
      price: 0,
      old_price: 0,
      marketCat: '',
    };
  }

  for (const att of attachments) {
    if (att.type === 'market' && att.market) {
      const m = att.market;
      const key = `vk-${m.owner_id}_${m.id}`;
      return {
        source: 'vk_shop',
        ozonUrl: `https://vk.com/product${m.owner_id}_${m.id}`,
        sku: key,
        akey: key,
        title: m.title || '',
        price: m.price?.amount ? Math.round(Number(m.price.amount) / 100) : 0,
        old_price: m.price?.old_amount ? Math.round(Number(m.price.old_amount) / 100) : 0,
        marketCat: m.category?.name || '',
      };
    }
  }
  return null;
}

function detectKind(attachments = []) {
  for (const att of attachments) {
    if (att.type === 'video' && att.video) {
      if (att.video.type === 'short_video' || att.video.is_clip || (att.video.duration && att.video.duration <= 180 && att.video.width && att.video.height && att.video.height >= att.video.width)) {
        return 'clip';
      }
    }
  }
  return 'post';
}

function extractMedia(attachments = []) {
  const media = [];
  for (const att of attachments) {
    if (att.type === 'photo' && att.photo?.sizes?.length) {
      const best = [...att.photo.sizes].sort((a, b) => b.width - a.width)[0]?.url;
      if (best) media.push(best);
    } else if (att.type === 'link' && att.link?.photo?.sizes?.length) {
      const best = [...att.link.photo.sizes].sort((a, b) => b.width - a.width)[0]?.url;
      if (best) media.push(best);
    } else if (att.type === 'market' && att.market?.thumb_photo) {
      media.push(att.market.thumb_photo);
    } else if (att.type === 'video' && att.video?.image?.length) {
      const best = [...att.video.image].sort((a, b) => b.width - a.width)[0]?.url;
      if (best) media.push(best);
    }
  }
  return [...new Set(media)].slice(0, 10);
}

const CATEGORY_RULES = [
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

function detectCategory(title = '', text = '', marketCat = '') {
  const hay = `${marketCat} ${title} ${text}`;
  for (const [cat, rx] of CATEGORY_RULES) {
    if (rx.test(hay)) return cat;
  }
  return 'Другое';
}

function calcPot({ sn, boost, viral, age_h, n_auth = 1, rating = 0 }) {
  const sScore = Math.min(35, (sn / 2000) * 35);
  const bScore = Math.min(20, (boost / 10) * 20);
  const vScore = Math.min(15, (viral / 50) * 15);
  const fScore = Math.max(0, 10 - (age_h / 72) * 10);
  const aScore = Math.min(10, n_auth * 2);
  const rScore = rating ? (rating / 5) * 10 : 5;
  return Math.round(sScore + bScore + vScore + fScore + aScore + rScore);
}

function calcPower({ sn, boost, viral, err, age_h }) {
  const snLog = Math.min(40, (Math.log10(Math.max(1, sn)) / 4) * 40);
  const boostScore = Math.min(20, (boost / 8) * 20);
  const viralScore = Math.min(20, (viral / 40) * 20);
  const errScore = Math.min(10, (err / 2) * 10);
  const freshScore = Math.max(0, 10 - (age_h / 72) * 10);
  return Math.min(100, Math.max(1, Math.round(snLog + boostScore + viralScore + errScore + freshScore)));
}

function calcReaction(err) {
  if (err >= 2.0) return 'огонь';
  if (err >= 0.8) return 'высокая';
  if (err >= 0.25) return 'средняя';
  return 'слабая';
}

function buildShopRecord({ post, gid, gName, members, ch, prod, prev, now }) {
  const postUrl = `wall-${gid}_${post.id}`;
  const age_h = Math.max(0.1, (now - post.date) / 3600);
  const views = post.views?.count || 0;
  const likes = post.likes?.count || 0;
  const comments = post.comments?.count || 0;
  const reposts = post.reposts?.count || 0;
  const safeMembers = members || 1;

  const sd = Math.round(views / age_h);
  let sn = sd;
  const prevTs = prev?.last_ts || prev?._last_ts;
  if (prev && prevTs && now > prevTs) {
    const dtH = Math.max(0.1, (now - prevTs) / 3600);
    sn = Math.max(0, Math.round((views - (prev.views || 0)) / dtH));
  }

  const boost = sd > 0 ? Number((sn / Math.max(1, sd)).toFixed(1)) : 1;
  const viral = Number((views / Math.max(1, safeMembers)).toFixed(1));
  const err = views > 0 ? Number((((likes + comments + reposts) / views) * 100).toFixed(2)) : 0;
  const reaction = calcReaction(err);
  const hot = sn >= 300 && sn >= sd * 2 ? 1 : 0;
  const pot = calcPot({ sn, boost, viral, age_h });
  const power = calcPower({ sn, boost, viral, err, age_h });
  const firstLine = (post.text || '').split('\n')[0].trim().slice(0, 120);
  const media = extractMedia(post.attachments);
  const kind = detectKind(post.attachments);
  const title = prev?.title || prod.title || firstLine || `Товар ${prod.source === 'vk_shop' ? 'VK' : 'Ozon'} #${prod.sku}`;
  const category = detectCategory(title, post.text, prod.marketCat);

  return {
    url: postUrl,
    img: media[0] || prev?.img || '',
    pot,
    hot,
    sn,
    sd,
    boost,
    views,
    likes,
    comments,
    reposts,
    viral,
    age_h: Number(age_h.toFixed(1)),
    date: post.date,
    title,
    typ: prev?.typ || (prod.source === 'vk_shop' ? 'VK Shops' : 'Товар Ozon'),
    head: firstLine,
    price: prev?.price || prod.price || 0,
    old_price: prev?.old_price || prod.old_price || 0,
    rating: prev?.rating || 0,
    reviews: prev?.reviews || 0,
    n_auth: prev?.n_auth || 1,
    akey: prod.akey,
    sku: prod.sku,
    grp: gName || prev?.grp || `club${gid}`,
    members: safeMembers,
    chart: prev?.chart || ch.chart || 0,
    chart_stage: prev?.chart_stage || ch.chart_stage || '',
    measures: (prev?.measures || 0) + 1,
    last_ts: now,
    stock: prev?.stock ?? null,
    stock_updated_at: prev?.stock_updated_at ?? 0,
    kind,
    source: prod.source,
    category,
    frames: media.length || 1,
    media,
    full_text: post.text || '',
    err,
    reaction,
    power,
    deleted: false,
    vk_deleted_at: null,
  };
}

async function discoverGroups(groupsSet) {
  const queries = [
    'ozon.ru/product',
    'ozon.ru/t/',
    'adb-direct',
    'utm_source=vk',
    'vk.com/product',
    'ozon.ru erid',
    'шопс ozon',
    'ozon скидка',
  ];
  const newlyFound = [];
  const discoveredPosts = [];
  for (const q of queries) {
    let start_from = '';
    for (let page = 0; page < 10; page++) {
      try {
        const params = { q, count: 200, extended: 1 };
        if (start_from) params.start_from = start_from;
        const res = await vk('newsfeed.search', params);
        const searchGroups = new Map((res.groups || []).map((g) => [String(g.id), g]));
        for (const item of res.items || []) {
          if (item.owner_id && item.owner_id < 0) {
            const gid = String(Math.abs(item.owner_id));
            if (!groupsSet.has(gid)) {
              groupsSet.add(gid);
              newlyFound.push(gid);
            }
            const prod = extractProductFromPost(item.text, item.attachments);
            if (prod) {
              discoveredPosts.push({ post: item, gid, gMeta: searchGroups.get(gid), prod });
            }
          }
        }
        start_from = res.next_from || '';
        await sleep(380);
        if (!start_from) break;
      } catch (e) {
        console.error(`Поиск "${q}":`, e.message);
        break;
      }
    }
  }
  console.log(`discoverGroups: новых групп=${newlyFound.length}, прямых постов из поиска=${discoveredPosts.length}`);
  return { newlyFound, discoveredPosts };
}

async function fetchGroupsMeta(ids) {
  const meta = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    try {
      const res = await vk('groups.getById', {
        group_ids: chunk.join(','),
        fields: 'members_count',
      });
      const list = res.groups || (Array.isArray(res) ? res : []);
      for (const g of list) {
        if (g && g.id) meta.set(String(g.id), g);
      }
      await sleep(380);
    } catch (e) {
      console.error(`Ошибка пакетного groups.getById (${i}..${i + chunk.length}):`, e.message);
      await sleep(500);
    }
  }
  return meta;
}

async function fetchChartFromAdBlogger() {
  const entries = [];
  try {
    const html = await fetch('https://adbloggers-landing.ktsprod.ru/').then((r) => r.text());
    const rx = /Cell_root_column-name[^"]*"><div class="Cell_inner___G8H_">([^<]+)<\/div>/g;
    let pos = 1;
    for (const m of html.matchAll(rx)) {
      const name = m[1].trim();
      if (name) entries.push({ name, pos: pos++ });
    }
  } catch (e) {
    console.error('Ошибка загрузки Шопс Чарта:', e.message);
  }
  return entries;
}

async function syncShopsChart(groupsSet, chartMap, dbNameMap) {
  const entries = await fetchChartFromAdBlogger();
  const chartPath = path.join(__dirname, 'data', 'chart_names.json');
  if (fs.existsSync(chartPath)) {
    const local = JSON.parse(fs.readFileSync(chartPath, 'utf8'));
    for (const item of local) entries.push(typeof item === 'string' ? { name: item, pos: 1 } : item);
  }
  console.log(`Найдено в Шопс Чарте: ${entries.length}`);
  const toSave = [];
  let checked = 0;
  for (const entry of entries) {
    checked++;
    const name = entry.name;
    const pos = entry.pos || 1;
    if (!name) continue;
    const known = dbNameMap.get(name.toLowerCase());
    if (known) {
      groupsSet.add(known.id);
      chartMap.set(known.id, { chart: pos, chart_stage: '01.11-31.12.26' });
      if (!known.chart) {
        toSave.push({ id: known.id, name: known.name, members: known.members || 0, chart: pos, chart_stage: '01.11-31.12.26', updated_at: known.updated_at || 0 });
      }
      continue;
    }
    try {
      const res = await vk('groups.search', { q: name, count: 3 });
      await sleep(380);
      const items = res.items || [];
      const exact = items.find((g) => g.name.toLowerCase() === name.toLowerCase()) || items[0];
      if (exact) {
        const gid = String(exact.id);
        groupsSet.add(gid);
        chartMap.set(gid, { chart: pos, chart_stage: '01.11-31.12.26' });
        toSave.push({ id: gid, name: exact.name || name, members: exact.members_count || 0, chart: pos, chart_stage: '01.11-31.12.26', updated_at: 0 });
      }
      if (checked % 250 === 0) console.log(`Поиск чарта: ${checked}/${entries.length} (найдено для сохранения: ${toSave.length})`);
      if (sb.isConfigured() && toSave.length >= 100) {
        await sb.upsertGroups(toSave.splice(0));
      }
    } catch (e) {
      console.error(`Поиск чарта "${name}":`, e.message);
    }
  }
  if (sb.isConfigured() && toSave.length) {
    await sb.upsertGroups(toSave);
  }
}

async function runOnce() {
  console.log(`Старт: mode=${COLLECT_MODE}, shard=${SHARD_INDEX + 1}/${SHARD_TOTAL}, tokens=${TOKENS.length}, delay=${REQ_DELAY_MS}ms`);
  const groupsArr = JSON.parse(fs.readFileSync(GROUPS_PATH, 'utf8'));
  const groupsSet = new Set(groupsArr.map(String));
  const chartMap = new Map();
  const updatedAtMap = new Map();
  const dbNameMap = new Map();
  const groupMetaFromDb = new Map();

  if (sb.isConfigured()) {
    const dbGroups = await sb.getGroups();
    for (const g of dbGroups) {
      const id = String(g.id);
      groupsSet.add(id);
      if (g.chart > 0) chartMap.set(id, { chart: g.chart, chart_stage: g.chart_stage || '' });
      updatedAtMap.set(id, g.updated_at || 0);
      if (g.name) dbNameMap.set(g.name.toLowerCase(), g);
      groupMetaFromDb.set(id, g);
    }
  }

  let byUrl = new Map();
  const groupShopUrls = new Map();
  if (sb.isConfigured()) {
    byUrl = await sb.getShopsMap();
    for (const [u, s] of byUrl.entries()) {
      const m = u.match(/^wall-(\d+)_/);
      if (m) {
        if (!groupShopUrls.has(m[1])) groupShopUrls.set(m[1], []);
        groupShopUrls.get(m[1]).push({ url: u, date: s.date || 0 });
      }
    }
  } else if (fs.existsSync(SHOPS_PATH)) {
    const existing = JSON.parse(fs.readFileSync(SHOPS_PATH, 'utf8')).filter((x) => x._last_ts);
    byUrl = new Map(existing.map((item) => [item.url, item]));
  }

  const now = Math.floor(Date.now() / 1000);
  const hourTs = Math.floor(now / 3600) * 3600;

  if (COLLECT_MODE === 'discover' || COLLECT_MODE === 'all') {
    if (process.env.SYNC_CHART === '1' || IS_LOOP) {
      await syncShopsChart(groupsSet, chartMap, dbNameMap);
    }
    const { newlyFound, discoveredPosts } = await discoverGroups(groupsSet);
    const sortedAll = [...groupsSet].sort((a, b) => {
      const aUpd = updatedAtMap.get(a) || 0;
      const bUpd = updatedAtMap.get(b) || 0;
      if (aUpd !== bUpd) return aUpd - bUpd;
      return a.localeCompare(b);
    });
    fs.writeFileSync(GROUPS_PATH, JSON.stringify(sortedAll, null, 2), 'utf8');

    if (sb.isConfigured() && newlyFound.length) {
      const meta = await fetchGroupsMeta(newlyFound);
      const newRows = newlyFound.map((gid) => {
        const g = meta.get(gid);
        const ch = chartMap.get(gid) || { chart: 0, chart_stage: '' };
        return g
          ? { id: gid, name: g.name || '', members: g.members_count || 0, chart: ch.chart, chart_stage: ch.chart_stage, updated_at: 0 }
          : { id: gid, name: '', members: 0, chart: ch.chart, chart_stage: ch.chart_stage, updated_at: 0 };
      });
      if (newRows.length) {
        await sb.upsertGroups(newRows);
        console.log(`Сохранено новых найденных групп в Supabase: ${newRows.length}`);
      }
    }

    if (discoveredPosts.length && sb.isConfigured()) {
      const directShops = [];
      const directSnaps = [];
      const seenPost = new Set();
      for (const dp of discoveredPosts) {
        const age_h = Math.max(0.1, (now - dp.post.date) / 3600);
        if (age_h > 720) continue;
        const postUrl = `wall-${dp.gid}_${dp.post.id}`;
        if (seenPost.has(postUrl)) continue;
        seenPost.add(postUrl);
        const dbG = groupMetaFromDb.get(dp.gid);
        const gName = dp.gMeta?.name || dbG?.name || '';
        const members = dp.gMeta?.members_count || dbG?.members || 1;
        const ch = chartMap.get(dp.gid) || { chart: 0, chart_stage: '' };
        const shopObj = buildShopRecord({
          post: dp.post,
          gid: dp.gid,
          gName,
          members,
          ch,
          prod: dp.prod,
          prev: byUrl.get(postUrl),
          now,
        });
        byUrl.set(postUrl, shopObj);
        directShops.push(shopObj);
        directSnaps.push({
          shop_url: postUrl,
          ts: hourTs,
          views: shopObj.views,
          likes: shopObj.likes,
          comments: shopObj.comments,
          reposts: shopObj.reposts,
        });
      }
      if (directShops.length) {
        await sb.upsertShops(directShops);
        await sb.insertSnapshots(directSnaps);
        console.log(`Прямое сохранение шопсов из поиска: ${directShops.length}`);
      }
    }

    if (COLLECT_MODE === 'discover') {
      console.log('Режим discover завершён.');
      return;
    }
  }

  // Детерминированная сортировка групп одинакова во всех шардах
  const allGroups = [...groupsSet].sort((a, b) => {
    const aUpd = updatedAtMap.get(a) || 0;
    const bUpd = updatedAtMap.get(b) || 0;
    if (aUpd !== bUpd) return aUpd - bUpd;
    const aChart = chartMap.has(a) ? 1 : 0;
    const bChart = chartMap.has(b) ? 1 : 0;
    if (bChart !== aChart) return bChart - aChart;
    return a.localeCompare(b);
  });

  const shardGroups = SHARD_TOTAL > 1
    ? allGroups.filter((_, idx) => idx % SHARD_TOTAL === SHARD_INDEX)
    : allGroups;

  const groupMetaMap = await fetchGroupsMeta(shardGroups);
  const startTime = Date.now();
  const MAX_RUN_MS = Number(process.env.MAX_RUN_MS || 45 * 60 * 1000);
  console.log(`[${new Date().toLocaleTimeString('ru-RU')}] Шард ${SHARD_INDEX + 1}/${SHARD_TOTAL}: групп для обхода = ${shardGroups.length} (из ${allGroups.length})`);

  const updatedGroups = [];
  const updatedShops = [];
  const newSnapshots = [];

  let processed = 0;
  let foundShops = 0;
  for (const groupId of shardGroups) {
    processed++;
    if (!IS_LOOP && Date.now() - startTime > MAX_RUN_MS) {
      console.log(`Шард ${SHARD_INDEX + 1}: достигнут лимит ${Math.round(MAX_RUN_MS / 60000)} мин, сохраняем прогресс.`);
      break;
    }
    try {
      const g = groupMetaMap.get(String(groupId));
      if (!g) continue;

      const ch = chartMap.get(String(g.id)) || { chart: 0, chart_stage: '' };
      updatedGroups.push({
        id: String(g.id),
        name: g.name || '',
        members: g.members_count || 0,
        chart: ch.chart,
        chart_stage: ch.chart_stage,
        updated_at: now,
      });

      const lastUpdated = updatedAtMap.get(String(g.id)) || 0;
      const wall = await vk('wall.get', {
        owner_id: -g.id,
        count: lastUpdated > 0 ? 25 : 40,
      });
      await sleep(REQ_DELAY_MS);

      const wallItems = wall.items || [];
      const seenWallUrls = new Set();
      let oldestNonPinnedDate = now;

      for (const post of wallItems) {
        if (!post.is_pinned && post.date && post.date < oldestNonPinnedDate) {
          oldestNonPinnedDate = post.date;
        }
        const age_h = Math.max(0.1, (now - post.date) / 3600);
        if (age_h > 720) {
          if (post.is_pinned) continue;
          break;
        }

        const prod = extractProductFromPost(post.text, post.attachments);
        if (!prod) continue;

        const postUrl = `wall-${g.id}_${post.id}`;
        seenWallUrls.add(postUrl);
        const shopObj = buildShopRecord({
          post,
          gid: g.id,
          gName: g.name,
          members: g.members_count || 1,
          ch,
          prod,
          prev: byUrl.get(postUrl),
          now,
        });

        byUrl.set(postUrl, shopObj);
        updatedShops.push(shopObj);
        newSnapshots.push({
          shop_url: postUrl,
          ts: hourTs,
          views: shopObj.views,
          likes: shopObj.likes,
          comments: shopObj.comments,
          reposts: shopObj.reposts,
        });
        foundShops++;
      }

      const prevList = groupShopUrls.get(String(g.id)) || [];
      for (const ps of prevList) {
        if (ps.date > oldestNonPinnedDate && !seenWallUrls.has(ps.url)) {
          const prevObj = byUrl.get(ps.url);
          if (prevObj && !prevObj.deleted) {
            updatedShops.push({
              ...prevObj,
              deleted: true,
              vk_deleted_at: now,
              last_ts: now,
            });
          }
        }
      }

      if (processed % 50 === 0) {
        console.log(`[Шард ${SHARD_INDEX + 1}] Прогресс: ${processed}/${shardGroups.length} групп | Шопсов: ${foundShops} | В очереди: ${updatedShops.length}`);
      }

      if (sb.isConfigured() && (updatedShops.length >= 50 || processed % 50 === 0)) {
        await sb.upsertGroups(updatedGroups.splice(0));
        await sb.upsertShops(updatedShops.splice(0));
        await sb.insertSnapshots(newSnapshots.splice(0));
      }
    } catch (err) {
      console.error(`[Шард ${SHARD_INDEX + 1}] Ошибка по группе ${groupId}:`, err.message);
      await sleep(500);
    }
  }

  if (sb.isConfigured()) {
    await sb.upsertGroups(updatedGroups);
    await sb.upsertShops(updatedShops);
    await sb.insertSnapshots(newSnapshots);
    console.log(`Шард ${SHARD_INDEX + 1} завершён! Обработано групп: ${processed}/${shardGroups.length}, найдено/обновлено шопсов: ${foundShops}`);
  } else {
    const result = [...byUrl.values()].sort((a, b) => b.pot - a.pot);
    fs.writeFileSync(SHOPS_PATH, JSON.stringify(result, null, 2), 'utf8');
    console.log(`Готово! Сохранено шопсов в JSON: ${result.length}`);
  }
}

async function main() {
  do {
    try {
      await runOnce();
    } catch (e) {
      console.error('Ошибка цикла:', e.message);
    }
    if (IS_LOOP) {
      console.log('Пауза 60 сек перед следующим циклом...');
      await sleep(60000);
    }
  } while (IS_LOOP);
}

main();
