// Шопс Радар: фоновый воркер для синхронизации статистики AdBlogger, остатков MPSTATS и шопсов конкурентов.
importScripts("api.js");

const SITE = "https://radarshops-live.vercel.app";
const ALARM_NAME = "sr-auto-sync";

async function runBackgroundSync(force = false) {
  try {
    const { cloud } = await chrome.storage.local.get(["cloud"]);
    if (cloud && cloud.on === false) return;
    if (!force && cloud && cloud.state === "ok" && Date.now() - (cloud.at || 0) < 9 * 60 * 1000) return;

    const api = globalThis.SHOPSRADAR_API;
    if (!api) return;
    const [items, acc] = await Promise.all([api.placements(), api.account()]);
    const ver = chrome.runtime.getManifest().version;
    const r = await fetch(SITE + "/auth/api/ext/sync", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ver, account: acc, items }),
    });
    const nextCloud = {
      on: true,
      state: r.status === 200 ? "ok" : r.status === 401 ? "auth" : "error",
      at: Date.now(),
    };
    await chrome.storage.local.set({
      cloud: nextCloud,
      cache: { at: Date.now(), list: items },
    });
  } catch (e) {
    // Тихо игнорируем, если пользователь не авторизован в AdBlogger или нет сети
  }
}

function ensureAlarm() {
  chrome.alarms.get(ALARM_NAME, (al) => {
    if (!al) chrome.alarms.create(ALARM_NAME, { periodInMinutes: 10 });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
  runBackgroundSync(true);
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarm();
  runBackgroundSync(false);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === ALARM_NAME) {
    runBackgroundSync(false);
  }
});

ensureAlarm();

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m) return false;
  if (m.type === "sync") {
    fetch(SITE + "/auth/api/ext/sync", {
      method: "POST", credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(m.payload),
    })
      .then(async (r) => reply({ status: r.status, body: await r.json().catch(() => ({})) }))
      .catch((e) => reply({ status: 0, body: { error: String(e && e.message || e) } }));
    return true;
  }
  if (m.type === "stock" && m.sku) {
    fetch(SITE + "/auth/api/ext/stock?sku=" + encodeURIComponent(m.sku), { credentials: "include" })
      .then(async (r) => reply({ status: r.status, body: await r.json().catch(() => ({})) }))
      .catch((e) => reply({ status: 0, body: { error: String(e && e.message || e) } }));
    return true;
  }
  if (m.type === "catalog") {
    fetch(SITE + "/auth/api/ext/catalog", {
      method: "POST", credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(m.payload || {}),
    })
      .then(async (r) => reply({ status: r.status, body: await r.json().catch(() => ({})) }))
      .catch((e) => reply({ status: 0, body: { error: String(e && e.message || e) } }));
    return true;
  }
  return false;
});

chrome.runtime.onMessage.addListener((m) => {
  if (m && m.type === "open") chrome.tabs.create({ url: SITE + m.path });
});
