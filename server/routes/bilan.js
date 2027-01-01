// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Bilan avant le live (carte de l'accueil) : Twitch, bot, OBS, outils et overlays posés dans OBS.
//   GET  /api/bilan            -> { points: [{ id, level: "ok" | "warn" | "ko", title, help, link?, action?, sources?, ignore?, wait? }] }
//   POST /api/bilan/rafraichir { sources: [noms] } : coche « Rafraîchir le navigateur quand la scène devient active ».
// Seule cette case est modifiée dans OBS, à la demande. Une taille ou une adresse a pu être choisie exprès : signalée,
// jamais changée (« ignore » : clé retenue par la page quand l'utilisateur répond « C'est voulu »).

const { formatOf, itemFor, AUTO, AUTO_VERTICAL } = require("../core/hark-scenes");

const SMALL = 0.85; // cadre signalé en dessous de 85 % de la taille conseillée : un léger écart ne coupe rien
const STARTING = 30; // secondes
const OBS_TROUBLE = {
  off: ["warn", "Connexion à OBS désactivée", "Active-la pour que Hark! vérifie tes overlays et suive ton live."],
  connecting: ["warn", "Connexion à OBS en cours…", "Hark! cherche OBS sur cet ordinateur."],
  password: ["ko", "OBS demande un mot de passe", "Recopie-le depuis OBS : Outils → Paramètres du serveur WebSocket."],
  "auth-failed": ["ko", "Mot de passe refusé par OBS", "Recopie-le depuis OBS : Outils → Paramètres du serveur WebSocket."],
  unsupported: ["ko", "OBS trop ancien", "Hark! a besoin d'OBS 28 ou plus récent."],
};

const plural = (n, one, many) => (n > 1 ? many : one);
const quote = (names) => {
  const list = names.slice(0, 4).map((n) => `« ${n} »`).join(", ");
  return names.length > 4 ? `${list} et ${names.length - 4} ${plural(names.length - 4, "autre", "autres")}` : list;
};
const tooSmall = (w, h, want) => w < want.width * SMALL || h < want.height * SMALL;

