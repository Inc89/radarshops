const sb = require('./lib/supabase');

const ENV_MP_AUTH = (process.env.MPSTATS_MP_AUTH || '').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadMpAuth() {
  try {
    const rows = await sb.sbFetch('settings?key=eq.mpstats_mp_auth&select=value&limit=1');
    const val = (Array.isArray(rows) && rows[0]?.value) || {};
    return { mp_auth: String(val.mp_auth || ENV_MP_AUTH || '').trim(), rawVal: val };
  } catch (e) {
    console.error('Ошибка чтения mp_auth из Supabase:', e.message);
    return { mp_auth: ENV_MP_AUTH, rawVal: {} };
  }
}

async function saveMpAuthStatus(rawVal, mpAuth, status, lastError) {
  try {
    await sb.sbFetch('settings?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        key: 'mpstats_mp_auth',
        value: { ...rawVal, mp_auth: mpAuth, status, last_error: lastError || '' },
        updated_at: new Date().toISOString(),
      }),
    });
  } catch (e) {
    console.error('Ошибка записи статуса mp_auth:', e.message);
  }
}

async function fetchStocksChunk5(chunk, mpAuth) {
  let r = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/warehouses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `mp_auth=${mpAuth}` },
    body: JSON.stringify({ skus: chunk }),
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 429) {
    await sleep(1000);
    r = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/warehouses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: `mp_auth=${mpAuth}` },
      body: JSON.stringify({ skus: chunk }),
      signal: AbortSignal.timeout(8000),
    });
  }
  return r;
}

async function fetchPriceSingle(sku, mpAuth) {
  let r = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/page_sku', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `mp_auth=${mpAuth}` },
    body: JSON.stringify({ Sku: [sku], PageSku: sku }),
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 429) {
    await sleep(1000);
    r = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/page_sku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: `mp_auth=${mpAuth}` },
      body: JSON.stringify({ Sku: [sku], PageSku: sku }),
      signal: AbortSignal.timeout(8000),
    });
  }
  return r;
}

async function getSkusToUpdate(staleBefore) {
  const seen = new Set();
  const list = [];
  for (let offset = 0; ; offset += 1000) {
    const rows = await sb.sbFetch(
      `shops?select=sku,stock_updated_at&or=(stock_updated_at.is.null,stock_updated_at.lt.${staleBefore})&order=pot.desc&limit=1000&offset=${offset}`
    );
    if (!Array.isArray(rows) || !rows.length) break;
    for (const r of rows) {
      const s = String(r.sku || '').trim();
      if (/^\d+$/.test(s) && !seen.has(s)) {
        seen.add(s);
        list.push(Number(s));
      }
    }
    if (rows.length < 1000) break;
  }
  return list;
}

async function main() {
  if (!sb.isConfigured()) {
    console.error('Supabase не настроен.');
    process.exit(1);
  }
  const { mp_auth, rawVal } = await loadMpAuth();
  if (!mp_auth) {
    console.error('Кука mp_auth не найдена в Supabase settings и MPSTATS_MP_AUTH.');
    process.exit(1);
  }

  const now = Math.floor(Date.now() / 1000);
  const staleBefore = now - 23 * 3600;
  const skus = await getSkusToUpdate(staleBefore);
  console.log(`Уникальных числовых SKU для суточного обновления: ${skus.length}`);
  if (!skus.length) {
    console.log('Все SKU в базе уже обновлены за последние 23 часа.');
    return;
  }

  const startMs = Date.now();
  const MAX_MS = Number(process.env.MAX_RUN_MS || 150 * 60 * 1000);
  let updated = 0;
  let authFailed = false;

  for (let i = 0; i < skus.length; i += 5) {
    if (Date.now() - startMs > MAX_MS) {
      console.log(`Достигнут лимит времени (${Math.round(MAX_MS / 60000)} мин), обновлено ${updated}/${skus.length} SKU.`);
      break;
    }
    const chunk = skus.slice(i, i + 5);
    const stockMap = new Map();
    const priceMap = new Map();

    try {
      const stRes = await fetchStocksChunk5(chunk, mp_auth);
      if (stRes.status === 401 || stRes.status === 403) {
        authFailed = true;
        await saveMpAuthStatus(rawVal, mp_auth, 'expired', `HTTP ${stRes.status}: кука умерла при суточном сборе`);
        console.error(`MPSTATS ${stRes.status}: кука истекла, прерываем сбор.`);
        break;
      }
      if (stRes.ok) {
        const stJson = await stRes.json();
        const data = stJson?.data || {};
        for (const [k, entry] of Object.entries(data)) {
          const st = entry?.stocks;
          const lu = String(entry?.last_update || '');
          if (!st || !lu || lu.startsWith('1970-01-01')) {
            stockMap.set(String(k), null);
          } else {
            const fbs = Number(st.fbs || 0);
            const fbo = Array.isArray(st.fbo) ? st.fbo.reduce((s, x) => s + Number(x?.count || 0), 0) : 0;
            stockMap.set(String(k), fbs + fbo);
          }
        }
      }
    } catch (e) {
      console.error('Ошибка warehouses:', e.message);
    }

    const priceResults = await Promise.all(
      chunk.map(async (sku) => {
        try {
          const prRes = await fetchPriceSingle(sku, mp_auth);
          if (prRes.status === 401 || prRes.status === 403) return { sku, authError: true, status: prRes.status };
          if (!prRes.ok) return { sku, ok: false };
          const prJson = await prRes.json();
          const graph = prJson?.items?.[String(sku)]?.pricesGraph;
          const last = Array.isArray(graph) && graph.length ? Number(graph[graph.length - 1]) : 0;
          return { sku, ok: true, price: Number.isFinite(last) && last > 0 ? Math.round(last) : 0 };
        } catch {
          return { sku, ok: false };
        }
      })
    );

    for (const r of priceResults) {
      if (r.authError) {
        authFailed = true;
        await saveMpAuthStatus(rawVal, mp_auth, 'expired', `HTTP ${r.status}: кука умерла при сборе цен`);
        console.error(`MPSTATS ${r.status}: кука истекла, прерываем сбор.`);
        break;
      }
      if (r.ok) priceMap.set(String(r.sku), r.price);
    }
    if (authFailed) break;

    await Promise.all(
      chunk.map(async (sku) => {
        const k = String(sku);
        if (!stockMap.has(k) && !priceMap.has(k)) return;
        const patch = { stock_updated_at: now };
        if (stockMap.has(k)) patch.stock = stockMap.get(k);
        if (priceMap.has(k)) patch.price = priceMap.get(k);
        try {
          await sb.sbFetch(`shops?sku=eq.${encodeURIComponent(k)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify(patch),
          });
          updated++;
        } catch (e) {
          console.error(`Ошибка обновления SKU ${k}:`, e.message);
        }
      })
    );

    if ((i / 5 + 1) % 20 === 0 || i + 5 >= skus.length) {
      console.log(`[${new Date().toLocaleTimeString('ru-RU')}] Прогресс MPSTATS: ${Math.min(i + 5, skus.length)}/${skus.length} SKU | обновлено в БД: ${updated}`);
    }
    await sleep(150);
  }

  if (!authFailed) {
    await saveMpAuthStatus(rawVal, mp_auth, 'ok', '');
  }
  console.log(`Готово! Суточное обновление MPSTATS завершено, обновлено SKU: ${updated}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
