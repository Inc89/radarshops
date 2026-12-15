const fs = require('fs');
const path = require('path');
const sb = require('./lib/supabase');

const VK_TOKEN = process.env.VK_TOKEN || '';
const VK_API_V = '5.199';
const MPSTATS_MP_AUTH = (process.env.MPSTATS_MP_AUTH || '').trim();
let mpAuthInvalid = false;
const GROUPS_PATH = path.join(__dirname, 'data', 'groups.json');
const SHOPS_PATH = path.join(__dirname, 'data', 'shops.json');
const IS_LOOP = process.argv.includes('--loop');

if (!VK_TOKEN) {
  console.error('Ошибка: не задан VK_TOKEN.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchOzonWarehouses(skus) {
  const result = new Map();
  if (!MPSTATS_MP_AUTH || mpAuthInvalid) return result;
  const numSkus = [...new Set(skus.filter((s) => /^\d+$/.test(String(s))).map((s) => Number(s)))];
  if (!numSkus.length) return result;

  for (let i = 0; i < numSkus.length; i += 50) {
    if (mpAuthInvalid) break;
    const chunk = numSkus.slice(i, i + 50);
    try {
      const res = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/warehouses', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `mp_auth=${MPSTATS_MP_AUTH}`,
        },
        body: JSON.stringify({ skus: chunk }),
      });
      if (res.status === 401 || res.status === 403) {
        mpAuthInvalid = true;
        console.error(`MPSTATS ${res.status}: кука MPSTATS_MP_AUTH истекла или невалидна — обновите секрет!`);
        break;
      }
      if (!res.ok) {
        console.error(`MPSTATS warehouses HTTP ${res.status}`);
        await sleep(500);
        continue;
      }
      const json = await res.json();
      const data = json?.data || {};
      for (const [skuKey, entry] of Object.entries(data)) {
        const stocks = entry?.stocks;
        if (!stocks) continue;
        const fbs = Number(stocks.fbs || 0);
        const fbo = Array.isArray(stocks.fbo) ? stocks.fbo.reduce((sum, item) => sum + Number(item?.count || 0), 0) : 0;
        result.set(String(skuKey), fbs + fbo);
      }
      await sleep(350);
    } catch (e) {
      console.error('Ошибка MPSTATS warehouses:', e.message);
      await sleep(500);
    }
  }
  return result;
}

async function fillStocksForBatch(shops, now) {
  if (!MPSTATS_MP_AUTH || mpAuthInvalid || !shops.length) return;
  const staleBefore = now - 12 * 3600;
  const needSkus = shops
    .filter((s) => /^\d+$/.test(String(s.sku || '')) && (s.stock === null || s.stock === undefined || (s.stock_updated_at || 0) < staleBefore))
    .map((s) => s.sku);
  if (!needSkus.length) return;
  const stocksMap = await fetchOzonWarehouses(needSkus);
  for (const s of shops) {
    if (stocksMap.has(String(s.sku))) {
      s.stock = stocksMap.get(String(s.sku));
      s.stock_updated_at = now;
    }
  }
}

async function enrichExistingStocks(now, deadlineMs) {
  if (!sb.isConfigured() || !MPSTATS_MP_AUTH || mpAuthInvalid) return;
  const staleBefore = now - 12 * 3600;
  const skus = await sb.getNumericSkusNeedingStock(staleBefore, 10000);
  if (!skus.length) {
    console.log('Остатки: все числовые SKU в базе уже актуальны.');
    return;
  }
  console.log(`Остатки: найдено ${skus.length} SKU для обновления через MPSTATS...`);
  let updatedCount = 0;
  for (let i = 0; i < skus.length; i += 50) {
    if (mpAuthInvalid || Date.now() > deadlineMs) break;
    const chunk = skus.slice(i, i + 50);
    const stocksMap = await fetchOzonWarehouses(chunk);
    for (const [sku, stock] of stocksMap.entries()) {
      await sb.updateStockBySku(sku, stock, now);
      updatedCount++;
    }
    if ((i / 50 + 1) % 10 === 0) {
      console.log(`Остатки прогресс: проверено ${Math.min(i + 50, skus.length)}/${skus.length} SKU | обновлено: ${updatedCount}`);
    }
  }
  console.log(`Остатки завершены: обновлено ${updatedCount} уникальных SKU.`);
}

async function vk(method, params = {}) {
  const url = new URL(`https://api.vk.com/method/${method}`);
  url.searchParams.set('access_token', VK_TOKEN);
  url.searchParams.set('v', VK_API_V);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }
  const res = await fetch(url);
  const json = await res.json();
  if (json.error) {
    throw new Error(`VK API ${method}: [${json.error.error_code}] ${json.error.error_msg}`);
  }
  return json.response;
}

