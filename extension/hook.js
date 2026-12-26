// Лёгкий перехватчик ответов API каталога AdBlogger для сопоставления карточек с SKU Ozon.
(function () {
  if (window.__srFetchHook) return;
  window.__srFetchHook = true;

  function extractProducts(obj, out = []) {
    if (!obj || typeof obj !== 'object') return out;
    if (Array.isArray(obj)) {
      for (const item of obj) extractProducts(item, out);
      return out;
    }
    const name = obj.name || obj.title || obj.productName || '';
    const extUrl = obj.externalURL || obj.externalUrl || obj.ozonUrl || obj.url || '';
    let sku = obj.sku || obj.externalId || obj.ozonId || obj.productSku || '';
    if (!sku && typeof extUrl === 'string') {
      const m = extUrl.match(/ozon\.ru\/product\/(?:[^/?]*-)?(\d{5,14})/i);
      if (m) sku = m[1];
    }
    if (name && /^\d{5,14}$/.test(String(sku))) {
      out.push({
        name: String(name).trim(),
        sku: String(sku),
        recId: obj.recommendationId || obj.id || obj.uuid || '',
      });
    }
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object') extractProducts(v, out);
    }
    return out;
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function (...args) {
      const res = await origFetch.apply(this, args);
      try {
        const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
        if (url.includes('/api/') && (url.includes('product') || url.includes('catalog') || url.includes('recommend') || url.includes('soco'))) {
          res.clone().json().then((json) => {
            const list = extractProducts(json);
            if (list.length) {
              window.postMessage({ source: 'sr-catalog-hook', items: list }, '*');
            }
          }).catch(() => {});
        }
      } catch {}
      return res;
    };
  }
})();
