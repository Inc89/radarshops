const { sb } = require('./api');

const ENV_MP_AUTH = (process.env.MPSTATS_MP_AUTH || '').trim();
let cache = { ts: 0, mp_auth: '', status: 'missing', rawVal: {} };

async function getMpAuthSetting() {
  const now = Date.now();
  if (now - cache.ts < 30000 && cache.mp_auth) return cache;
  try {
    const rows = await sb('settings?key=eq.mpstats_mp_auth&select=value&limit=1');
    const val = (Array.isArray(rows) && rows[0]?.value) || {};
    const mp = String(val.mp_auth || ENV_MP_AUTH || '').trim();
    cache = { ts: now, mp_auth: mp, status: mp ? (val.status || 'ok') : 'missing', rawVal: val };
    return cache;
  } catch {
    return { ts: now, mp_auth: ENV_MP_AUTH, status: ENV_MP_AUTH ? 'ok' : 'missing', rawVal: {} };
  }
}

async function setMpAuthStatus(status, lastError) {
  if (cache.status === status && !lastError) return;
  cache.status = status;
  cache.ts = Date.now();
  try {
    const nextVal = { ...cache.rawVal, mp_auth: cache.mp_auth, status, last_error: lastError || '' };
    await sb('settings?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: { key: 'mpstats_mp_auth', value: nextVal, updated_at: new Date().toISOString() },
    });
  } catch {}
}

async function fetchChunk5(chunk, mpAuth) {
  const r = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/warehouses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `mp_auth=${mpAuth}`,
    },
    body: JSON.stringify({ skus: chunk }),
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(4500) : undefined,
  });
  return r;
}

/**
 * Запрашивает live-остатки (FBS + FBO) из MPSTATS пачками по 5 SKU
 * (ограничение эндпоинта MPSTATS — максимум 5 SKU на один запрос).
 */
async function fetchStocksBySkus(rawSkus) {
  const cfg = await getMpAuthSetting();
  if (!cfg.mp_auth) return { ok: false, configured: false, authError: false, stocks: {} };
  if (cfg.status === 'expired') return { ok: false, configured: true, authError: true, status: 401, stocks: {} };

  const skus = [...new Set((rawSkus || []).map((s) => String(s).trim()).filter((s) => /^\d+$/.test(s)))].slice(0, 100).map(Number);
  if (!skus.length) return { ok: true, configured: true, authError: false, stocks: {} };

  const chunks = [];
  for (let i = 0; i < skus.length; i += 5) {
    chunks.push(skus.slice(i, i + 5));
  }

  const stocks = {};
  let authError = false;
  let lastStatus = 200;

  // MPSTATS режет параллельные запросы и лимитирует до 5 SKU на запрос — идём последовательно по 5 SKU.
  for (let idx = 0; idx < chunks.length; idx++) {
    const chunk = chunks[idx];
    try {
      let r = await fetchChunk5(chunk, cfg.mp_auth);
      if (r.status === 429) {
        await new Promise((res) => setTimeout(res, 700));
        r = await fetchChunk5(chunk, cfg.mp_auth);
      }
      if (r.status === 401 || r.status === 403) {
        authError = true;
        lastStatus = r.status;
        break;
      }
      if (!r.ok) {
        lastStatus = r.status;
        continue;
      }
      const json = await r.json();
      const data = json?.data || {};
      for (const [skuKey, entry] of Object.entries(data)) {
        const st = entry?.stocks;
        const lu = String(entry?.last_update || '');
        if (!st || !lu || lu.startsWith('1970-01-01')) {
          stocks[String(skuKey)] = null;
          continue;
        }
        const fbs = Number(st.fbs || 0);
        const fbo = Array.isArray(st.fbo) ? st.fbo.reduce((sum, item) => sum + Number(item?.count || 0), 0) : 0;
        stocks[String(skuKey)] = fbs + fbo;
      }
      if (idx + 1 < chunks.length) {
        await new Promise((res) => setTimeout(res, 150));
      }
    } catch {
      // ignore transient network errors on chunk
    }
  }

  if (authError) {
    await setMpAuthStatus('expired', `HTTP ${lastStatus}: кука истекла или сброшена (${new Date().toLocaleString('ru-RU')})`);
    return { ok: false, configured: true, authError: true, status: lastStatus, stocks };
  }

  if (cfg.status !== 'ok') {
    await setMpAuthStatus('ok', '');
  }

  return { ok: true, configured: true, authError: false, stocks };
}

async function fetchPageSkuPrice(sku, mpAuth) {
  const r = await fetch('https://mp-plugin.mpstats.io/api/v1/oz/page_sku', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `mp_auth=${mpAuth}`,
    },
    body: JSON.stringify({ Sku: [sku], PageSku: sku }),
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(4500) : undefined,
  });
  return r;
}

/**
 * Запрашивает актуальные цены (последний элемент pricesGraph) из MPSTATS /oz/page_sku.
 */
async function fetchPricesBySkus(rawSkus) {
  const cfg = await getMpAuthSetting();
  if (!cfg.mp_auth) return { ok: false, configured: false, authError: false, prices: {} };
  if (cfg.status === 'expired') return { ok: false, configured: true, authError: true, status: 401, prices: {} };

  const skus = [...new Set((rawSkus || []).map((s) => String(s).trim()).filter((s) => /^\d+$/.test(s)))].slice(0, 100).map(Number);
  if (!skus.length) return { ok: true, configured: true, authError: false, prices: {} };

  const prices = {};
  let authError = false;
  let lastStatus = 200;

  for (let w = 0; w < skus.length; w += 5) {
    if (authError) break;
    const wave = skus.slice(w, w + 5);
    const results = await Promise.all(
      wave.map(async (sku) => {
        try {
          let r = await fetchPageSkuPrice(sku, cfg.mp_auth);
          if (r.status === 429) {
            await new Promise((res) => setTimeout(res, 600));
            r = await fetchPageSkuPrice(sku, cfg.mp_auth);
          }
          if (r.status === 401 || r.status === 403) return { sku, authError: true, status: r.status };
          if (!r.ok) return { sku, ok: false, status: r.status };
          const json = await r.json();
          const graph = json?.items?.[String(sku)]?.pricesGraph;
          const last = Array.isArray(graph) && graph.length ? Number(graph[graph.length - 1]) : 0;
          return { sku, ok: true, price: Number.isFinite(last) && last > 0 ? Math.round(last) : null };
        } catch {
          return { sku, ok: false };
        }
      })
    );

    for (const res of results) {
      if (res.authError) {
        authError = true;
        lastStatus = res.status;
        break;
      }
      if (res.ok) prices[String(res.sku)] = res.price;
      else if (res.status) lastStatus = res.status;
    }

    if (!authError && w + 5 < skus.length) {
      await new Promise((res) => setTimeout(res, 100));
    }
  }

  if (authError) {
    await setMpAuthStatus('expired', `HTTP ${lastStatus}: кука истекла или сброшена (${new Date().toLocaleString('ru-RU')})`);
    return { ok: false, configured: true, authError: true, status: lastStatus, prices };
  }

  return { ok: true, configured: true, authError: false, prices };
}

module.exports = { fetchStocksBySkus, fetchPricesBySkus, getMpAuthSetting, setMpAuthStatus };
