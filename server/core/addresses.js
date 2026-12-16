// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Adresses de Hark! : origines séparées du cœur et des plugins, anciennes adresses, et reconnaissance des pages de
// Hark! parmi les sources d'OBS.

const { RENAMED_PLUGINS } = require("./plugins");

// Anciennes adresses (sources OBS déjà configurées) -> pages et API des plugins officiels.
const LEGACY_ROUTES = {
  "/chat": "/plugins/chat/chat.html",
  "/overlay/alerts": "/plugins/alertes/alerts.html",
  "/overlay/follower": "/plugins/badges-twitch/follower.html",
  "/overlay/subscriber": "/plugins/badges-twitch/subscriber.html",
  "/api/latest": "/plugins/badges-twitch/api/latest",
  "/api/follower": "/plugins/badges-twitch/api/follower",
  "/api/subscriber": "/plugins/badges-twitch/api/subscriber",
  "/follower.txt": "/plugins/badges-twitch/api/follower.txt",
  "/subscriber.txt": "/plugins/badges-twitch/api/subscriber.txt",
};

const pluginIdOfPath = (p) => (/^\/plugins\/([a-z0-9][a-z0-9-]{1,39})(\/|$)/.exec(p) || [])[1] || null;

function createAddresses({ port }) {
  // Sécurité : seules les requêtes adressées à « localhost » sont acceptées. Un site web malveillant
  // qui ferait pointer son propre nom de domaine vers 127.0.0.1 (« DNS rebinding ») est ainsi refusé.
  const ALLOWED_HOSTS = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);

  // Des « origines » séparées pour le navigateur : le cœur sur http://localhost, chaque plugin sur
  // http://<id>.localhost (même ordinateur). Le navigateur empêche ainsi la page d'un plugin d'agir
  // sur le cœur ou sur un autre plugin (par exemple envoyer un message dans le chat à sa place).
  const home = `http://localhost:${port}`;
  const PLUGIN_HOST_RE = new RegExp(`^([a-z0-9][a-z0-9-]{1,39})\\.localhost:${port}$`);
  const HARK_ORIGIN_RE = new RegExp(`^http://([a-z0-9][a-z0-9-]{1,39}\\.)?localhost:${port}$`);

  // Adresse d'une source navigateur d'OBS -> { plugin, page, version } si c'est une page de Hark! (null sinon).
  // Reconnaît les adresses des plugins (http://<id>.localhost:port/plugins/<id>/…), celles sur localhost,
  // les anciennes adresses courtes (/chat, /overlay/alerts…) et les plugins renommés.
  function matchHarkUrl(raw, catalog) {
    let u;
    try { u = new URL(raw); } catch { return null; }
    if (u.protocol !== "http:" || String(u.port || "80") !== String(port)) return null;
    if (!/^(([a-z0-9-]+\.)?localhost|127\.0\.0\.1)$/.test(u.hostname)) return null;
    let pathname = Object.hasOwn(LEGACY_ROUTES, u.pathname) ? LEGACY_ROUTES[u.pathname] : u.pathname;
    let id = pluginIdOfPath(pathname);
    if (!id) return null;
    if (Object.hasOwn(RENAMED_PLUGINS, id)) {
      pathname = `/plugins/${RENAMED_PLUGINS[id]}` + pathname.slice(`/plugins/${id}`.length);
      id = RENAMED_PLUGINS[id];
    }
    const p = catalog.find((x) => x.id === id);
    if (!p) return null;
    const rest = pathname.slice(`/plugins/${id}/`.length);
    // Page déclarée : même fichier, et mêmes paramètres que ceux de la page (ex : goal.html?goal=subs).
    const source = p.sources.find((s) => {
      const [file, query = ""] = s.page.split("?");
      if (file !== rest) return false;
      for (const [k, v] of new URLSearchParams(query)) if (u.searchParams.get(k) !== v) return false;
      return true;
    }) || p.sources.find((s) => s.page.split("?")[0] === rest);
    if (!source) return null;
    const v = u.searchParams.get("v");
    return { plugin: id, page: source.page, version: p.versions.some((x) => x.id === v) ? v : null };
  }

  return {
    home,
    // Plugin dont c'est l'origine (http://<id>.localhost), null sinon.
    pluginOfHost: (host) => (PLUGIN_HOST_RE.exec(host) || [])[1] || null,
    isAllowedHost: (host) => ALLOWED_HOSTS.has(host) || PLUGIN_HOST_RE.test(host),
    isHarkOrigin: (origin) => HARK_ORIGIN_RE.test(String(origin || "")),
    matchHarkUrl,
  };
}

module.exports = { createAddresses, pluginIdOfPath, LEGACY_ROUTES };
