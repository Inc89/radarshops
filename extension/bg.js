// Шопс Радар: фоновый воркер для автосинхронизации статистики AdBlogger, остатков MPSTATS и шопсов конкурентов.
importScripts("api.js");

const SITE = "https://radarshops-live.vercel.app";
const ALARM_NAME = "sr-auto-sync";
let syncInFlight = null;

async function ensureAdBloggerOriginRule() {
  if (!chrome.declarativeNetRequest || !chrome.declarativeNetRequest.updateDynamicRules) return;
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [1],
      addRules: [
        {
          id: 1,
          priority: 1,
          action: {
            type: "modifyHeaders",
            requestHeaders: [
              { header: "Origin", operation: "set", value: "https://adblogger.vk.ru" },
              { header: "Referer", operation: "set", value: "https://adblogger.vk.ru/app/author-placements" },
            ],
          },
          condition: {
            urlFilter: "||adblogger.vk.ru/api/",
            resourceTypes: ["xmlhttprequest"],
          },
        },
      ],
    });
  } catch {}
}

async function runBackgroundSync(force = false) {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    try {
      await ensureAdBloggerOriginRule();
      const { cloud } = await chrome.storage.local.get(["cloud"]);
      if (cloud && cloud.on === false && !force) {
        return { ok: false, skipped: true, error: "Синхронизация выключена" };
      }
      if (!force && cloud && cloud.state === "ok" && Date.now() - (cloud.at || 0) < 4 * 60 * 1000) {
        return { ok: true, cached: true, at: cloud.at };
      }

      const api = globalThis.SHOPSRADAR_API;
      if (!api) return { ok: false, error: "API не загружен" };

      const [items, acc] = await Promise.all([api.placements(), api.account()]);
      const ver = chrome.runtime.getManifest().version;
      const r = await fetch(SITE + "/auth/api/ext/sync", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ver, account: acc, items }),
      });
      const body = await r.json().catch(() => ({}));
      const ok = r.status === 200 && body && body.ok !== false;
      const nextCloud = {
        on: true,
        state: ok ? "ok" : r.status === 401 ? "auth" : "error",
        at: Date.now(),
      };
      await chrome.storage.local.set({
        cloud: nextCloud,
        cache: { at: Date.now(), list: items },
        lastSyncDebug: { at: Date.now(), ok, status: r.status, count: items.length, error: ok ? "" : (body.error || `HTTP ${r.status}`) },
      });
      return { ok, count: items.length, last: body.last || Math.floor(Date.now() / 1000), error: ok ? "" : (body.error || `HTTP ${r.status}`) };
    } catch (e) {
      const msg = String((e && e.message) || e || "Ошибка сети");
      const adbloggerAuth = /401|403/.test(msg);
      await chrome.storage.local.set({
        lastSyncDebug: { at: Date.now(), ok: false, adbloggerAuth, error: msg },
      }).catch(() => {});
      return { ok: false, adbloggerAuth, error: msg };
    } finally {
      syncInFlight = null;
    }
  })();
  return syncInFlight;
}

function ensureAlarm() {
  chrome.alarms.get(ALARM_NAME, (al) => {
    if (!al || al.periodInMinutes !== 5) {
      chrome.alarms.create(ALARM_NAME, { delayInMinutes: 1, periodInMinutes: 5 });
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  ensureAdBloggerOriginRule();
  ensureAlarm();
  runBackgroundSync(true);
});

chrome.runtime.onStartup.addListener(() => {
  ensureAdBloggerOriginRule();
  ensureAlarm();
  runBackgroundSync(false);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === ALARM_NAME) {
    runBackgroundSync(false);
  }
});

ensureAdBloggerOriginRule();
ensureAlarm();

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m) return false;
  if (m.type === "force_bg_sync") {
    runBackgroundSync(true).then(reply);
    return true;
  }
  if (m.type === "auto_bg_sync") {
    runBackgroundSync(false).then(reply);
    return true;
  }
  if (m.type === "sync") {
    fetch(SITE + "/auth/api/ext/sync", {
      method: "POST", credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(m.payload),
    })
      .then(async (r) => reply({ status: r.status, body: await r.json().catch(() => ({})) }))
      .catch((e) => reply({ status: 0, body: { error: String((e && e.message) || e) } }));
    return true;
  }
  if (m.type === "stock" && m.sku) {
    fetch(SITE + "/auth/api/ext/stock?sku=" + encodeURIComponent(m.sku), { credentials: "include" })
      .then(async (r) => reply({ status: r.status, body: await r.json().catch(() => ({})) }))
      .catch((e) => reply({ status: 0, body: { error: String((e && e.message) || e) } }));
    return true;
  }
  if (m.type === "catalog") {
    fetch(SITE + "/auth/api/ext/catalog", {
      method: "POST", credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(m.payload || {}),
    })
      .then(async (r) => reply({ status: r.status, body: await r.json().catch(() => ({})) }))
      .catch((e) => reply({ status: 0, body: { error: String((e && e.message) || e) } }));
    return true;
  }
  return false;
});

chrome.runtime.onMessage.addListener((m) => {
  if (m && m.type === "open") chrome.tabs.create({ url: SITE + m.path });
});
