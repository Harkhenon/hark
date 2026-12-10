// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Outil commun pour les pages des plugins (overlays, onglets du panel).
// Dans une page de plugin : <script src="/core/client.js"></script>, puis l'objet « Hark » :
//   Hark.settings()            -> { settings, defaults }
//   Hark.saveSettings({...})   -> réglages enregistrés (seules les clés données changent)
//   Hark.on("settings", fn)    -> appelé à chaque changement de réglage (et au chargement)
//   Hark.on("mon-event", fn)   -> événements envoyés par le code du plugin (hark.broadcast)
//   Hark.api("chemin", data?)  -> appelle hark.http.get / hark.http.post du plugin
//   Hark.media.list(), Hark.media.upload(fichier)   (plugins avec l'autorisation « media »)
(() => {
  // Pages de réglages (celles qui chargent /core/forms.css) : mode clair / sombre et thème de Hark!.
  // Les overlays affichés dans OBS n'en chargent jamais.
  if (document.querySelector('link[href*="/core/forms.css"]') && !document.querySelector('script[src*="/core/appearance.js"]')) {
    const script = document.createElement("script");
    script.src = "/core/appearance.js";
    document.head.append(script);
  }

  const id = (location.pathname.match(/^\/plugins\/([a-z0-9-]+)\//) || [])[1] || "";
  const base = "/plugins/" + id;
  const handlers = {};
  let source = null;

  async function check(res) {
    if (!res.ok) throw new Error((await res.text()) || "Erreur " + res.status);
    const type = res.headers.get("content-type") || "";
    return type.includes("json") ? res.json() : res.text();
  }

  let port = null; // connexion partagée par toutes les pages du plugin (voir /core/events-worker.js)

  const dispatch = (event, raw) => {
    let data = null;
    try { data = JSON.parse(raw); } catch {}
    (handlers[event] || []).forEach((h) => h(data));
  };

  // Connexion directe : navigateurs sans SharedWorker, ou si le relais n'a pas pu démarrer.
  function connectDirect() {
    port = null;
    source = new EventSource(base + "/events");
    source.onmessage = () => {};
    for (const event of Object.keys(handlers)) source.addEventListener(event, (e) => dispatch(event, e.data));
  }

  function connect() {
    if (source || port) return;
    if (typeof SharedWorker === "function" && id) {
      try {
        const worker = new SharedWorker("/core/events-worker.js?base=" + encodeURIComponent(base), { name: "hark-events:" + base });
        port = worker.port;
        // Relais muet (navigateur qui bloque le réseau des workers…) : connexion directe après 5 s.
        const fallback = setTimeout(() => { if (port) { port.postMessage({ type: "bye" }); connectDirect(); } }, 5000);
        port.onmessage = (m) => {
          if (m.data.event === "hark:ready") return clearTimeout(fallback);
          if (port) dispatch(m.data.event, m.data.data);
        };
        worker.onerror = () => { clearTimeout(fallback); if (port) connectDirect(); };
        port.start();
        addEventListener("pagehide", () => port && port.postMessage({ type: "bye" }));
        addEventListener("pageshow", (e) => { if (e.persisted && port) for (const ev of Object.keys(handlers)) port.postMessage({ type: "listen", event: ev }); });
        return;
      } catch {
        port = null;
      }
    }
    connectDirect();
  }

  window.Hark = Object.freeze({
    id,
    base,
    settings: () => fetch(base + "/settings", { cache: "no-store" }).then(check),
    saveSettings: (partial) =>
      fetch(base + "/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(partial) }).then(check),
    api(route, data) {
      const url = base + "/api/" + String(route).replace(/^\/+/, "");
      if (data === undefined) return fetch(url, { cache: "no-store" }).then(check);
      return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(check);
    },
    on(event, fn) {
      connect();
      if (!handlers[event]) {
        handlers[event] = [];
        if (port) port.postMessage({ type: "listen", event });
        else source.addEventListener(event, (e) => dispatch(event, e.data));
      }
      handlers[event].push(fn);
    },
    media: Object.freeze({
      list: () => fetch(base + "/media", { cache: "no-store" }).then(check),
      upload: (file) =>
        fetch(base + "/media", {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(file.name) },
          body: file,
        }).then(check),
    }),
  });
})();
