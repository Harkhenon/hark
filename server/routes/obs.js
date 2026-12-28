// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Adresses d'OBS : réglages de la connexion, sources de Hark! posées dans OBS, et leur ajout.

module.exports = ({ http, home, matchHarkUrl, obs, game, pluginManager, log }) => {
  const { send, sendJson, readJsonBody, fromHome, isJson } = http;

  // Réglages de la connexion à OBS, depuis l'accueil (POST JSON, page du cœur uniquement).
  async function obsAction(req, res, action) {
    if (!fromHome(req, res)) return;
    try {
      if (action === "reconnect") return sendJson(res, obs.reconnect());
      if (action !== "settings") return send(res, 404, "text/plain", "Action inconnue");
      if (!isJson(req, res)) return;
      const body = await readJsonBody(req, 2000);
      const partial = {};
      for (const k of ["enabled", "port", "password", "allowControl"]) if (k in body) partial[k] = body[k];
      return sendJson(res, obs.update(partial));
    } catch (err) {
      return send(res, 400, "text/plain", err.message);
    }
  }

  // Plugins actifs, leurs sources et versions, et où elles sont posées dans OBS.
  async function sourcesState() {
    const plugins = pluginManager.catalog().map((p) => ({ ...p, used: [] }));
    const state = { obs: { connected: false, scenes: [], current: null }, plugins, others: 0 };
    if (!obs.status().connected) return state;
    try {
      const { scenes, current, sources } = await obs.browserSources();
      state.obs = { connected: true, scenes, current };
      for (const s of sources) {
        const m = matchHarkUrl(s.url, plugins);
        if (!m) continue;
        plugins.find((p) => p.id === m.plugin).used.push({ page: m.page, version: m.version, source: s.name, scenes: s.scenes });
      }
    } catch (err) {
      state.obs.error = err.message;
    }
    return state;
  }

  // POST /api/sources/add { plugin, page, version, scene } : pose la source dans OBS (accueil et panel seulement).
  // POST /api/sources/scenes { plugin, follow?, version?, scenes? } : version selon la scène.
  async function sourcesAction(req, res, action) {
    if (!fromHome(req, res)) return;
    if (action !== "add" && action !== "scenes") return send(res, 404, "text/plain", "Action inconnue");
    if (!isJson(req, res)) return;
    try {
      const body = await readJsonBody(req, 20000);
      if (action === "scenes") {
        if (!pluginManager.catalog().some((x) => x.id === body.plugin)) throw new Error("Outil introuvable ou désactivé");
        return sendJson(res, pluginManager.setVersionScenes(body.plugin, { follow: body.follow, version: body.version ?? null, scenes: body.scenes }));
      }
      const p = pluginManager.catalog().find((x) => x.id === body.plugin);
      if (!p) throw new Error("Outil introuvable ou désactivé");
      const s = p.sources.find((x) => x.page === body.page) || (p.sources.length === 1 ? p.sources[0] : null);
      if (!s) throw new Error("Source introuvable");
      const v = body.version ? p.versions.find((x) => x.id === body.version) : null;
      if (body.version && !v) throw new Error("Version introuvable");
      const url = v ? s.url + (s.url.includes("?") ? "&" : "?") + "v=" + v.id : s.url;
      const name = ["Hark!", p.sources.length > 1 ? s.label : p.name, v ? v.name : null].filter(Boolean).join(" · ");
      const catalog = pluginManager.catalog();
      const sameAs = (other) => {
        const m = matchHarkUrl(other, catalog);
        return !!m && m.plugin === p.id && m.page === s.page && m.version === (v ? v.id : null);
      };
      const r = await obs.addBrowserSource({ scene: body.scene, name, url, width: s.width, height: s.height, sameAs });
      log(`OBS : « ${r.source} » ${r.already ? "déjà dans" : r.created ? "créée dans" : "ajoutée à"} la scène « ${r.scene} ».`);
      return sendJson(res, { ...r, url });
    } catch (err) {
      return send(res, 400, "text/plain", err.message);
    }
  }

  // POST /api/game/sources { sources: { nom: true | false } } : captures qui comptent comme un jeu (accueil seulement).
  async function gameAction(req, res, action) {
    if (!fromHome(req, res)) return;
    if (action !== "sources") return send(res, 404, "text/plain", "Action inconnue");
    if (!isJson(req, res)) return;
    try {
      game.choose((await readJsonBody(req, 100000)).sources);
      return sendJson(res, game.status());
    } catch (err) {
      return send(res, 400, "text/plain", err.message);
    }
  }

  return {
    exact: {
      "/api/obs": (req, res) => {
        // État de connexion OBS (scène, live, réglages) : pour les pages du cœur seulement,
        // comme /api/sources — les pages des plugins passent par hark.obs (permission « obs »).
        if (req.headers.origin && req.headers.origin !== home) return send(res, 403, "text/plain", "Réservé à l'accueil de Hark!");
        return sendJson(res, obs.snapshot());
      },
      "/api/game": (req, res) => {
        // Jeu capturé par OBS : pour les pages du cœur seulement (titre de la fenêtre).
        if (req.headers.origin && req.headers.origin !== home) return send(res, 403, "text/plain", "Réservé à l'accueil de Hark!");
        return sendJson(res, game.status());
      },
      "/api/sources": async (req, res) => {
        // Noms des sources et des scènes d'OBS : pour les pages du cœur seulement (pas pour les pages des plugins).
        if (req.headers.origin && req.headers.origin !== home) return send(res, 403, "text/plain", "Réservé à l'accueil de Hark!");
        return sendJson(res, await sourcesState());
      },
    },
    under: { "/api/obs/": obsAction, "/api/sources/": sourcesAction, "/api/game/": gameAction },
  };
};