function extractOzonSku(text = '', attachments = []) {
  const urls = [];
  const rx = /https?:\/\/(?:www\.)?ozon\.ru\/[^\s"'<>]+/gi;
  for (const m of text.matchAll(rx)) urls.push(m[0]);
  for (const att of attachments) {
    if (att.type === 'link' && att.link?.url) urls.push(att.link.url);
  }
  const ozonUrl = urls.find((u) => /ozon\.ru/i.test(u));
  if (!ozonUrl) return null;
  const skuMatch = ozonUrl.match(/-(\d{6,12})\/?(?:\?|$)/) || ozonUrl.match(/\/product\/[^/]*?(\d{6,12})/);
  return {
    ozonUrl,
    sku: skuMatch ? skuMatch[1] : ozonUrl.slice(-12),
  };
}

function pickImage(attachments = []) {
  for (const att of attachments) {
    if (att.type === 'photo' && att.photo?.sizes?.length) {
      return [...att.photo.sizes].sort((a, b) => b.width - a.width)[0].url;
    }
    if (att.type === 'link' && att.link?.photo?.sizes?.length) {
      return [...att.link.photo.sizes].sort((a, b) => b.width - a.width)[0].url;
    }
  }
  return '';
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

async function discoverGroups(groupsSet) {
  const queries = ['ozon.ru/t/', 'ozon.ru/product', 'ozon.ru'];
  const newlyFound = [];
  for (const q of queries) {
    let start_from = '';
    for (let page = 0; page < 10; page++) {
      try {
        const params = { q, count: 200 };
        if (start_from) params.start_from = start_from;
        const res = await vk('newsfeed.search', params);
        for (const item of res.items || []) {
          if (item.owner_id && item.owner_id < 0) {
            const gid = String(Math.abs(item.owner_id));
            if (!groupsSet.has(gid)) {
              groupsSet.add(gid);
              newlyFound.push(gid);
            }
          }
        }
        start_from = res.next_from || '';
        await sleep(450);
        if (!start_from) break;
      } catch (e) {
        console.error(`Поиск ${q}:`, e.message);
        break;
      }
    }
  }
  console.log(`discoverGroups: найдено новых групп = ${newlyFound.length}`);
  return newlyFound;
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
      await sleep(450);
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
      await sleep(450);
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
  const groupsArr = JSON.parse(fs.readFileSync(GROUPS_PATH, 'utf8'));
  const groupsSet = new Set(groupsArr.map(String));
  const chartMap = new Map();
  const updatedAtMap = new Map();
  const dbNameMap = new Map();

  if (sb.isConfigured()) {
    const dbGroups = await sb.getGroups();
    for (const g of dbGroups) {
      groupsSet.add(String(g.id));
      if (g.chart > 0) chartMap.set(String(g.id), { chart: g.chart, chart_stage: g.chart_stage || '' });
      updatedAtMap.set(String(g.id), g.updated_at || 0);
      if (g.name) dbNameMap.set(g.name.toLowerCase(), g);
    }
  }

  if (process.env.SYNC_CHART === '1' || IS_LOOP) {
    await syncShopsChart(groupsSet, chartMap, dbNameMap);
  }
  const newGroupIds = await discoverGroups(groupsSet);
  const allGroups = [...groupsSet].sort((a, b) => {
    const aUpd = updatedAtMap.get(a) || 0;
    const bUpd = updatedAtMap.get(b) || 0;
    if (aUpd !== bUpd) return aUpd - bUpd;
    const aChart = chartMap.has(a) ? 1 : 0;
    const bChart = chartMap.has(b) ? 1 : 0;
    return bChart - aChart;
  });
  fs.writeFileSync(GROUPS_PATH, JSON.stringify(allGroups, null, 2), 'utf8');

  const groupMetaMap = await fetchGroupsMeta(allGroups);
  if (sb.isConfigured() && newGroupIds.length) {
    const newRows = newGroupIds
      .map((gid) => {
        const g = groupMetaMap.get(gid);
        const ch = chartMap.get(gid) || { chart: 0, chart_stage: '' };
        return g
          ? { id: gid, name: g.name || '', members: g.members_count || 0, chart: ch.chart, chart_stage: ch.chart_stage, updated_at: 0 }
          : null;
      })
      .filter(Boolean);
    if (newRows.length) {
      await sb.upsertGroups(newRows);
      console.log(`Сохранено новых найденных групп в Supabase: ${newRows.length}`);
    }
  }

  let byUrl = new Map();
  if (sb.isConfigured()) {
    byUrl = await sb.getShopsMap();
  } else if (fs.existsSync(SHOPS_PATH)) {
    const existing = JSON.parse(fs.readFileSync(SHOPS_PATH, 'utf8')).filter((x) => x._last_ts);
    byUrl = new Map(existing.map((item) => [item.url, item]));
  }

  const now = Math.floor(Date.now() / 1000);
  const startTime = Date.now();
  const MAX_RUN_MS = Number(process.env.MAX_RUN_MS || 105 * 60 * 1000);
  const WALL_DEADLINE_MS = startTime + Math.max(10 * 60 * 1000, MAX_RUN_MS - 20 * 60 * 1000);
  const TOTAL_DEADLINE_MS = startTime + MAX_RUN_MS;
  console.log(`[${new Date().toLocaleTimeString('ru-RU')}] Групп для обхода: ${allGroups.length}`);

  const updatedGroups = [];
  const updatedShops = [];

  let processed = 0;
  let foundShops = 0;
  for (const groupId of allGroups) {
    processed++;
    if (!IS_LOOP && Date.now() > WALL_DEADLINE_MS) {
      console.log(`Достигнут лимит времени обхода стен, сохраняем прогресс и переходим к остаткам.`);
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
        count: lastUpdated > 0 ? 10 : 30,
      });
      await sleep(450);

      for (const post of wall.items || []) {
        if (lastUpdated > 0 && post.date <= lastUpdated) {
          if (post.is_pinned) continue;
          break;
        }
        const age_h = Math.max(0.1, (now - post.date) / 3600);
        if (age_h > 480) continue;

        const ozon = extractOzonSku(post.text, post.attachments);
        if (!ozon) continue;

        const postUrl = `wall-${g.id}_${post.id}`;
        const prev = byUrl.get(postUrl);
        const views = post.views?.count || 0;
        const likes = post.likes?.count || 0;
        const comments = post.comments?.count || 0;
        const reposts = post.reposts?.count || 0;
        const members = g.members_count || 1;

        const sd = Math.round(views / age_h);
        let sn = sd;
        const prevTs = prev?.last_ts || prev?._last_ts;
        if (prev && prevTs && now > prevTs) {
          const dtH = Math.max(0.1, (now - prevTs) / 3600);
          sn = Math.max(0, Math.round((views - (prev.views || 0)) / dtH));
        }

        const boost = sd > 0 ? Number((sn / Math.max(1, sd)).toFixed(1)) : 1;
        const viral = Number((views / Math.max(1, members)).toFixed(1));
        const hot = sn >= 300 && sn >= sd * 2 ? 1 : 0;
        const pot = calcPot({ sn, boost, viral, age_h });
        const firstLine = (post.text || '').split('\n')[0].trim().slice(0, 120);

        const shopObj = {
          url: postUrl,
          img: pickImage(post.attachments) || prev?.img || '',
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
          title: prev?.title || firstLine || `Товар Ozon #${ozon.sku}`,
          typ: prev?.typ || 'Товар Ozon',
          head: firstLine,
          price: prev?.price || 0,
          old_price: prev?.old_price || 0,
          rating: prev?.rating || 0,
          reviews: prev?.reviews || 0,
          n_auth: prev?.n_auth || 1,
          akey: ozon.sku,
          sku: ozon.sku,
          grp: g.name,
          members,
          chart: prev?.chart || ch.chart || 0,
          chart_stage: prev?.chart_stage || ch.chart_stage || '',
          measures: (prev?.measures || 0) + 1,
          last_ts: now,
          stock: prev?.stock ?? null,
          stock_updated_at: prev?.stock_updated_at ?? 0,
        };

        byUrl.set(postUrl, shopObj);
        updatedShops.push(shopObj);
        foundShops++;
      }

      if (processed % 50 === 0) {
        console.log(`[${new Date().toLocaleTimeString('ru-RU')}] Прогресс: ${processed}/${allGroups.length} групп | Найдено шопсов: ${foundShops} | В очереди на запись: ${updatedShops.length}`);
      }

      if (sb.isConfigured() && (updatedShops.length >= 50 || processed % 50 === 0)) {
        const batchShops = updatedShops.splice(0);
        await fillStocksForBatch(batchShops, now);
        await sb.upsertGroups(updatedGroups.splice(0));
        await sb.upsertShops(batchShops);
        console.log(`Сохранена партия в Supabase (всего шопсов в базе: ${byUrl.size})`);
      }
    } catch (err) {
      console.error(`Ошибка по группе ${groupId}:`, err.message);
      await sleep(500);
    }
  }

  if (sb.isConfigured()) {
    await fillStocksForBatch(updatedShops, now);
    await sb.upsertGroups(updatedGroups);
    await sb.upsertShops(updatedShops);
    await enrichExistingStocks(now, TOTAL_DEADLINE_MS);
    console.log(`Готово! В Supabase сохранено/обновлено шопсов: ${byUrl.size}`);
  } else {
    await fillStocksForBatch([...byUrl.values()], now);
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

