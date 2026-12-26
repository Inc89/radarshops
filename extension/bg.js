// Шопс Радар: отправка статистики кабинета AdBlogger в личный кабинет на radarshops-live.vercel.app.
// Запрос идёт из фонового скрипта (у расширения есть доступ к radarshops-live.vercel.app) с cookie входа на сайте.
const SITE = "https://radarshops-live.vercel.app";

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
