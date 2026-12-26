// Перехватчик ответов API каталога AdBlogger для сопоставления карточек с SKU Ozon.
(function () {
  if (window.__srFetchHook) return;
  window.__srFetchHook = true;
  const seen = new Map();

  function extractProducts(obj, out = []) {
    if (!obj || typeof obj !== 'object') return out;
    if (Array.isArray(obj)) {
      for (const item of obj) extractProducts(item, out);
      return out;
    }
    const name = obj.name || obj.title || obj.productName || obj.offerName || obj.product_name || '';
    let sku = obj.sku || obj.externalId || obj.external_id || obj.ozonId || obj.ozon_id || obj.productSku || obj.product_sku || obj.article || obj.itemId || obj.item_id || '';
    if (!/^\d{5,14}$/.test(String(sku))) {
      sku = '';
      for (const val of Object.values(obj)) {
        if (typeof val === 'string' && val.includes('ozon.ru')) {
          const m = val.match(/ozon\.ru\/product\/(?:[^/?]*-)?(\d{5,14})/i);
          if (m) { sku = m[1]; break; }
        }
      }
    }
    if (name && /^\d{5,14}$/.test(String(sku))) {
      const recId = String(obj.recommendationId || obj.recommendation_id || obj.id || obj.uuid || '');
      const item = { name: String(name).trim(), sku: String(sku), recId };
      out.push(item);
      seen.set(`${item.sku}:${item.name}`, item);
    }
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object') extractProducts(v, out);
    }
    return out;
  }

  function emit(list) {
    if (list && list.length) {
      window.postMessage({ source: 'sr-catalog-hook', items: list }, '*');
    }
  }

  function shouldInspect(url) {
    if (!url || typeof url !== 'string') return true;
    if (url.includes('radarshops-live.vercel.app')) return false;
    return !/\.(?:png|jpg|jpeg|webp|svg|css|js|woff2?|mp4)(?:\?|$)/i.test(url);
  }

  window.addEventListener('message', (ev) => {
    if (ev.data && ev.data.source === 'sr-catalog-pull' && seen.size) {
      emit([...seen.values()]);
    }
  });

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function (...args) {
      const res = await origFetch.apply(this, args);
      try {
        const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
        if (shouldInspect(url)) {
          res.clone().json().then((json) => emit(extractProducts(json))).catch(() => {});
        }
      } catch {}
      return res;
    };
  }

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__srUrl = typeof url === 'string' ? url : '';
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', function () {
      try {
        if (shouldInspect(this.__srUrl) && this.responseText && this.responseText[0] === '{' || (this.responseText && this.responseText[0] === '[')) {
          emit(extractProducts(JSON.parse(this.responseText)));
        }
      } catch {}
    });
    return origSend.apply(this, args);
  };
})();
