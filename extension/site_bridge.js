// Мост между сайтом radarshops-live.vercel.app и фоновым воркером расширения Шопс Радар.
(function () {
  const ver = chrome.runtime.getManifest().version;
  window.postMessage({ source: "sr-ext-ready", version: ver }, "*");

  window.addEventListener("message", (ev) => {
    const d = ev.data;
    if (!d || typeof d !== "object") return;
    if (d.source === "sr-ext-ping") {
      window.postMessage({ source: "sr-ext-ready", version: ver }, "*");
      return;
    }
    if (d.source === "sr-site-sync-req") {
      chrome.runtime.sendMessage({ type: d.auto ? "auto_bg_sync" : "force_bg_sync" }, (resp) => {
        const err = chrome.runtime.lastError ? chrome.runtime.lastError.message : null;
        window.postMessage({
          source: "sr-site-sync-done",
          auto: !!d.auto,
          ...(resp || { ok: false, error: err || "Нет ответа от расширения" }),
        }, "*");
      });
    }
  });
})();
