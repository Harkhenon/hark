// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Événements en direct du cœur (/api/events) : une seule connexion pour toutes les pages ouvertes (accueil, panel, scènes),
// partagée par /core/events-worker.js. Le navigateur n'accepte que 6 connexions à la fois vers Hark! : avec une connexion
// ou plus par page, deux onglets suffisaient à bloquer tous les enregistrements.
// HarkLive.on(événement, (e) => …) : e.data est le texte envoyé par le serveur. « open » : connexion établie ou rétablie.
(() => {
  const URL_EVENTS = "/api/events";
  const handlers = new Map(); // événement → fonctions
  let port = null; // relais partagé
  let source = null; // connexion directe
  let ready = false;

  const emit = (event, data) => (handlers.get(event) || []).forEach((h) => { try { h({ data }); } catch (err) { console.error(err); } });
  const opened = () => { ready = true; emit("open", null); };

  // Navigateur sans SharedWorker, ou relais qui ne répond pas.
  function direct() {
    if (source) return;
    if (port) try { port.postMessage({ type: "bye" }); } catch {}
    port = null;
    source = new EventSource(URL_EVENTS);
    source.addEventListener("open", opened);
    for (const event of handlers.keys()) if (event !== "open") source.addEventListener(event, (e) => emit(event, e.data));
  }

  function connect() {
    if (port || source) return;
    if (typeof SharedWorker !== "function") return direct();
    try {
      const worker = new SharedWorker("/core/events-worker.js?base=/api", { name: "hark-events:/api" });
      port = worker.port;
      const fallback = setTimeout(direct, 5000);
      port.onmessage = (m) => {
        if (!port) return;
        if (m.data.event !== "hark:ready") return emit(m.data.event, m.data.data);
        clearTimeout(fallback);
        opened();
      };
      worker.onerror = () => { clearTimeout(fallback); direct(); };
      port.start();
      addEventListener("pagehide", () => port && port.postMessage({ type: "bye" }));
      // Page reprise par « Précédent » : elle se réinscrit, et relit ce qui a changé en son absence (« open »).
      addEventListener("pageshow", (e) => {
        if (!e.persisted || !port) return;
        for (const event of handlers.keys()) if (event !== "open") port.postMessage({ type: "listen", event });
        opened();
      });
    } catch { direct(); }
  }

  function on(event, fn) {
    connect(); // avant d'ajouter l'événement : une connexion directe écoute déjà tous ceux de la liste
    const known = handlers.has(event);
    if (!known) handlers.set(event, []);
    handlers.get(event).push(fn);
    if (event === "open") { if (ready) fn({ data: null }); return; }
    if (known) return;
    if (port) port.postMessage({ type: "listen", event });
    else if (source) source.addEventListener(event, (e) => emit(event, e.data));
  }

  window.HarkLive = Object.freeze({ on });
})();