module.exports = ({ http, home, port, matchHarkUrl, obs, twitch, chat, pluginManager, harkScenes, log }) => {
  const { send, sendJson, readJsonBody, fromHome, isJson } = http;

  function twitchPoint() {
    const t = twitch.state();
    if (!t.connected) return { id: "twitch", level: "ko", title: "Twitch non connecté", help: "Les outils ne reçoivent ni follows, ni abonnements, ni raids.", link: { href: "/auth", label: "Connecter Twitch" } };
    if (t.missing.length) return { id: "twitch", level: "warn", title: "Autorisations Twitch à compléter", help: "Certaines fonctions ne marcheront pas pendant le live.", link: { href: "/auth", label: "Reconnecter" } };
    // Au démarrage, la connexion prend quelques secondes : pas une panne (la page revérifie vite, « wait »).
    if (t.eventSub !== "connecté" && process.uptime() < STARTING) return { id: "twitch", level: "warn", title: "Connexion à Twitch en cours…", help: "Hark! vient de démarrer.", wait: true };
    if (t.eventSub !== "connecté") return { id: "twitch", level: "ko", title: "Twitch n'envoie pas les événements", help: "Follows, abonnements et raids n'arrivent pas. Hark! réessaie tout seul ; si ça dure, reconnecte Twitch.", link: { href: "#connexions", label: "Voir" } };
    if (t.refused.length) return { id: "twitch", level: "warn", title: "Événements refusés par Twitch", help: t.refused.map((r) => r.label).join(", ") + ".", link: { href: "#connexions", label: "Voir" } };
    return { id: "twitch", level: "ok", title: "Twitch connecté", help: `Compte ${t.login}, événements reçus en direct.` };
  }

  function botPoint() {
    const b = chat.state();
    if (b.connected && b.enabled && b.error) return { id: "bot", level: "warn", title: "Bot du chat en erreur", help: String(b.error), link: { href: "#bot", label: "Régler" } };
    if (b.connected && b.enabled) return { id: "bot", level: "ok", title: "Bot du chat actif", help: `Hark! écrit avec le compte ${b.login}.` };
    return { id: "bot", level: "ok", title: "Messages du chat", help: "Hark! écrit avec ton compte (pas de bot actif)." };
  }

  function toolsPoints() {
    const all = pluginManager.list();
    const broken = all.filter((p) => p.status === "error").map((p) => p.name);
    const waiting = all.filter((p) => p.status === "pending").map((p) => p.name);
    const points = [];
    if (broken.length) points.push({ id: "outils", level: "ko", title: plural(broken.length, "Un outil est arrêté sur une erreur", `${broken.length} outils sont arrêtés sur une erreur`), help: quote(broken) + ".", link: { href: "#plugins", label: "Voir" } });
    if (waiting.length) points.push({ id: "outils-attente", level: "warn", title: plural(waiting.length, "Un outil attend ton accord", `${waiting.length} outils attendent ton accord`), help: quote(waiting) + ".", link: { href: "#plugins", label: "Voir" } });
    if (!points.length) points.push({ id: "outils", level: "ok", title: "Outils en marche", help: `${all.filter((p) => p.status === "active").length} actifs, aucune erreur.` });
    return points;
  }

  // Outil d'une adresse de ce Hark!, même désactivé (matchHarkUrl ne connaît que les outils actifs).
  function inactiveTool(raw) {
    let u;
    try { u = new URL(raw); } catch { return null; }
    if (u.protocol !== "http:" || (u.port || "80") !== String(port) || !/^(([a-z0-9-]+\.)?localhost|127\.0\.0\.1)$/.test(u.hostname)) return null;
    const id = (/^\/plugins\/([a-z0-9][a-z0-9-]{1,39})\//.exec(u.pathname) || [])[1];
    const p = id && pluginManager.list().find((x) => x.id === id);
    return p && p.status !== "active" ? p : null;
  }

  // Sources de Hark! posées dans au moins une scène d'OBS, et la taille qu'il leur faut.
  async function harkSources() {
    const catalog = pluginManager.catalog();
    const layouts = harkScenes.list();
    const auto = layouts.filter((l) => l.scenes.length || l.fallback);
    const found = [];
    for (const s of (await obs.browserSources()).sources) {
      if (s.local || !s.scenes.length) continue;
      // Scène automatique : elle reste chargée d'une scène à l'autre, le rafraîchissement ne la concerne pas.
      if (s.url.split(/[?#]/)[0] === `${home}/scene/${encodeURIComponent(AUTO)}`) { found.push({ ...s, refresh: true, auto, want: formatOf(auto.find((l) => l.fallback) || auto[0]) }); continue; }
      if (s.url.split(/[?#]/)[0] === `${home}/scene/${encodeURIComponent(AUTO_VERTICAL)}`) { found.push({ ...s, refresh: true, layout: layouts.filter((l) => auto.some((m) => m.id === l.of)), want: formatOf({ format: "vertical" }) }); continue; }
      const layout = layouts.find((l) => s.url.split(/[?#]/)[0] === `${home}/scene/${encodeURIComponent(l.id)}`);
      if (layout) { found.push({ ...s, layout, want: formatOf(layout) }); continue; }
      const m = matchHarkUrl(s.url, catalog);
      if (m) { found.push({ ...s, want: catalog.find((p) => p.id === m.plugin).sources.find((x) => x.page === m.page) }); continue; }
      const off = inactiveTool(s.url);
      if (off) found.push({ ...s, off });
    }
    return { found, catalog };
  }

  async function obsPoints() {
    const st = obs.snapshot();
    if (st.state !== "connected") {
      const [level, title, help] = OBS_TROUBLE[st.state] || ["ko", "OBS injoignable", "OBS est fermé, ou son serveur WebSocket n'est pas activé."];
      return [{ id: "obs", level, title, help, link: { href: "#obs", label: "Régler" } }];
    }
    const points = [{ id: "obs", level: "ok", title: "OBS connecté", help: st.scene ? `Scène « ${st.scene} ».` : "" }];
    let found, catalog;
    try { ({ found, catalog } = await harkSources()); } catch (err) {
      return [...points, { id: "overlays", level: "warn", title: "Sources d'OBS illisibles", help: err.message }];
    }
    const active = found.filter((s) => !s.off);
    if (!active.length) points.push({ id: "overlays", level: "warn", title: "Aucun overlay dans OBS", help: "Aucune scène d'OBS n'affiche un overlay de Hark!.", link: { href: "#sources", label: "Ajouter" } });
    else points.push({ id: "overlays", level: "ok", title: "Overlays posés dans OBS", help: `${active.length} ${plural(active.length, "source", "sources")} de Hark!.` });

    const off = found.filter((s) => s.off);
    if (off.length) points.push({ id: "eteints", level: "warn", title: plural(off.length, "Une source affiche un outil éteint", `${off.length} sources affichent un outil éteint`),
      help: off.map((s) => `« ${s.name} » (${s.off.name})`).join(", ") + ".", link: { href: "#plugins", label: "Voir" } });

    if (active.some((s) => s.auto && !s.auto.length)) points.push({ id: "scene-auto", level: "warn", title: "Scène automatique vide", help: "Aucune mise en page n'est liée à une scène d'OBS : rien ne s'affiche.", link: { href: "#scene", label: "Régler" } });

    const stale = active.filter((s) => !s.refresh);
    if (stale.length) points.push({ id: "rafraichir", level: "warn", title: "Rafraîchissement au changement de scène à cocher", action: "refresh", sources: stale.map((s) => s.name),
      help: `Sans lui, le générique de fin et les animations peuvent ne pas repartir : ${quote(stale.map((s) => s.name))}.` });

    for (const s of active) {
      if (!tooSmall(s.width, s.height, s.want)) continue;
      points.push({ id: "taille:" + s.name, level: "warn", title: `Cadre petit : « ${s.name} »`, ignore: `${s.name}:${s.width}x${s.height}`,
        help: `${s.width} × ${s.height} dans OBS, ${s.want.width} × ${s.want.height} conseillé. Vérifie que rien n'est coupé.` });
    }
    // Overlays d'une scène Hark! affichés à leur taille réelle (« Adapter le contenu » les réduirait sans rien couper).
    for (const layout of new Set(active.flatMap((s) => s.auto || s.layout || []))) {
      // Avec et sans jeu : une seule remarque par overlay, sur le premier cadre trop petit.
      for (const both of layout.items) {
        const it = [both, itemFor(both, true)].find((v) => { const w = catalog.find((x) => x.id === v.plugin)?.sources.find((x) => x.page === v.page); return w && !v.hidden && !v.fit && tooSmall(v.w, v.h, w); }) || both;
        const p = catalog.find((x) => x.id === it.plugin), want = p?.sources.find((x) => x.page === it.page);
        if (!want || it.hidden || it.fit || !tooSmall(it.w, it.h, want)) continue;
        const label = p.sources.length > 1 ? `${p.name} · ${want.label}` : p.name;
        points.push({ id: `cadre:${layout.id}:${it.plugin}:${it.page}`, level: "warn", title: `Cadre petit : « ${label} »`, ignore: `${layout.id}:${it.plugin}:${it.page}:${it.w}x${it.h}`,
          help: `Scène Hark! « ${layout.name} » : ${it.w} × ${it.h}, ${want.width} × ${want.height} conseillé. Vérifie que rien n'est coupé.`, link: { href: "#scene", label: "Ouvrir" } });
      }
    }
    return points;
  }

  async function show(req, res) {
    // Noms des scènes et des sources d'OBS : pour les pages du cœur seulement.
    if (req.headers.origin && req.headers.origin !== home) return send(res, 403, "text/plain", "Réservé à l'accueil de Hark!");
    return sendJson(res, { points: [twitchPoint(), botPoint(), ...(await obsPoints()), ...toolsPoints()] });
  }

  async function act(req, res, action) {
    if (!fromHome(req, res)) return;
    if (action !== "rafraichir") return send(res, 404, "text/plain", "Action inconnue");
    if (!isJson(req, res)) return;
    try {
      const body = await readJsonBody(req, 20000);
      const asked = new Set(Array.isArray(body.sources) ? body.sources.map(String) : []);
      // Seulement des sources de Hark!, où la case manque vraiment.
      const names = (await harkSources()).found.filter((s) => !s.off && !s.refresh && asked.has(s.name)).map((s) => s.name);
      for (const n of names) await obs.refreshOnShow(n);
      if (names.length) log(`OBS : rafraîchissement au changement de scène coché pour ${quote(names)}.`);
      return sendJson(res, { done: names.length });
    } catch (err) {
      return send(res, 400, "text/plain", err.message);
    }
  }

  return { exact: { "/api/bilan": show }, under: { "/api/bilan/": act } };
};
