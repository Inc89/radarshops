const fs = require('fs');
const path = require('path');

const VK_TOKEN = process.env.VK_TOKEN || '';
const VK_API_V = '5.199';
const GROUPS_PATH = path.join(__dirname, 'data', 'groups.json');
const SHOPS_PATH = path.join(__dirname, 'data', 'shops.json');

if (!VK_TOKEN) {
  console.error('Ошибка: не задан VK_TOKEN.');
  console.error('Запуск: set VK_TOKEN=ваш_токен && node collector.js');
  process.exit(1);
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
      const sorted = [...att.photo.sizes].sort((a, b) => b.width - a.width);
      return sorted[0].url;
    }
    if (att.type === 'link' && att.link?.photo?.sizes?.length) {
      const sorted = [...att.link.photo.sizes].sort((a, b) => b.width - a.width);
      return sorted[0].url;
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
  const queries = ['ozon.ru/t/', 'ozon.ru/product'];
  for (const q of queries) {
    try {
      const res = await vk('newsfeed.search', { q, count: 50 });
      for (const item of res.items || []) {
        if (item.owner_id && item.owner_id < 0) {
          groupsSet.add(String(Math.abs(item.owner_id)));
        }
      }
      await new Promise((r) => setTimeout(r, 350));
    } catch (e) {
      console.error(`Поиск ${q}:`, e.message);
    }
  }
}

async function run() {
  const groupsArr = JSON.parse(fs.readFileSync(GROUPS_PATH, 'utf8'));
  const groupsSet = new Set(groupsArr.map(String));
  await discoverGroups(groupsSet);
  const allGroups = [...groupsSet];
  fs.writeFileSync(GROUPS_PATH, JSON.stringify(allGroups, null, 2), 'utf8');

  const existing = fs.existsSync(SHOPS_PATH) ? JSON.parse(fs.readFileSync(SHOPS_PATH, 'utf8')) : [];
  // Убираем тестовые заглушки (у них нет _last_ts)
  const realExisting = existing.filter((x) => x._last_ts);
  const byUrl = new Map(realExisting.map((item) => [item.url, item]));
  const now = Math.floor(Date.now() / 1000);

  console.log(`Групп для обхода: ${allGroups.length}`);

  for (const groupId of allGroups) {
    try {
      const gInfoRes = await vk('groups.getById', {
        group_id: groupId,
        fields: 'members_count',
      });
      const g = gInfoRes.groups ? gInfoRes.groups[0] : gInfoRes[0];
      if (!g) continue;

      const wall = await vk('wall.get', {
        owner_id: -g.id,
        count: 30,
      });

      for (const post of wall.items || []) {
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
        if (prev && prev._last_ts && now > prev._last_ts) {
          const dtH = Math.max(0.1, (now - prev._last_ts) / 3600);
          sn = Math.max(0, Math.round((views - (prev.views || 0)) / dtH));
        }

        const boost = sd > 0 ? Number((sn / Math.max(1, sd)).toFixed(1)) : 1;
        const viral = Number((views / Math.max(1, members)).toFixed(1));
        const hot = sn >= 300 && sn >= sd * 2 ? 1 : 0;
        const pot = calcPot({ sn, boost, viral, age_h });

        const firstLine = (post.text || '').split('\n')[0].trim().slice(0, 120);

        byUrl.set(postUrl, {
          id: prev?.id || byUrl.size + 1,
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
          chart: prev?.chart || 0,
          chart_stage: prev?.chart_stage || '',
          measures: (prev?.measures || 0) + 1,
          _last_ts: now,
        });
      }

      await new Promise((r) => setTimeout(r, 350));
    } catch (err) {
      console.error(`Ошибка по группе ${groupId}:`, err.message);
    }
  }

  const result = [...byUrl.values()].sort((a, b) => b.pot - a.pot);
  fs.writeFileSync(SHOPS_PATH, JSON.stringify(result, null, 2), 'utf8');
  console.log(`Готово! Сохранено реальных шопсов: ${result.length}`);
}

run();
