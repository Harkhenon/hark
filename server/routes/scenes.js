// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Adresses de la scène Hark! : mises en page (core/hark-scenes.js), fond de l'aperçu, ajout à OBS, et page /scene/<id>.

const fs = require("fs");
const { FORMATS: SCENE_FORMATS, formatOf, AUTO, AUTO_VERTICAL } = require("../core/hark-scenes");
const { scenePage } = require("../core/pages");

module.exports = ({ http, home, harkScenes, pluginManager, obs, game, broadcast, log }) => {
  const { send, sendJson, sendPage, readJsonBody, fromHome, isJson } = http;

  const sceneUrl = (id) => `${home}/scene/${encodeURIComponent(id)}`;

  // Mise en page prête à afficher : adresses des overlays (outils actifs seulement), version et suivi de la scène d'OBS.
  function resolveScene(layout, catalog = pluginManager.catalog()) {
    const items = [];
    const resolve = (it) => {
      const p = catalog.find((x) => x.id === it.plugin);
      const s = p && p.sources.find((x) => x.page === it.page);
      if (!s) return { ...it, url: null, label: it.plugin, missing: true };
      const v = it.version && p.versions.find((x) => x.id === it.version);
      // hark-scene=1 : la page suit la scène d'OBS comme une source seule (versions « selon la scène »), même dans un cadre.
      // Version verticale : muette, l'horizontale affichée en même temps joue déjà les sons.
      const url = s.url + (s.url.includes("?") ? "&" : "?") + (v ? "v=" + v.id : "hark-scene=1") + (layout.of ? "&muet=1" : "");
      // Même nom que dans l'éditeur (assets/home/hark-scene.js, labelOf) : icône, outil · overlay, version.
      const label = `${s.icon || p.icon || ""} ${p.sources.length > 1 ? p.name + " · " + s.label : p.name}${v ? " · " + v.name : ""}`.trim();
      return { ...it, version: v ? v.id : null, url, label, missing: false };
    };
    // game : les différences quand un jeu est détecté, avec leur adresse (la version peut changer).
    for (const it of layout.items) {
      const g = it.game && resolve({ plugin: it.plugin, page: it.page, ...it.game });
      items.push({ ...resolve(it), game: g });
    }
    const f = formatOf(layout);
    return { id: layout.id, name: layout.name, format: layout.format, of: layout.of, width: f.width, height: f.height, url: sceneUrl(layout.id), scenes: layout.scenes, fallback: layout.fallback, items, playing: !!game.status().game, glide: harkScenes.glide(), bg: { ...layout.bg, image: harkScenes.hasImage(layout.id) } };
  }

  // Scène automatique : la mise en page de la scène d'OBS en cours. hold : scène inconnue (OBS ou Hark! redémarre), la
  // page garde ce qu'elle montre déjà.
  // vertical : la version verticale de cette mise en page ; sans elle, rien.
  function resolveAuto(vertical) {
    const st = obs.status();
    const scene = harkScenes.autoScene();
    const main = harkScenes.forScene(scene);
    const l = vertical ? harkScenes.verticalOf(main) : main;
    return { ...(l ? resolveScene(l) : { id: null, items: [], ...(vertical ? { width: SCENE_FORMATS.vertical.width, height: SCENE_FORMATS.vertical.height } : {}) }), hold: !st.connected || !scene };
  }

  // GET /api/hark-scenes : mises en page et overlays possibles (accueil). GET /api/hark-scenes/<id> : une mise en page
  // prête à afficher (page /scene/<id>, « @auto » et « @auto-vertical » : selon la scène d'OBS). POST /api/hark-scenes/save | delete | delay | glide | obs | vertical | vertical-add : accueil seulement.
  async function harkSceneAction(req, res, rest) {
    if (req.headers.origin && req.headers.origin !== home) return send(res, 403, "text/plain", "Réservé aux pages de Hark!");
    if (req.method === "GET") {
      if (!rest) {
        const catalog = pluginManager.catalog();
        const st = obs.status();
        let scenes = [];
        if (st.connected) try { scenes = (await obs.control("scene", "list")).scenes || []; } catch {}
        return sendJson(res, { layouts: harkScenes.list().map((l) => resolveScene(l, catalog)), autoUrl: sceneUrl(AUTO), autoVerticalUrl: sceneUrl(AUTO_VERTICAL), autoDelay: harkScenes.autoDelay(), glide: harkScenes.glide(), formats: SCENE_FORMATS, catalog, game: { available: game.status().available }, obs: { connected: !!st.connected, scenes, current: st.scene || null } });
      }
      // Image de fond de l'aperçu : /api/hark-scenes/<id>/fond
      const m = /^(.+)\/fond$/.exec(rest);
      if (m) {
        const id = decodeURIComponent(m[1]);
        if (!harkScenes.hasImage(id)) return send(res, 404, "text/plain", "Pas d'image");
        res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        return res.end(fs.readFileSync(harkScenes.imagePath(id)));
      }
      const asked = decodeURIComponent(rest);
      if (asked === AUTO || asked === AUTO_VERTICAL) return sendJson(res, resolveAuto(asked === AUTO_VERTICAL));
      const l = harkScenes.get(asked);
      return l ? sendJson(res, resolveScene(l)) : send(res, 404, "text/plain", "Mise en page introuvable");
    }
    if (!fromHome(req, res)) return;
    if (!isJson(req, res)) return;
    try {
      const body = await readJsonBody(req, rest === "background" ? 3000000 : 100000);
      // Fond de l'aperçu : image du PC (data URL JPEG, réduite par l'éditeur), ou null pour l'enlever.
      if (rest === "background") {
        const id = String(body.id || "");
        const m = body.image == null ? null : /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image));
        if (body.image != null && !m) throw new Error("Image JPEG attendue.");
        harkScenes.setImage(id, m ? Buffer.from(m[1], "base64") : null);
        return sendJson(res, { ok: true, image: harkScenes.hasImage(id) });
      }
      // Fond de l'aperçu : image de la scène d'OBS choisie, ou d'une seule de ses sources (jamais enregistrée).
      if (rest === "capture") {
        if (!obs.status().connected) throw new Error("OBS n'est pas connecté.");
        return sendJson(res, await obs.sceneImage(String(body.scene || ""), String(body.source || "")));
      }
      if (rest === "delay") return sendJson(res, { delay: harkScenes.setAutoDelay(body.delay) });
      if (rest === "glide") return sendJson(res, { glide: harkScenes.setGlide(body.glide) });
      if (rest === "save") {
        const r = harkScenes.save(body.layout);
        broadcast("hark-scene", { id: r.layout.id });
        return sendJson(res, { layout: resolveScene(r.layout), layouts: r.layouts.map((l) => resolveScene(l)) });
      }
      if (rest === "delete") {
        const r = harkScenes.remove(String(body.id || ""));
        broadcast("hark-scene", { id: String(body.id || "") });
        return sendJson(res, { layouts: r.layouts.map((l) => resolveScene(l)) });
      }
      // Cadre vertical d'OBS (Aitum Vertical) : ses scènes, et la source verticale automatique à y poser.
      if (rest === "vertical") {
        if (!obs.status().connected) return sendJson(res, { connected: false, canvas: null });
        const c = await obs.verticalCanvas(sceneUrl(AUTO_VERTICAL));
        return sendJson(res, { connected: true, canvas: c && { name: c.name, scenes: c.scenes.map(({ name, has }) => ({ name, has })) } });
      }
      if (rest === "vertical-add") {
        const r = await obs.addToVertical({ scenes: Array.isArray(body.scenes) ? body.scenes.map(String) : [], name: "Hark! · Scène verticale", url: sceneUrl(AUTO_VERTICAL) });
        if (r.added.length) log(`OBS : scène Hark! verticale ajoutée dans « ${r.canvas} » (${r.added.join(", ")}).`);
        return sendJson(res, r);
      }
      // Scène automatique, dans une scène d'OBS. fixed : scènes Hark! déjà posées là, qui feraient doublon.
      if (rest === "obs" && body.id === AUTO) {
        const all = harkScenes.list();
        const f = formatOf(all.find((l) => l.scenes.includes(body.scene)) || all.find((l) => l.fallback));
        const url = sceneUrl(AUTO);
        const r = await obs.addBrowserSource({ scene: body.scene, name: "Hark! · Scène automatique", url, width: f.width, height: f.height, sameAs: (u) => u === url, refresh: false });
        const fixed = (await obs.browserSources()).sources.filter((s) => s.scenes.includes(r.scene) && all.some((l) => s.url === sceneUrl(l.id))).map((s) => s.name);
        log(`OBS : scène Hark! automatique ${r.already ? "déjà dans" : r.created ? "créée dans" : "ajoutée à"} la scène « ${r.scene} ».`);
        return sendJson(res, { ...r, url, fixed });
      }
      if (rest === "obs") {
        const l = harkScenes.get(String(body.id || ""));
        if (!l) throw new Error("Mise en page introuvable");
        const url = sceneUrl(l.id);
        const r = await obs.addBrowserSource({ scene: body.scene, name: "Hark! · Scène " + l.name, url, width: formatOf(l).width, height: formatOf(l).height, sameAs: (u) => u === url });
        log(`OBS : scène Hark! « ${l.name} » ${r.already ? "déjà dans" : r.created ? "créée dans" : "ajoutée à"} la scène « ${r.scene} ».`);
        return sendJson(res, { ...r, url });
      }
      return send(res, 404, "text/plain", "Action inconnue");
    } catch (err) {
      return send(res, 400, "text/plain", err.message);
    }
  }

  function showScene(req, res, rest) {
    const id = decodeURIComponent(rest);
    if (id !== AUTO && id !== AUTO_VERTICAL && !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) return send(res, 404, "text/plain", "Introuvable");
    return sendPage(res, () => scenePage(id));
  }

  return {
    exact: { "/api/hark-scenes": (req, res) => harkSceneAction(req, res, "") },
    under: { "/api/hark-scenes/": harkSceneAction, "/scene/": showScene },
  };
};
