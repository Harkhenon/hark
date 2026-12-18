// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Adresses des plugins : liste et actions (installer, activer, désinstaller…), et événements de test.

const { TEST_TYPES, makeTestEvent } = require("../core/test-events");

module.exports = ({ http, pluginManager, twitch, stats, log }) => {
  const { send, sendJson, readJsonBody, readZip, fromHome, isJson, isZip } = http;

  // Actions sur les plugins depuis l'accueil (POST JSON, page du cœur uniquement).
  async function pluginAction(req, res, action) {
    if (!fromHome(req, res)) return;
    try {
      if (action === "upload") {
        if (!isZip(req, res)) return;
        return sendJson(res, pluginManager.prepareInstall(await readZip(req)));
      }
      if (!isJson(req, res)) return;
      const body = await readJsonBody(req);
      if (action === "bundled") return sendJson(res, pluginManager.prepareBundled(body.id));
      switch (action) {
        case "scan": pluginManager.scan(); break;
        case "confirm": pluginManager.confirmInstall(body.token); break;
        case "cancel": pluginManager.cancelInstall(body.token); break;
        case "enable": pluginManager.enable(body.id); break;
        case "disable": pluginManager.disable(body.id); break;
        case "uninstall": pluginManager.uninstall(body.id, body.keepData !== false); break;
        case "home-action": pluginManager.homeAction(body.id, body.action); return sendJson(res, { ok: true });
        default: return send(res, 404, "text/plain", "Action inconnue");
      }
      return sendJson(res, pluginManager.list());
    } catch (err) {
      log("Plugins :", err.message);
      return send(res, 400, "text/plain", err.message);
    }
  }

  // Mode test : faux événement envoyé aux plugins (fenêtre « Tester » du panel, pages du cœur seulement ;
  // body.plugin : à ce plugin seulement). Rien ne part vers Twitch.
  async function testEvent(req, res) {
    if (!fromHome(req, res)) return;
    if (!isJson(req, res)) return;
    try {
      const body = await readJsonBody(req, 4000);
      const e = makeTestEvent(String(body.type || ""), body, twitch.user());
      const only = typeof body.plugin === "string" && body.plugin ? body.plugin : null;
      const got = pluginManager.dispatchEvent(body.type, e, only);
      stats.remember(body.type, e);
      log(`Test : ${TEST_TYPES[body.type]} (${got.length ? got.join(", ") : "aucun plugin"}).`);
      return sendJson(res, { type: body.type, plugins: got });
    } catch (err) {
      return send(res, 400, "text/plain", err.message);
    }
  }

  // ?plugin=<id> : seulement les événements que ce plugin écoute (et qu'il peut recevoir : plugin lancé).
  function testTypes(req, res, url) {
    const id = url.searchParams.get("plugin");
    if (!id) return sendJson(res, TEST_TYPES);
    const p = pluginManager.get(id);
    const events = p && p.child ? p.manifest.permissions.events : [];
    return sendJson(res, Object.fromEntries(Object.entries(TEST_TYPES).filter(([t]) => events.includes(t))));
  }

  return {
    exact: {
      "/api/plugins": (req, res) => sendJson(res, pluginManager.list()),
      "/api/test/types": testTypes,
      "/api/test/event": testEvent,
    },
    under: { "/api/plugins/": pluginAction },
  };
};
