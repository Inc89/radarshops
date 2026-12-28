// Запросы к кабинету AdBlogger от имени вошедшего пользователя (те же, что делает сам сайт) и разбор заявок.
(function (root) {
  const STATUS = [
    // [кусок кода статуса, название, группа]
    ["AOInModeration", "На модерации", "moderation"],
    ["InModeration", "На модерации", "moderation"],
    ["AuthorPlanning", "Запланируйте публикацию", "toschedule"],
    ["Planning", "Запланируйте публикацию", "toschedule"],
    ["NeedSchedul", "Запланируйте публикацию", "toschedule"],
    ["WaitSchedul", "Запланируйте публикацию", "toschedule"],
    ["ToSchedul", "Запланируйте публикацию", "toschedule"],
    ["Scheduling", "Планируется", "scheduled"],
    ["Scheduled", "Запланирована", "scheduled"],
    ["InProgress", "Опубликована", "published"],
    ["Published", "Опубликована", "published"],
    ["Completed", "Выполнена", "done"],
    ["Done", "Выполнена", "done"],
    ["Canceled", "Отменена", "canceled"],
    ["Cancelled", "Отменена", "canceled"],
    ["Reject", "Не прошла модерацию", "rejected"],
    ["Declin", "Не прошла модерацию", "rejected"],
    ["Approved", "Запланируйте публикацию", "toschedule"],
    ["InWork", "В работе", "inwork"],
    ["Draft", "В работе", "inwork"],
    ["Created", "В работе", "inwork"],
  ];
  // группы, которые занимают одно из 3 мест паблика (публикация ещё не запланирована)
  const OPEN = new Set(["inwork", "moderation", "toschedule", "rejected"]);

  function status(code) {
    const c = String(code || "").replace("SummarizedPlacementStatusCode", "");
    if (/RejectedByAdvertiser/.test(c)) return { name: "Отклонена рекламодателем", group: "canceled", code: c };
    for (const [part, name, group] of STATUS) if (c.includes(part)) return { name, group, code: c };
    return { name: c || "?", group: "other", code: c };
  }

  const BASE = (typeof location !== "undefined" && location.origin === "https://adblogger.vk.ru") ? "" : "https://adblogger.vk.ru";

  async function post(path, body) {
    const r = await fetch(BASE + path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${path}: ответ ${r.status}`);
    return r.json();
  }

  // Все заявки-шопсы. Сайт принимает limit 200 (меньшие значения иногда дают 500).
  async function placements() {
    const out = [];
    let total = Infinity;
    for (let offset = 0; offset < total && offset < 10000; offset += 200) {
      const j = await post("/api/v1/author/soco/placements", { pagination: { limit: 200, offset } });
      total = j.totalCount ?? 0;
      out.push(...(j.items || []));
      if (!(j.items || []).length) break;
    }
    return out.map(normalize);
  }

  function normalize(i) {
    const s = i.stats || {};
    const st = status(i.status && i.status.code);
    return {
      uuid: i.uuid, number: i.number, status: st.name, group: st.group, code: st.code,
      deadline: i.status && i.status.expiresAt, comment: i.statusComment || "",
      publishAt: i.publishDateTime || null, url: i.publishedUrl || null,
      community: (i.community && i.community.title) || "?", communityLink: i.community && i.community.link,
      product: (i.product && i.product.name) || "?", ozon: i.product && i.product.externalURL,
      price: i.product ? (i.product.price100 || 0) / 100 : 0, rate: i.product ? (i.product.rate1000 || 0) / 1000 : 0,
      clicks: s.clickCount || 0, orders: s.totalOrderCount || 0, ordersInProgress: s.inProgressOrderCount || 0,
      buyouts: s.buyoutCount || 0, sold: s.goodsSold || 0, predicted: s.predictedReward || 0, fact: s.factReward || 0,
      earned: (i.sum100 || 0) / 100, photos: (i.attachments || []).length, card: "/app/author-placements/ad-products/" + i.uuid,
      communityId: i.community && i.community.communityID ? String(i.community.communityID) : null,
      thumb: (i.product && i.product.thumb) || null, periodFrom: (i.campaignPeriod && i.campaignPeriod.from) || null,
    };
  }


  function totals(list) {
    const pub = list.filter((p) => p.group === "published" || p.group === "done");
    const sum = (k) => list.reduce((a, p) => a + (p[k] || 0), 0);
    // «Начислено»: factReward и sum100 могут дублировать друг друга, берём большее по каждой заявке
    const accrued = list.reduce((a, p) => a + Math.max(p.fact || 0, p.earned || 0), 0);
    return { published: pub.length, clicks: sum("clicks"), orders: sum("orders"), buyouts: sum("buyouts"),
             predicted: sum("predicted"), accrued };
  }

  function byCommunity(list) {
    const m = new Map();
    for (const p of list) {
      if (!m.has(p.community)) m.set(p.community, { name: p.community, link: p.communityLink, items: [] });
      m.get(p.community).items.push(p);
    }
    return [...m.values()].map((c) => {
      const g = {};
      for (const p of c.items) g[p.group] = (g[p.group] || 0) + 1;
      const open = c.items.filter((p) => OPEN.has(p.group)).length;
      return { ...c, groups: g, open, free: Math.max(0, 3 - open), ...totals(c.items) };
    });
  }

  function csv(list) {
    const cols = [["Номер", "number"], ["Статус", "status"], ["Паблик", "community"], ["Товар", "product"], ["Цена ₽", "price"],
      ["Процент", "rate"], ["Клики", "clicks"], ["Заказы", "orders"], ["Выкупы", "buyouts"], ["Прогноз ₽", "predicted"],
      ["Начислено ₽", "fact"], ["Выход (МСК)", "publishAt"], ["Срок", "deadline"], ["Пост", "url"], ["Ozon", "ozon"], ["Комментарий модерации", "comment"]];
    const esc = (v) => { const s = v == null ? "" : String(v); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return "﻿" + [cols.map((c) => c[0]).join(";"), ...list.map((p) => cols.map((c) => esc(p[c[1]])).join(";"))].join("\n");
  }

  // Шопсы того же паблика вокруг планирования: что уже запланировано и когда вышел последний.
  function nearby(list, community, exceptUuid, now = Date.now()) {
    const same = list.filter((p) => p.community === community && p.uuid !== exceptUuid && p.publishAt);
    const t = (p) => Date.parse(p.publishAt);
    const upcoming = same.filter((p) => t(p) > now && p.group !== "canceled").sort((a, b) => t(a) - t(b));
    const past = same.filter((p) => t(p) <= now && (p.group === "published" || p.group === "done")).sort((a, b) => t(b) - t(a));
    return { upcoming, last: past[0] || null };
  }

  // Сколько минут от выбранного времени до ближайшего другого шопса паблика (до или после); null, если шопсов нет.
  function gapMinutes(list, community, ts, exceptUuid) {
    const times = list.filter((p) => p.community === community && p.uuid !== exceptUuid && p.publishAt && p.group !== "canceled")
      .map((p) => Date.parse(p.publishAt));
    if (!times.length) return null;
    return Math.round(Math.min(...times.map((x) => Math.abs(x - ts))) / 60000);
  }

  // Кто вошёл в кабинет: VK ID и имя (для личного кабинета на radarshops.ru)
  async function account() {
    try {
      const r = await fetch(BASE + "/api/v1/session", { credentials: "include" });
      if (!r.ok) return {};
      const j = await r.json();
      return { vkid: j.userVKID || null, name: j.userDisplayName || "" };
    } catch (e) { return {}; }
  }

  const api = { account, nearby, gapMinutes, placements, totals, byCommunity, csv, status, normalize, OPEN };
  root.SHOPSRADAR_API = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
