// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Événements en direct partagés entre toutes les pages d'un même plugin (utilisé par /core/client.js), et entre celles du
// cœur (base « /api », utilisé par /core/live.js).
// Le navigateur (et OBS) n'ouvre que 6 connexions à la fois vers une même adresse : avec une connexion
// par page, la 7e source d'un plugin restait vide. Ici, une seule connexion par plugin, quel que soit le
// nombre de pages ouvertes, et ses événements sont relayés à chacune.
const base = new URLSearchParams(self.location.search).get("base") || "";
const ports = new Set();
const listening = new Set();
let source = null;
let lastSettings = null; // les réglages sont renvoyés à chaque page qui arrive
let lastVersions = null; // de même pour les versions d'affichage (avant les réglages)

function send(event, data, only) {
  for (const port of only ? [only] : ports) port.postMessage({ event, data });
}

function listen(event, port) {
  if (event === "settings") {
    if (lastSettings !== null) send("settings", lastSettings, port);
    return;
  }
  if (event === "versions") {
    if (lastVersions !== null) send("versions", lastVersions, port);
    return;
  }
  if (listening.has(event)) return;
  listening.add(event);
  source.addEventListener(event, (e) => send(event, e.data));
}

function open() {
  if (source || !/^(\/api|\/plugins\/[a-z0-9][a-z0-9-]{1,39})$/.test(base)) return;
  source = new EventSource(base + "/events");
  source.onmessage = () => {};
  source.onopen = () => send("hark:ready", null); // la page sait que le relais fonctionne
  source.addEventListener("versions", (e) => {
    lastVersions = e.data;
    send("versions", e.data);
  });
  source.addEventListener("settings", (e) => {
    lastSettings = e.data;
    send("settings", e.data);
  });
}

self.onconnect = (e) => {
  const port = e.ports[0];
  ports.add(port);
  open();
  if (source && source.readyState === EventSource.OPEN) send("hark:ready", null, port);
  port.onmessage = (m) => {
    const msg = m.data || {};
    if (msg.type === "listen" && typeof msg.event === "string") {
      ports.add(port); // aussi au retour d'une page mise en cache
      listen(msg.event, port);
    }
    else if (msg.type === "bye") ports.delete(port);
  };
  port.start();
};
