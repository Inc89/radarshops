"use strict";
// Общее для личного кабинета (/app/my/) и админки (/app/admin/).
const STORE_URL = "https://chromewebstore.google.com/detail/ekdknofpclepbeiemdiolgiifclhenjo";
const $ = (id) => document.getElementById(id);
// ссылка из данных пользователя — только https:// (защита от javascript:)
const safeHref = (u) => (/^https:\/\/[\w.-]+(\/|$)/i.test(u || "") ? esc(u) : "#");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const sp = (n) => String(Math.round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const rub = (n) => sp(n) + " ₽";
const plural = (n, a, b, c) => { n = Math.abs(n) % 100; const m = n % 10; return n > 10 && n < 20 ? c : m > 1 && m < 5 ? b : m === 1 ? a : c; };
const msk = (iso) => iso ? new Date(iso).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
const ago = (t) => { if (!t) return "—"; const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? "только что" : m < 60 ? m + " мин назад" : m < 1440 ? Math.round(m / 60) + " ч назад" : new Date(t * 1000).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
const mskMonth = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 7);
const MONTH_LIMIT = 30, SLOTS = 3;
const OPEN = new Set(["inwork", "moderation", "toschedule", "rejected"]);
const PUB = new Set(["published", "done"]);
// Конверсия кликов в заказы, %
const cr = (r) => (r.clicks ? (r.orders || 0) / r.clicks * 100 : null);
const pct = (v) => (v == null ? "—" : (v >= 10 ? Math.round(v) : v.toFixed(1)).toString().replace(".", ",") + " %");
const accrued = (p) => Math.max(p.fact || 0, p.earned || 0);

async function api(path) {
  const r = await fetch(path, { credentials: "same-origin" });
  let j = {}; try { j = await r.json(); } catch (e) {}
  return { status: r.status, data: j };
}

function header(me, active) {
  const av = me && me.auth ? `<i class="ava">${esc((me.name || "?").trim()[0] || "?")}</i>` : ""; // без фото, только первая буква
  return `<header class="top"><div class="top-in">
    <a class="logo" href="/app/"><img src="/icon.png" alt="">Радар шопсов</a>
    <nav class="nav"><a href="/app/">Радар</a><a href="/app/my/" class="${active === "my" ? "on" : ""}">Мой кабинет</a>
      ${me && me.plan === "admin" ? `<a href="/app/admin/" class="${active === "admin" ? "on" : ""}">Все пользователи</a>` : ""}</nav>
    <div class="sp"></div>
    ${me && me.auth ? `<div class="who">${av}<span>${esc((me.name || "").trim().split(/\s+/)[0])}</span></div>` : `<a class="btn sm" href="/auth/login?next=${encodeURIComponent(location.pathname + location.search)}">Войти</a>`}
  </div></header>`;
}
const footer = () => `<footer><span>© 2026 Радар шопсов</span><a href="${STORE_URL}" target="_blank" rel="noopener">Расширение для AdBlogger</a><a href="/oferta.html">Оферта</a><a href="/privacy.html">Политика конфиденциальности</a></footer>`;

// Сортируемая таблица: cols = [[заголовок, ключ|null, функция ячейки, класс]]
function sortable(el, cols, rows, state, foot) {
  const draw = () => {
    const c = cols.find((x) => x[1] === state.k);
    const v = (r) => (c && c[4] ? c[4](r) : r[state.k]);
    const list = c ? [...rows].sort((a, b) => { const x = v(a), y = v(b); return (typeof x === "string" ? String(x).localeCompare(String(y), "ru") : (x || 0) - (y || 0)) * state.d; }) : rows;
    el.innerHTML = `<div class="tbl"><table><thead><tr>${cols.map(([t, k, , cl]) => `<th class="${cl || ""} ${k && k === state.k ? "on" : ""}" ${k ? `data-k="${k}"` : ""}>${t}${k === state.k ? (state.d < 0 ? " ↓" : " ↑") : ""}</th>`).join("")}</tr></thead>
      <tbody>${list.map((r) => `<tr>${cols.map(([, , f, cl]) => `<td class="${cl || ""}">${f(r)}</td>`).join("")}</tr>`).join("") || `<tr><td class="l" colspan="${cols.length}" style="color:var(--muted)">Пусто</td></tr>`}</tbody>
      ${foot ? `<tfoot><tr>${foot}</tr></tfoot>` : ""}</table></div>`;
    el.querySelectorAll("th[data-k]").forEach((th) => (th.onclick = () => { state.d = state.k === th.dataset.k ? -state.d : -1; state.k = th.dataset.k; draw(); }));
  };
  draw();
}

// Сводка по группам: всего, в этом месяце, осталось из 30, свободных мест из 3, деньги
function byGroup(items) {
  const m = new Map(), month = mskMonth();
  for (const p of items) {
    const k = p.community || "?";
    if (!m.has(k)) m.set(k, { name: k, link: p.communityLink, published: 0, month: 0, open: 0, views: 0, clicks: 0, orders: 0, buyouts: 0, predicted: 0, accrued: 0, total: 0, last: "" });
    const g = m.get(k);
    g.total++;
    if (PUB.has(p.group)) { g.published++; if ((p.publishAt || "") > g.last) g.last = p.publishAt; }
    if ((PUB.has(p.group) || p.group === "scheduled") && (p.publishAt || "").slice(0, 7) === month) g.month++;
    if (OPEN.has(p.group)) g.open++;
    g.views += p.views || 0; g.clicks += p.clicks || 0; g.orders += p.orders || 0; g.buyouts += p.buyouts || 0; g.predicted += p.predicted || 0; g.accrued += accrued(p);
  }
  return [...m.values()].map((g) => Object.assign(g, { left: Math.max(0, MONTH_LIMIT - g.month), free: Math.max(0, SLOTS - g.open) }));
}

function totals(items) {
  const s = (k) => items.reduce((a, p) => a + (p[k] || 0), 0);
  const month = mskMonth();
  return { published: items.filter((p) => PUB.has(p.group)).length, views: s("views"), clicks: s("clicks"), orders: s("orders"), buyouts: s("buyouts"),
    predicted: s("predicted"), accrued: items.reduce((a, p) => a + accrued(p), 0),
    month: items.filter((p) => (PUB.has(p.group) || p.group === "scheduled") && (p.publishAt || "").slice(0, 7) === month).length };
}

// Прирост прогноза дохода по дням (из ежедневных итогов) — столбики
function dayChart(days) {
  if (days.length < 2) return `<div class="sub">График прироста по дням появится со второго дня работы расширения.</div>`;
  const d = days.slice(-30).map((x, i, a) => ({ day: x.day, v: i ? Math.max(0, x.predicted - a[i - 1].predicted) : null, o: i ? Math.max(0, x.orders - a[i - 1].orders) : null })).slice(1);
  const max = Math.max(1, ...d.map((x) => x.v)), W = 1000, H = 150, bw = W / d.length;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${d.map((x, i) => {
    const h = Math.max(1, (x.v / max) * (H - 22));
    return `<g><title>${x.day.slice(8)}.${x.day.slice(5, 7)}: +${rub(x.v)} прогноза, +${sp(x.o)} заказов</title><rect x="${i * bw + bw * 0.15}" y="${H - 16 - h}" width="${bw * 0.7}" height="${h}" rx="3" fill="var(--acc)"/>
      <text x="${i * bw + bw / 2}" y="${H - 3}" text-anchor="middle" font-size="11" fill="var(--muted)">${x.day.slice(8)}</text></g>`;
  }).join("")}</svg><div class="sub" style="padding:4px 0 0">Прирост прогноза дохода за день, ₽ (наведите на столбик). Максимум: ${rub(max)}.</div></div>`;
}

function csvDownload(name, cols, rows) {
  const e = (v) => { let s = v == null ? "" : String(v); if (/^[=+@\t\r]|^-[^\d]/.test(s)) s = "'" + s; /* формулы Excel из чужих данных */ return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const txt = "﻿" + [cols.map((c) => c[0]).join(";"), ...rows.map((r) => cols.map((c) => e(typeof c[1] === "function" ? c[1](r) : r[c[1]])).join(";"))].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv;charset=utf-8" })); a.download = name; a.click();
}
