// Шопс Радар. Панель в кабинете VK AdBlogger: доход, заявки по пабликам, проверка текста, заливка кадров.
(function () {
  if (window.__shopsRadar) return;
  window.__shopsRadar = true;
  const API = globalThis.SHOPSRADAR_API;
  const onPlacementPage = () => /\/app\/author-placements\/[^/]+\/[0-9a-f-]{20,}/.test(location.pathname);
  const store = chrome.storage.local;

  // ---------- оформление ----------
  const CSS = `
  :host{all:initial}
  [hidden]{display:none!important}
  .mini{position:fixed;right:20px;bottom:20px;z-index:2147483000;width:300px;background:#fff;border-radius:16px;
        box-shadow:0 8px 28px rgba(0,0,0,.22);overflow:hidden;font-size:13px;color:#2C2D2E}
  .mh{background:linear-gradient(135deg,#6c8cff,#8b5cf6);color:#fff;padding:8px 10px;display:flex;align-items:center;gap:8px}
  .mh b{font-size:13px;flex:1}.logo{width:22px;height:22px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;flex:none}
  .logo img{width:22px;height:22px;display:block;border-radius:6px}
  .mb{padding:10px 12px 8px}.big{font-size:26px;font-weight:800;color:#6c8cff;line-height:1.1}
  .lbl{font-size:11px;color:#818C99}.mrow{display:flex;justify-content:space-between;margin-top:8px;gap:6px}
  .mrow div{flex:1;background:#F2F3F5;border-radius:8px;padding:5px 7px}.mrow b{display:block;font-size:15px;color:#6c8cff}
  .today{margin-top:8px;font-size:12px;color:#2E8B2E;background:#E5F5E5;border-radius:8px;padding:5px 8px}
  .chips{display:flex;gap:4px;flex-wrap:wrap;margin-top:8px}.chip{border:none;cursor:pointer;border-radius:999px;padding:3px 9px;font-size:11px;background:#EEF2FF;color:#4f46e5}
  .chip.green{background:#E5F5E5;color:#2E8B2E}.chip.red{background:#FAEBEB;color:#E64646}.chip.yellow{background:#FFF4E0;color:#B26B00}
  .plan{position:fixed;top:76px;right:20px;z-index:2147483000;width:310px;background:#fff;border-radius:14px;border:1px solid #DCE1E6;
        box-shadow:0 8px 28px rgba(0,0,0,.14);font-size:12px;color:#2C2D2E;overflow:hidden}
  .plan .ph{background:linear-gradient(135deg,#6c8cff,#8b5cf6);color:#fff;padding:7px 10px;display:flex;align-items:center;gap:8px;font-weight:700}
  .plan .pb{padding:8px 10px}.plan ul{margin:4px 0 6px;padding-left:16px}.plan li{margin:2px 0}
  .gap{border-radius:8px;padding:6px 8px;margin-top:6px}.gap.red{background:#FAEBEB;color:#C93636}.gap.yellow{background:#FFF4E0;color:#8A5300}.gap.green{background:#E5F5E5;color:#2E8B2E}
  .mf{display:flex;align-items:center;gap:6px;padding:8px 12px;border-top:1px solid #E1E3E6;background:#F5F6F8}
  .mf .sp{flex:1}.more{background:linear-gradient(135deg,#6c8cff,#8b5cf6);color:#fff;border:none;border-radius:8px;padding:6px 10px;cursor:pointer;font-weight:600;font-size:12px}
  *{box-sizing:border-box;font-family:"VK Sans Text","VK Sans Display",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}
  .fab{position:fixed;right:20px;bottom:20px;z-index:2147483000;width:52px;height:52px;border-radius:16px;border:none;cursor:pointer;padding:0;overflow:hidden;
       background:linear-gradient(135deg,#6c8cff,#8b5cf6);color:#fff;box-shadow:0 6px 20px rgba(108,140,255,.45)}
  .fab:hover{filter:brightness(1.08);transform:translateY(-1px)}
  .fab img{width:100%;height:100%;display:block;object-fit:cover}
  .panel{position:fixed;top:12px;right:12px;bottom:12px;width:480px;z-index:2147483001;background:#fff;border-radius:16px;
         box-shadow:0 10px 40px rgba(0,0,0,.18);display:flex;flex-direction:column;overflow:hidden;color:#2C2D2E;font-size:13px}
  .hd{background:linear-gradient(135deg,#6c8cff,#8b5cf6);color:#fff;padding:12px 14px;display:flex;align-items:center;gap:10px}
  .hd b{font-size:15px}.hd small{color:rgba(255,255,255,.78);display:block;font-size:11px}
  .hd .sp{flex:1}.ib{background:rgba(255,255,255,.16);border:none;color:#fff;border-radius:8px;padding:6px 9px;cursor:pointer;font-size:12px}
  .ib:hover{background:rgba(255,255,255,.26)}
  .tabs{display:flex;border-bottom:1px solid #E1E3E6;background:#F5F6F8}
  .tab{flex:1;padding:10px 4px;border:none;background:none;cursor:pointer;font-size:13px;color:#6D7885;border-bottom:3px solid transparent}
  .tab.on{color:#6c8cff;font-weight:700;border-bottom-color:#6c8cff;background:#fff}
  .body{flex:1;overflow:auto;padding:12px 14px}
  .kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}
  .kpi{background:#F2F3F5;border-radius:10px;padding:8px 10px}.kpi .v{font-size:18px;font-weight:800;color:#6c8cff}.kpi .l{font-size:11px;color:#818C99}
  .kpi.gold{background:#EEF2FF}.kpi.gold .v{color:#6c8cff}
  h3{font-size:13px;margin:14px 0 6px;color:#6c8cff}
  table{width:100%;border-collapse:collapse;font-size:12px}th{text-align:left;color:#818C99;font-weight:600;padding:4px 4px;border-bottom:1px solid #E1E3E6;cursor:pointer;white-space:nowrap}
  td{padding:5px 4px;border-bottom:1px solid #EDEEF0;vertical-align:top}td.n{text-align:right;white-space:nowrap}th.n{text-align:right}
  a{color:#4f46e5}.muted{color:#99A2AD}.small{font-size:11px}
  .btn{background:linear-gradient(135deg,#6c8cff,#8b5cf6);color:#fff;border:none;border-radius:9px;padding:8px 12px;cursor:pointer;font-weight:600;font-size:13px}
  .btn:hover{filter:brightness(1.06)}.btn.gold{background:linear-gradient(135deg,#6c8cff,#8b5cf6);color:#fff}.btn.ghost{background:#EEF2FF;color:#4f46e5}
  .btn:disabled{opacity:.5;cursor:default}
  .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0}
  select,input[type=text]{border:1px solid #DCE1E6;border-radius:8px;padding:6px 8px;font-size:12px}
  .card{border:1px solid #E1E3E6;border-radius:12px;padding:10px;margin-bottom:8px}
  .card .t{font-weight:700;margin-bottom:4px}
  .pills{display:flex;gap:4px;flex-wrap:wrap}.pill{border-radius:999px;padding:2px 8px;font-size:11px;background:#EEF2FF}
  .pill.red{background:#FAEBEB;color:#E64646}.pill.green{background:#E5F5E5;color:#2E8B2E}.pill.yellow{background:#FFF4E0;color:#B26B00}.pill.blue{background:#EEF2FF;color:#4f46e5}
  .issue{padding:6px 8px;border-radius:8px;margin:4px 0}.issue.err{background:#FAEBEB;color:#C93636}.issue.warn{background:#FFF4E0;color:#8A5300}.issue.ok{background:#E5F5E5;color:#2E8B2E}
  .ft{border-top:1px solid #E1E3E6;padding:8px 14px;font-size:11px;color:#818C99;background:#F5F6F8}
  .note{background:#F5F6F8;border-radius:10px;padding:8px 10px;color:#2C2D2E;margin:8px 0}
  .cloud{font-size:11.5px;color:#2C2D2E;background:#EEF2FF;border-radius:8px;padding:6px 8px;margin-top:8px;line-height:1.5}
  .cloud.warn{background:#FFF4E0;color:#8A5300}.cloud .chip{margin-left:4px;background:#6c8cff;color:#fff}
  .ft .cloud{margin:0 0 6px}
  .total{margin-top:10px;padding-top:8px;border-top:1px solid #E1E3E6}
  .sr-pop-bg{position:fixed;inset:0;z-index:2147483005;background:rgba(7,8,13,.68);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px}
  .sr-pop{width:min(680px,100%);max-height:82vh;background:#121420;color:#eef1f6;border:1px solid rgba(255,255,255,.14);border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,.55);display:flex;flex-direction:column;overflow:hidden}
  .sr-pop-hd{background:linear-gradient(135deg,#6c8cff,#8b5cf6);padding:12px 16px;display:flex;align-items:center;gap:10px;color:#fff}
  .sr-pop-hd img{width:24px;height:24px;border-radius:6px;flex:none}
  .sr-pop-hd b{font-size:14px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .sr-pop-x{background:rgba(255,255,255,.18);border:none;color:#fff;width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:16px;line-height:1}
  .sr-pop-sub{padding:10px 16px;background:rgba(255,255,255,.04);border-bottom:1px solid rgba(255,255,255,.08);display:flex;gap:14px;flex-wrap:wrap;font-size:12.5px;color:#cbd5e1;align-items:center}
  .sr-pop-sub a{color:#a9bbff;text-decoration:none;font-weight:600}
  .sr-pop-list{overflow:auto;padding:12px 16px;display:grid;gap:8px}
  .sr-comp{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);border-radius:12px;padding:10px 12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
  .sr-comp-main{flex:1;min-width:200px}
  .sr-comp-grp{font-weight:600;font-size:13px;color:#eef1f6;margin-bottom:3px}
  .sr-comp-meta{font-size:12px;color:rgba(226,232,240,.65);display:flex;gap:10px;flex-wrap:wrap}
  .sr-comp-acts{display:flex;gap:6px}
  .sr-comp-acts a{display:inline-flex;align-items:center;height:28px;padding:0 10px;border-radius:8px;font-size:12px;font-weight:600;text-decoration:none;background:rgba(108,140,255,.18);color:#a9bbff}
  .sr-comp-acts a.vk{background:linear-gradient(135deg,#6c8cff,#8b5cf6);color:#fff}
  `;

  const ICON_URL = chrome.runtime.getURL("icons/48.png");
  const host = document.createElement("div");
  host.id = "shopsradar-root";
  document.documentElement.appendChild(host);
  const sh = host.attachShadow({ mode: "open" });
  sh.innerHTML = `<style>${CSS}</style><button class="fab" title="Радар шопсов" hidden><img src="${ICON_URL}" alt="Радар шопсов"></button><div class="mini" hidden></div><div class="panel" hidden></div><div class="plan" hidden></div><div class="sr-pop-bg" hidden></div>`;
  const fab = sh.querySelector(".fab"), mini = sh.querySelector(".mini"), panel = sh.querySelector(".panel"), planEl = sh.querySelector(".plan"), popBg = sh.querySelector(".sr-pop-bg");

  // ---------- общие помощники ----------
  const OV = (k, v, fmt) => fmt(v);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = (x) => Math.round(x || 0).toLocaleString("ru-RU");
  const rub = (x) => num(x) + " ₽";
  const msk = (iso) => (iso ? new Date(iso).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
  const when = (iso) => new Date(iso).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const today = () => new Date().toLocaleDateString("sv-SE"); // ГГГГ-ММ-ДД по часам компьютера
  const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  const pub = (name) => short(String(name).split("|")[0].trim(), 26);

  let data = null, loadedAt = null, tab = "income", sortKey = "predicted";

  async function load(force) {
    if (!force) {
      const c = await store.get(["cache"]);
      if (c.cache && Date.now() - c.cache.at < 10 * 60 * 1000) { data = c.cache.list; loadedAt = c.cache.at; await snapshot(API.totals(data)); return; }
    }
    data = await API.placements();
    loadedAt = Date.now();
    await store.set({ cache: { at: loadedAt, list: data } });
    await snapshot(API.totals(data));
    cloudSync(false);
  }

  // ---------- личный кабинет на radarshops-live.vercel.app ----------
  // Включается кнопкой «Подключить» (согласие пользователя). Заявки уходят не чаще раза в 10 минут.
  const SITE = "https://radarshops-live.vercel.app";
  let cloud = { on: true, state: "wait", at: 0 };
  store.get(["cloud"]).then(({ cloud: c }) => {
    if (c) cloud = c;
    else store.set({ cloud });
  });

  async function cloudSync(force) {
    const { cloud: c } = await store.get(["cloud"]);
    if (c) cloud = c;
    if (!cloud.on || !data) return cloudPaint();
    if (!force && cloud.state === "ok" && Date.now() - cloud.at < 10 * 60 * 1000) return cloudPaint();
    const payload = { ver: chrome.runtime.getManifest().version, account: await API.account(), items: data };
    let r;
    try { r = await chrome.runtime.sendMessage({ type: "sync", payload }); } catch (e) { r = { status: 0 }; }
    cloud = { on: true, state: r && r.status === 200 ? "ok" : r && r.status === 401 ? "auth" : "error", at: Date.now() };
    await store.set({ cloud });
    cloudPaint();
  }

  function cloudHtml() {
    if (!cloud.on) return `<div class="cloud">Вся статистика ваших шопсов — в личном кабинете на radarshops-live.vercel.app <button class="chip" data-cl="on">Подключить</button></div>`;
    if (cloud.state === "auth") return `<div class="cloud warn">Чтобы статистика сохранялась, войдите в кабинет <button class="chip" data-cl="login">Войти</button> <button class="chip" data-cl="retry">⟳</button></div>`;
    if (cloud.state === "error") return `<div class="cloud warn">Кабинет не ответил <button class="chip" data-cl="retry">Повторить</button></div>`;
    if (cloud.state === "ok") return `<div class="cloud">Кабинет обновлён ${new Date(cloud.at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })} <button class="chip" data-cl="open">Открыть</button></div>`;
    return `<div class="cloud">Отправляю статистику в кабинет…</div>`;
  }

  function cloudPaint() {
    sh.querySelectorAll(".cloudbox").forEach((el) => {
      el.innerHTML = cloudHtml();
      el.querySelectorAll("[data-cl]").forEach((b) => (b.onclick = async () => {
        const a = b.dataset.cl;
        if (a === "on") { cloud = { on: true, state: "wait", at: 0 }; await store.set({ cloud }); cloudPaint(); return cloudSync(true); }
        if (a === "login") return chrome.runtime.sendMessage({ type: "open", path: "/auth/login?next=/app/my/" });
        if (a === "open") return chrome.runtime.sendMessage({ type: "open", path: "/app/my/" });
        return cloudSync(true);
      }));
    });
  }

  // Снимок итогов: первый за день — база для «за сегодня» и истории по дням.
  async function snapshot(t) {
    const { snaps = {} } = await store.get(["snaps"]);
    const d = today();
    if (!snaps[d]) snaps[d] = { ...t, at: Date.now() };
    snaps.__last = { ...t, at: Date.now() };
    const days = Object.keys(snaps).filter((k) => k !== "__last").sort();
    for (const k of days.slice(0, Math.max(0, days.length - 60))) delete snaps[k];
    await store.set({ snaps });
  }

  async function history() {
    const { snaps = {} } = await store.get(["snaps"]);
    const days = Object.keys(snaps).filter((k) => k !== "__last").sort();
    const now = snaps.__last;
    return days.map((d, i) => {
      const a = snaps[d], b = days[i + 1] ? snaps[days[i + 1]] : now;
      return { day: d, clicks: (b?.clicks || 0) - a.clicks, orders: (b?.orders || 0) - a.orders, predicted: (b?.predicted || 0) - a.predicted };
    }).reverse();
  }

  // ---------- каркас панели ----------
  function frame() {
    panel.innerHTML = `
      <div class="hd"><div><b>Шопс Радар</b><small>радар шопсов в кабинете AdBlogger</small></div><div class="sp"></div>
        <span class="small" id="upd" style="color:rgba(255,255,255,.8)"></span>
        <button class="ib" id="refresh" title="Обновить данные">⟳</button><button class="ib" id="close" title="Свернуть в маленькое окно">—</button></div>
      <div class="tabs">
        <button class="tab" data-t="income">Доход</button><button class="tab" data-t="pubs">Заявки</button></div>
      <div class="body" id="body"></div>
      <div class="ft"><div class="cloudbox"></div><a href="https://radarshops-live.vercel.app/app/my/" target="_blank" rel="noopener">Открыть кабинет Радар шопсов</a></div>`;
    panel.querySelector("#close").onclick = () => setMode("mini");
    panel.querySelector("#refresh").onclick = () => render(true);
    panel.querySelectorAll(".tab").forEach((b) => (b.onclick = () => { tab = b.dataset.t; render(false); }));
  }

  async function render(force) {
    panel.querySelectorAll(".tab").forEach((b) => b.classList.toggle("on", b.dataset.t === tab));
    const body = panel.querySelector("#body");
    body.innerHTML = `<p class="muted">Загружаю заявки…</p>`;
    try {
      await load(force);
    } catch (e) {
      body.innerHTML = `<div class="issue err">Не получилось загрузить заявки: ${esc(e.message)}. Проверьте, что вы вошли в кабинет, и нажмите ⟳.</div>`;
      return;
    }
    cloudPaint();
    panel.querySelector("#upd").textContent = "данные " + new Date(loadedAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    if (tab === "income") return renderIncome(body);
    return renderPubs(body);
  }

  // ---------- Доход ----------
  async function renderIncome(body) {
    const t = API.totals(data);
    const hist = await history();
    const td = hist.find((h) => h.day === today()) || { clicks: 0, orders: 0, predicted: 0 };
    const pubs = API.byCommunity(data).filter((c) => c.published).sort((a, b) => b[sortKey] - a[sortKey]);
    const top = data.filter((p) => p.clicks || p.orders).sort((a, b) => b.predicted - a.predicted || b.clicks - a.clicks).slice(0, 25);
    body.innerHTML = `
      <div class="kpis">
        <div class="kpi gold"><div class="v">${OV("predicted", t.predicted, rub)}</div><div class="l">Прогноз дохода</div></div>
        <div class="kpi gold"><div class="v">${OV("accrued", t.accrued, rub)}</div><div class="l">Начислено</div></div>
        <div class="kpi"><div class="v">${OV("published", t.published, num)}</div><div class="l">Опубликовано шопсов</div></div>
        <div class="kpi"><div class="v">${OV("clicks", t.clicks, num)}</div><div class="l">Кликов</div></div>
        <div class="kpi"><div class="v">${OV("orders", t.orders, num)}</div><div class="l">Заказов</div></div>
        <div class="kpi"><div class="v">${OV("buyouts", t.buyouts, num)}</div><div class="l">Выкуплено</div></div>
      </div>
      <div class="note">За сегодня: <b>+${OV("todayClicks", td.clicks, num)}</b> кликов, <b>+${OV("todayOrders", td.orders, num)}</b> заказов, <b>+${OV("todayPredicted", td.predicted, rub)}</b> прогноза.
        <span class="muted small">Считается от первого открытия помощника сегодня.</span></div>
      ${hist.length > 1 ? `<h3>По дням</h3><table><tr><th>День</th><th class="n">Клики</th><th class="n">Заказы</th><th class="n">Прогноз</th></tr>
        ${hist.slice(0, 10).map((h) => `<tr><td>${h.day.slice(8)}.${h.day.slice(5, 7)}</td><td class="n">+${num(h.clicks)}</td><td class="n">+${num(h.orders)}</td><td class="n">+${rub(h.predicted)}</td></tr>`).join("")}</table>` : ""}
      <h3>По пабликам</h3>
      <table id="pt"><tr><th data-k="name">Паблик</th><th class="n" data-k="published">Постов</th><th class="n" data-k="clicks">Клики</th>
        <th class="n" data-k="orders">Заказы</th><th class="n" data-k="predicted">Прогноз</th></tr>
        ${pubs.map((c) => `<tr><td>${esc(pub(c.name))}</td><td class="n">${c.published}</td><td class="n">${num(c.clicks)}</td><td class="n">${num(c.orders)}</td><td class="n">${rub(c.predicted)}</td></tr>`).join("")}</table>
      <h3>Лучшие шопсы</h3>
      <table><tr><th>Товар · паблик</th><th class="n">Клики</th><th class="n">Заказы</th><th class="n">Прогноз</th></tr>
        ${top.map((p) => `<tr><td><a href="${esc(p.card)}">${esc(short(p.product, 48))}</a><div class="muted small">${esc(pub(p.community))} · ${msk(p.publishAt)}${p.url ? ` · <a href="${esc(p.url)}" target="_blank">пост</a>` : ""}</div></td>
          <td class="n">${num(p.clicks)}</td><td class="n">${num(p.orders)}</td><td class="n">${rub(p.predicted)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Пока нет кликов.</td></tr>`}</table>
      <div class="row"><button class="btn ghost" id="csv">Выгрузить все заявки в Excel</button></div>`;
    body.querySelectorAll("#pt th").forEach((th) => (th.onclick = () => { sortKey = th.dataset.k === "name" ? "published" : th.dataset.k; renderIncome(body); }));
    body.querySelector("#csv").onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([API.csv(data)], { type: "text/csv;charset=utf-8" }));
      a.download = `заявки_adblogger_${today()}.csv`;
      a.click();
    };
  }

  // ---------- Заявки по пабликам ----------
  function nearbyLine(p) {
    const { upcoming, last } = API.nearby(data, p.community, p.uuid);
    const up = upcoming.slice(0, 3).map((x) => when(x.publishAt)).join(", ");
    return `<div class="small" style="color:#B26B00">В паблике: ${up ? "запланировано " + up : "других шопсов не запланировано"}${last ? " · последний вышел " + when(last.publishAt) : ""}</div>`;
  }

  function renderPubs(body) {
    const pubs = API.byCommunity(data).sort((a, b) => a.free - b.free || a.name.localeCompare(b.name, "ru"));
    const act = (g) => data.filter((p) => p.group === g).sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)));
    const rejected = act("rejected"), toSchedule = act("toschedule"), inWork = act("inwork");
    const soon = data.filter((p) => p.group === "scheduled").sort((a, b) => String(a.publishAt || a.deadline).localeCompare(String(b.publishAt || b.deadline)));
    const line = (p, extra) => `<tr><td><a href="${esc(p.card)}">${esc(short(p.product, 44))}</a><div class="muted small">${esc(pub(p.community))} · №${esc(p.number)}</div>${extra || ""}</td>
        <td class="n small">${msk(p.publishAt || p.deadline)}</td></tr>`;
    const P = (g, n, cls) => (n ? `<span class="pill ${cls}">${g} ${n}</span>` : "");
    body.innerHTML = `
      ${rejected.length ? `<h3>Не прошли модерацию (${rejected.length})</h3><table>${rejected.map((p) => line(p, p.comment ? `<div class="issue err small">${esc(p.comment)}</div>` : "")).join("")}</table>` : ""}
      ${toSchedule.length ? `<h3>Запланируйте публикацию (${toSchedule.length})</h3><div class="note small">Ставьте шопс через 1–3 часа после авторского поста этого паблика и не два шопса подряд: по нашим данным так он набирает втрое больше.</div><table>${toSchedule.map((p) => line(p, nearbyLine(p))).join("")}</table>` : ""}
      ${inWork.length ? `<h3>Взяты в работу, не отправлены (${inWork.length})</h3><table>${inWork.map((p) => line(p)).join("")}</table>` : ""}
      <h3>Паблики (${pubs.length})</h3>
      ${pubs.map((c) => `<div class="card"><div class="t">${esc(c.name)}</div>
        <div class="pills"><span class="pill ${c.free ? "green" : "red"}">свободно мест ${c.free} из 3</span>
          ${P("опубликовано", c.groups.published, "")}${P("запланировано", c.groups.scheduled, "blue")}${P("на модерации", c.groups.moderation, "yellow")}
          ${P("запланируйте", c.groups.toschedule, "green")}${P("отклонено", c.groups.rejected, "red")}${P("в работе", c.groups.inwork, "")}</div>
        ${c.published ? `<div class="muted small" style="margin-top:4px">клики ${num(c.clicks)} · заказы ${num(c.orders)} · прогноз ${rub(c.predicted)}</div>` : ""}</div>`).join("")}
      <h3>Запланировано (${soon.length})</h3><table>${soon.slice(0, 60).map((p) => line(p)).join("") || `<tr><td class="muted">Ничего не запланировано.</td></tr>`}</table>`;
  }

  // ---------- подсказка при планировании: что уже стоит в этом паблике ----------
  const pad = (n) => String(n).padStart(2, "0");
  const fmtGap = (m) => (m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`);

  function planningUuid() {
    if (!onPlacementPage()) return null;
    const uuid = location.pathname.split("/").pop();
    const known = (data || []).find((p) => p.uuid === uuid);
    if (known && known.group === "toschedule") return uuid;
    return /Запланируйте публикацию|Запланировать/.test(document.body.innerText) && (!known || known.group !== "scheduled" && known.group !== "published") ? uuid : null;
  }

  // Выбранные в форме дата и время (по Москве), если удаётся прочитать; иначе null.
  function readChosen() {
    const num1 = (e) => { if (!e) return null; const n = parseInt(String(e.getAttribute("aria-valuenow") ?? e.value ?? e.innerText).replace(/\D/g, ""), 10); return Number.isFinite(n) ? n : null; };
    const by = (l) => num1(document.querySelector(`[role=spinbutton][aria-label="${l}"]`) || document.querySelector(`[aria-label="${l}"]`));
    let d = by("День"), mo = by("Месяц"), y = by("Год");
    const h = by("Час"), mi = by("Минута");
    if (d == null) {
      const inp = [...document.querySelectorAll("input")].find((i) => /^\d{2}\.\d{2}\.\d{4}$/.test((i.value || "").trim()));
      if (inp) [d, mo, y] = inp.value.trim().split(".").map(Number);
    }
    if ([d, mo, h, mi].some((v) => v == null) || mo < 1 || mo > 12) return null;
    const ts = Date.parse(`${y || new Date().getFullYear()}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:00+03:00`);
    return Number.isFinite(ts) ? ts : null;
  }

  let planBusy = false, planHtml = "", planHiddenFor = null;
  async function updatePlanner() {
    if (planBusy) return;
    const uuid = planningUuid();
    if (!uuid || !panel.hidden) { planEl.hidden = true; return; }
    planBusy = true;
    try {
      if (!data || Date.now() - loadedAt > 2 * 60 * 1000) await load(true);
      const me = data.find((p) => p.uuid === uuid);
      if (!me) { planEl.hidden = true; return; }
      const { upcoming, last } = API.nearby(data, me.community, uuid);
      const chosen = readChosen();
      const gap = chosen ? API.gapMinutes(data, me.community, chosen, uuid) : null;
      const verdict = gap == null ? "" : gap < 60 ? ["red", `Почти одновременно с другим шопсом: ${fmtGap(gap)}. Сдвинь время.`]
        : gap < 180 ? ["yellow", `До ближайшего шопса ${fmtGap(gap)}. Лучше разнести на 3 часа и больше.`]
        : ["green", `До ближайшего шопса ${fmtGap(gap)}, окно свободное.`];
      const html = `<div class="ph"><span style="flex:1">Шопсы в паблике «${esc(pub(me.community))}»</span><button class="ib" id="pclose" title="Скрыть для этой заявки">✕</button></div><div class="pb">
        ${upcoming.length ? `<b>Уже запланировано:</b><ul>${upcoming.slice(0, 6).map((x) => `<li>${when(x.publishAt)} · ${esc(short(x.product, 34))}</li>`).join("")}</ul>`
          : `<div><b>Других запланированных шопсов нет.</b></div>`}
        <div class="muted">${last ? "Последний шопс вышел " + when(last.publishAt) : "Опубликованных шопсов ещё нет."}</div>
        ${chosen ? `<div style="margin-top:6px">Ты выбираешь: <b>${when(new Date(chosen).toISOString())}</b></div>` : ""}
        ${verdict ? `<div class="gap ${verdict[0]}">${verdict[1]}</div>` : ""}
        <div class="muted small" style="margin-top:6px">Правило: шопс через 1–3 часа после авторского поста и не два шопса подряд.</div></div>`;
      if (planHiddenFor === uuid) { planEl.hidden = true; return; }
      if (html !== planHtml) {
        planEl.innerHTML = html;
        planHtml = html;
        planEl.querySelector("#pclose").onclick = () => { planHiddenFor = uuid; planEl.hidden = true; };
      }
      planEl.hidden = false;
    } catch (e) {
      planEl.hidden = true;
    } finally {
      planBusy = false;
    }
  }

  // ---------- маленькое окно ----------
  async function renderMini(force) {
    mini.innerHTML = `<div class="mh"><span class="logo"><img src="${ICON_URL}" alt=""></span><b>Радар шопсов</b>
        <button class="ib" id="mr" title="Обновить">⟳</button><button class="ib" id="mx" title="Развернуть подробно">⤢</button><button class="ib" id="mc" title="Свернуть в кнопку">—</button></div>
      <div class="mb" id="mbody"><span class="muted small">Загружаю…</span></div>
      <div class="mf"><span class="muted small" id="mt"></span><span class="sp"></span><button class="more" id="mm">Подробнее</button></div>`;
    mini.querySelector("#mr").onclick = () => renderMini(true);
    mini.querySelector("#mx").onclick = mini.querySelector("#mm").onclick = () => openFull("income");
    mini.querySelector("#mc").onclick = () => setMode("fab");
    const mb = mini.querySelector("#mbody");
    try {
      await load(force);
    } catch (e) {
      mb.innerHTML = `<div class="issue err small">Не загрузилось: ${esc(e.message)}. Войдите в кабинет и нажмите ⟳.</div>`;
      return;
    }
    const t = API.totals(data);
    const td = (await history()).find((h) => h.day === today()) || { clicks: 0, orders: 0, predicted: 0 };
    const cnt = (g) => data.filter((p) => p.group === g).length;
    const free = API.byCommunity(data).reduce((a, c) => a + c.free, 0);
    const chip = (n, text, cls, to) => (n ? `<button class="chip ${cls}" data-to="${to}">${text} ${n}</button>` : "");
    mb.innerHTML = `
      <div class="lbl">Прогноз дохода</div><div class="big">${OV("predicted", t.predicted, rub)}</div>
      <div class="today">Сегодня: +${OV("todayPredicted", td.predicted, rub)} · +${OV("todayClicks", td.clicks, num)} кликов · +${OV("todayOrders", td.orders, num)} заказов</div>
      <div class="mrow"><div><b>${OV("clicks", t.clicks, num)}</b><span class="lbl">кликов</span></div><div><b>${OV("orders", t.orders, num)}</b><span class="lbl">заказов</span></div>
        <div><b>${OV("accrued", t.accrued, rub)}</b><span class="lbl">начислено</span></div></div>
      <div class="chips">${chip(cnt("toschedule"), "Запланируйте", "green", "pubs")}${chip(cnt("rejected"), "Отклонено", "red", "pubs")}
        ${chip(cnt("inwork"), "Не отправлено", "yellow", "pubs")}${chip(free, "Свободных мест", "", "pubs")}
        ${chip(cnt("moderation"), "На модерации", "", "pubs")}</div>
      <div class="total"><div class="lbl">Доход + прогноз</div><div class="big">${OV("total", (t.accrued || 0) + (t.predicted || 0), rub)}</div></div>
      <div class="cloudbox"></div>`;
    cloudPaint();
    mb.querySelectorAll(".chip").forEach((c) => (c.onclick = () => openFull(c.dataset.to)));
    mini.querySelector("#mt").textContent = "данные " + new Date(loadedAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }

  function openFull(t) {
    tab = t || tab;
    setMode("full");
  }

  async function setMode(mode) {
    await store.set({ mode });
    fab.hidden = mode !== "fab";
    mini.hidden = mode !== "mini";
    panel.hidden = mode !== "full";
    if (mode === "mini") renderMini(false);
    if (mode === "full") {
      if (!panel.firstChild) frame();
      render(false);
    }
  }

  // ---------- фактический остаток MPSTATS в карточке товара ----------
  const stockCache = new Map();
  const stockPending = new Set();

  function formatStockBadge(badge, res) {
    badge.style.display = "inline-flex";
    badge.style.alignItems = "center";
    badge.style.marginLeft = "10px";
    badge.style.padding = "2px 8px";
    badge.style.borderRadius = "6px";
    badge.style.fontSize = "12px";
    badge.style.fontWeight = "600";
    badge.style.verticalAlign = "middle";
    if (!res) {
      badge.style.background = "rgba(108,140,255,.16)";
      badge.style.color = "#839dff";
      badge.textContent = "Факт. остаток: …";
      return;
    }
    if (res.authError) {
      badge.style.background = "rgba(244,63,94,.16)";
      badge.style.color = "#fda4af";
      badge.textContent = "Факт. остаток: обновите куку MPSTATS";
      return;
    }
    if (res.stock === null || res.stock === undefined) {
      badge.style.background = "rgba(148,163,184,.16)";
      badge.style.color = "#94a3b8";
      badge.textContent = "Факт. остаток: нет данных";
      return;
    }
    badge.style.background = "rgba(34,197,94,.18)";
    badge.style.color = "#4ade80";
    const n = Number(res.stock);
    badge.textContent = `Факт. остаток (MPSTATS): ${n >= 700 ? "700+" : n} шт.`;
  }

  function findSkuInRoot(root) {
    const ozLink = root.querySelector('a[href*="ozon.ru/product/"]');
    if (ozLink) {
      const m = ozLink.href.match(/ozon\.ru\/product\/(?:[^/?]*-)?(\d{5,14})/i);
      if (m) return m[1];
    }
    const text = root.innerText || "";
    const m = text.match(/\bSKU\s*[:#]?\s*(\d{5,14})\b/i);
    return m ? m[1] : "";
  }

  function findStockAnchor(root) {
    const all = root.querySelectorAll("span, div, p");
    let best = null;
    for (const el of all) {
      if (el.closest(".sr-mp-stock")) continue;
      const t = (el.textContent || "").trim();
      if (/^В наличии\s+\S+/i.test(t) && t.length < 40) {
        best = el;
      }
    }
    if (best) return best;
    return root.querySelector('a[href*="ozon.ru/product/"]');
  }

  function injectCardMpstatsStock() {
    if (!location.href.includes("ad-products")) return;
    const roots = [...document.querySelectorAll('[role="dialog"], [class*="Modal"], [class*="modal"]')];
    if (!roots.length) roots.push(document.body);

    for (const root of roots) {
      const sku = findSkuInRoot(root);
      if (!sku) continue;
      const anchor = findStockAnchor(root);
      if (!anchor || !anchor.parentNode) continue;

      let badge = anchor.parentNode.querySelector(`.sr-mp-stock[data-sku="${sku}"]`);
      if (!badge) {
        anchor.parentNode.querySelectorAll(".sr-mp-stock").forEach((b) => b.remove());
        badge = document.createElement("span");
        badge.className = "sr-mp-stock";
        badge.dataset.sku = sku;
        anchor.insertAdjacentElement("afterend", badge);
      }

      if (stockCache.has(sku)) {
        formatStockBadge(badge, stockCache.get(sku));
      } else {
        formatStockBadge(badge, null);
        if (!stockPending.has(sku)) {
          stockPending.add(sku);
          chrome.runtime.sendMessage({ type: "stock", sku }, (resp) => {
            stockPending.delete(sku);
            const data = (resp && resp.body) || { stock: null };
            stockCache.set(sku, data);
            document.querySelectorAll(`.sr-mp-stock[data-sku="${sku}"]`).forEach((b) => formatStockBadge(b, data));
          });
        }
      }

      // Кнопка «📡 N шопсов» прямо в открытой карточке товара
      let mShops = anchor.parentNode.querySelector(`.sr-mp-shops[data-sku="${sku}"]`);
      if (!mShops) {
        anchor.parentNode.querySelectorAll(".sr-mp-shops").forEach((b) => b.remove());
        mShops = document.createElement("button");
        mShops.type = "button";
        mShops.className = "sr-mp-shops";
        mShops.dataset.sku = sku;
        mShops.style.cssText = "display:inline-flex;align-items:center;margin-left:8px;padding:2px 9px;border-radius:6px;border:none;cursor:pointer;font-size:12px;font-weight:600;vertical-align:middle;background:rgba(108,140,255,.18);color:#a9bbff";
        mShops.textContent = "📡 …";
        badge.insertAdjacentElement("afterend", mShops);
      }
      const modalTitleEl = root.querySelector("h1, h2, h3, [class*='Title'], [class*='title']");
      const modalTitle = (modalTitleEl && modalTitleEl.textContent || "").trim();
      if (modalTitle && modalTitle.length >= 6) {
        const cleanM = modalTitle.toLowerCase().replace(/\s+/g, " ").trim();
        skuByName.set(cleanM, sku);
        skuByPrefix.set(cleanM.slice(0, 18), sku);
      }
      if (catalogDataCache.has(sku)) {
        const info = catalogDataCache.get(sku);
        const cnt = info.shops_count || 0;
        mShops.textContent = `📡 ${cnt} ${cnt === 1 ? "шопс" : cnt >= 2 && cnt <= 4 ? "шопса" : "шопсов"}`;
        mShops.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          openCompetitorsPopup({ title: modalTitle || `SKU ${sku}`, sku, stock: info.stock, shops: info.shops || [] });
        };
      } else if (!catalogPending.has(sku)) {
        catalogPending.add(sku);
        chrome.runtime.sendMessage({ type: "catalog", payload: { items: [{ key: sku, sku, title: modalTitle }] } }, (resp) => {
          catalogPending.delete(sku);
          const info = (resp && resp.body && resp.body.results && resp.body.results[sku]) || { sku, stock: null, shops_count: 0, shops: [] };
          catalogDataCache.set(sku, info);
          document.querySelectorAll(`.sr-mp-shops[data-sku="${sku}"]`).forEach((btn) => {
            const cnt = info.shops_count || 0;
            btn.textContent = `📡 ${cnt} ${cnt === 1 ? "шопс" : cnt >= 2 && cnt <= 4 ? "шопса" : "шопсов"}`;
            btn.onclick = (e) => {
              e.preventDefault();
              e.stopPropagation();
              openCompetitorsPopup({ title: modalTitle || `SKU ${sku}`, sku, stock: info.stock, shops: info.shops || [] });
            };
          });
        });
      }
    }
  }

  // ---------- каталог AdBlogger: сумма с продажи, остатки и шопсы конкурентов ----------
  const skuByName = new Map();
  const skuByPrefix = new Map();
  const skuByRecId = new Map();
  const catalogDataCache = new Map();
  const catalogPending = new Set();

  window.addEventListener("message", (ev) => {
    const d = ev.data;
    if (!d || d.source !== "sr-catalog-hook" || !Array.isArray(d.items)) return;
    for (const it of d.items) {
      if (!it.sku) continue;
      const n = String(it.name || "").toLowerCase().replace(/\s+/g, " ").trim();
      if (n) {
        skuByName.set(n, it.sku);
        const pref = n.slice(0, 18);
        if (pref.length >= 8 && !skuByPrefix.has(pref)) skuByPrefix.set(pref, it.sku);
      }
      if (it.recId) skuByRecId.set(String(it.recId), it.sku);
    }
    setTimeout(enhanceCatalogCards, 80);
  });

  function closeCompetitorsPopup() {
    popBg.hidden = true;
    popBg.innerHTML = "";
  }
  popBg.onclick = (e) => { if (e.target === popBg) closeCompetitorsPopup(); };
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !popBg.hidden) closeCompetitorsPopup(); });

  function openCompetitorsPopup({ title, sku, stock, shops }) {
    const stockTxt = stock === null || stock === undefined ? "нет данных" : (Number(stock) >= 700 ? "700+ шт." : `${num(stock)} шт.`);
    popBg.innerHTML = `
      <div class="sr-pop">
        <div class="sr-pop-hd">
          <img src="${ICON_URL}" alt="">
          <b>${esc(title || "Шопсы конкурентов")}</b>
          <button class="sr-pop-x" title="Закрыть">✕</button>
        </div>
        <div class="sr-pop-sub">
          <span>SKU: <b>${esc(sku || "—")}</b></span>
          <span>Остаток (MPSTATS): <b>${esc(stockTxt)}</b></span>
          <span>В базе: <b>${shops.length}</b> ${shops.length === 1 ? "шопс" : "шопсов"}</span>
          <span style="flex:1"></span>
          ${sku ? `<a href="https://ozon.ru/product/${esc(sku)}" target="_blank" rel="noopener">Ozon ↗</a>` : ""}
          ${sku ? `<a href="https://radarshops-live.vercel.app/app/#/shops?product=${esc(sku)}" target="_blank" rel="noopener">В Радаре ↗</a>` : ""}
        </div>
        <div class="sr-pop-list">
          ${shops.length ? shops.map((s) => `
            <div class="sr-comp">
              <div class="sr-comp-main">
                <div class="sr-comp-grp">${esc(s.grp || "Сообщество ВК")}</div>
                <div class="sr-comp-meta">
                  <span>Подп.: <b>${num(s.members)}</b></span>
                  <span>Просм.: <b>${num(s.views)}</b></span>
                  <span>В час: <b>${num(s.sn)}</b></span>
                  <span>Потенциал: <b>${s.pot || 0}</b></span>
                  <span>${s.date ? msk(new Date(s.date * 1000).toISOString()) : ""}</span>
                </div>
              </div>
              <div class="sr-comp-acts">
                <a href="https://radarshops-live.vercel.app/app/#/shop?url=${encodeURIComponent(s.url)}" target="_blank" rel="noopener">Аналитика</a>
                <a class="vk" href="https://vk.com/${esc(s.url)}" target="_blank" rel="noopener">Пост ВК</a>
              </div>
            </div>
          `).join("") : `<div style="padding:16px;text-align:center;color:#94a3b8">В базе «Радара шопсов» по этому товару пока нет публикаций конкурентов.</div>`}
        </div>
      </div>`;
    popBg.querySelector(".sr-pop-x").onclick = closeCompetitorsPopup;
    popBg.hidden = false;
  }

  function resolveCardSku(card, titleText) {
    const oz = card.querySelector('a[href*="ozon.ru/product/"]');
    if (oz) {
      const m = oz.href.match(/ozon\.ru\/product\/(?:[^/?]*-)?(\d{5,14})/i);
      if (m) return m[1];
    }
    const recLink = card.querySelector('a[href*="recommendationId="]') || card.closest('a[href*="recommendationId="]');
    const href = (recLink && recLink.getAttribute("href")) || card.getAttribute("href") || "";
    const rm = href.match(/recommendationId=([^&]+)/i);
    if (rm && skuByRecId.has(rm[1])) return skuByRecId.get(rm[1]);
    const clean = String(titleText || "").replace(/\.\.\.|…/g, "").toLowerCase().replace(/\s+/g, " ").trim();
    if (!clean) return "";
    if (skuByName.has(clean)) return skuByName.get(clean);
    if (clean.length >= 8) {
      const pref = clean.slice(0, 18);
      if (skuByPrefix.has(pref)) return skuByPrefix.get(pref);
      for (const [k, v] of skuByName.entries()) {
        if (k.startsWith(clean) || (k.length >= 10 && clean.startsWith(k.slice(0, 18)))) return v;
      }
    }
    return "";
  }

  function textWithoutEarn(el) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll(".sr-earn").forEach((n) => n.remove());
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function updateCardExtraRow(row, info, title, sku) {
    const stEl = row.querySelector(".sr-ex-stock");
    const shEl = row.querySelector(".sr-ex-shops");
    if (!info) {
      stEl.textContent = sku ? "Остаток: …" : "Остаток: —";
      stEl.style.color = "#94a3b8";
      shEl.innerHTML = sku ? `📡 …` : `📡 0 шопсов`;
      return;
    }
    if (info.stock === null || info.stock === undefined) {
      stEl.textContent = "Остаток: нет данных";
      stEl.style.color = "#94a3b8";
    } else {
      const n = Number(info.stock);
      stEl.textContent = `Остаток: ${n >= 700 ? "700+" : num(n)} шт.`;
      stEl.style.color = n > 0 ? "#4ade80" : "#f87171";
    }
    const cnt = info.shops_count || 0;
    shEl.innerHTML = `📡 ${cnt} ${cnt === 1 ? "шопс" : cnt >= 2 && cnt <= 4 ? "шопса" : "шопсов"}`;
    shEl.style.background = cnt > 0 ? "rgba(108,140,255,.22)" : "rgba(148,163,184,.14)";
    shEl.style.color = cnt > 0 ? "#a9bbff" : "#94a3b8";
    shEl.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openCompetitorsPopup({ title, sku: info.sku || sku, stock: info.stock, shops: info.shops || [] });
    };
  }

  function enhanceCatalogCards() {
    if (!location.href.includes("ad-products")) return;
    const rateRe = /^\d+(?:[.,]\d+)?%\s*с продажи$/i;
    const allEls = [...document.querySelectorAll("div, span, p, h1, h2, h3, h4, h5, strong, b, a")];
    const matched = allEls.filter((el) => {
      if (el.closest("#shopsradar-root") || el.closest('[role="dialog"]')) return false;
      const t = textWithoutEarn(el);
      return rateRe.test(t);
    });
    // Берём только самый внутренний элемент с текстом "X% с продажи"
    const candidates = matched.filter((el) => !matched.some((other) => other !== el && el.contains(other)));

    const toFetch = [];
    for (const rateEl of candidates) {
      let card = rateEl.parentElement;
      for (let i = 0; i < 7 && card; i++) {
        const txt = card.innerText || "";
        const rateMatches = txt.match(/%\s*с продажи/gi);
        if (txt.includes("₽") && card.clientHeight > 140 && (!rateMatches || rateMatches.length === 1)) break;
        card = card.parentElement;
      }
      if (!card || card.closest("#shopsradar-root")) continue;

      const rateText = textWithoutEarn(rateEl);
      const rateMatch = rateText.match(/(\d+(?:[.,]\d+)?)%/);
      const rate = rateMatch ? parseFloat(rateMatch[1].replace(",", ".")) : 0;
      const cardText = textWithoutEarn(card);
      const priceMatch = cardText.match(/(\d[\d\s\u00a0]*)\s*₽/);
      const cardPrice = priceMatch ? parseInt(priceMatch[1].replace(/[\s\u00a0]/g, ""), 10) : 0;

      const lines = cardText.split("\n").map((s) => s.trim()).filter((s) => s && !/с продажи|Вернём|≈\s*\d|Остаток:|шопс/i.test(s) && !/₽\s*·\s*Ozon/i.test(s));
      const title = lines.find((s) => s.length >= 8) || lines[0] || "";
      const sku = resolveCardSku(card, title);
      const cleanTitleKey = title.replace(/\.\.\.|…/g, "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 36);
      const cacheKey = sku || (cleanTitleKey.length >= 6 ? `t:${cleanTitleKey}` : "");

      const cachedInfo = cacheKey ? catalogDataCache.get(cacheKey) : null;
      const ozonPrice = cachedInfo && Number(cachedInfo.price) > 0 ? Number(cachedInfo.price) : 0;
      const effectivePrice = ozonPrice || cardPrice;

      if (rate > 0 && effectivePrice > 0) {
        const earn = Math.round((effectivePrice * rate) / 100);
        let earnEl = rateEl.querySelector(".sr-earn");
        if (!earnEl) {
          earnEl = document.createElement("span");
          earnEl.className = "sr-earn";
          earnEl.style.cssText = "display:inline-block;margin-left:8px;padding:1px 7px;border-radius:6px;background:rgba(34,197,94,.16);color:#4ade80;font-size:12px;font-weight:700;white-space:nowrap;vertical-align:middle";
          rateEl.appendChild(earnEl);
        }
        earnEl.textContent = `≈ ${num(earn)} ₽`;
        earnEl.title = ozonPrice
          ? `От фактической цены на Ozon (MPSTATS): ${num(ozonPrice)} ₽`
          : `От цены в карточке AdBlogger: ${num(cardPrice)} ₽`;
      }

      let extra = card.querySelector(".sr-card-extra");
      if (!extra) {
        extra = document.createElement("div");
        extra.className = "sr-card-extra";
        extra.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,.08);font-size:11.5px;line-height:1.2";
        extra.innerHTML = `<span class="sr-ex-stock" style="color:#94a3b8;white-space:nowrap">Остаток: …</span><button type="button" class="sr-ex-shops" style="border:none;cursor:pointer;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:600;background:rgba(108,140,255,.16);color:#a9bbff;white-space:nowrap">📡 …</button>`;
        const metaLine = [...card.querySelectorAll("div, span, p")].find((el) => /₽\s*·\s*Ozon/i.test((el.textContent || "").trim()) && el.children.length <= 2);
        if (metaLine && metaLine.parentElement) {
          metaLine.insertAdjacentElement("afterend", extra);
        } else {
          const infoBox = rateEl.parentElement && rateEl.parentElement.parentElement ? rateEl.parentElement.parentElement : card;
          infoBox.appendChild(extra);
        }
      }

      if (!cacheKey) {
        updateCardExtraRow(extra, null, title, "");
        continue;
      }
      extra.dataset.srKey = cacheKey;
      if (catalogDataCache.has(cacheKey)) {
        updateCardExtraRow(extra, catalogDataCache.get(cacheKey), title, sku);
      } else {
        updateCardExtraRow(extra, null, title, cacheKey);
        if (!catalogPending.has(cacheKey)) {
          catalogPending.add(cacheKey);
          toFetch.push({ key: cacheKey, sku, title });
        }
      }
    }

    for (let i = 0; i < toFetch.length; i += 25) {
      const chunk = toFetch.slice(i, i + 25);
      chrome.runtime.sendMessage({ type: "catalog", payload: { items: chunk } }, (resp) => {
        const resMap = (resp && resp.body && resp.body.results) || {};
        for (const reqIt of chunk) {
          catalogPending.delete(reqIt.key);
          const info = resMap[reqIt.key] || { sku: reqIt.sku, stock: null, shops_count: 0, shops: [] };
          catalogDataCache.set(reqIt.key, info);
          document.querySelectorAll(`.sr-card-extra`).forEach((row) => {
            if (row.dataset.srKey === reqIt.key) updateCardExtraRow(row, info, reqIt.title, info.sku || reqIt.sku);
          });
        }
      });
    }
  }

  // ---------- запуск ----------
  fab.onclick = () => setMode("mini");
  store.get(["mode"]).then(({ mode }) => setMode(mode === "fab" ? "fab" : "mini"));
  load(false).catch(() => {});
  window.postMessage({ source: "sr-catalog-pull" }, "*");
  // фоновое обновление статистики раз в 10 минут даже при свёрнутом виджете
  setInterval(() => {
    load(true).then(() => { if (!mini.hidden) renderMini(false); }).catch(() => {});
  }, 10 * 60 * 1000);
  setInterval(updatePlanner, 1500);
  setInterval(injectCardMpstatsStock, 1000);
  setInterval(enhanceCatalogCards, 1200);
  let mpTimer = null;
  new MutationObserver(() => {
    clearTimeout(mpTimer);
    mpTimer = setTimeout(() => {
      injectCardMpstatsStock();
      enhanceCatalogCards();
    }, 220);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
