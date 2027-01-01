// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Scène Hark! : plusieurs overlays des outils dans une seule source navigateur plein écran (1920×1080 par défaut,
// ou 1440p, 720p, vertical : champ format).
// Chaque mise en page (« Jeu », « Discussion »…) a sa propre adresse : /scene/<id>. Stockées dans scenes-hark.json :
//   [{ id, name, format, of, bg, scenes, fallback, items: [{ id, plugin, page, version, x, y, w, h, hidden, fit, bw, bh, persp, locked, game }] }]
// x, y, w, h en pixels de la scène 1920×1080 ; l'ordre des items est l'ordre d'empilement (le dernier dessus).
// fit : « Adapter le contenu » : la page est affichée à sa taille prévue (bw×bh) puis agrandie ou réduite pour
// remplir le cadre, sans déformer (comme une source mise à l'échelle dans OBS).
// persp : perspective (coins déplacés un par un, voir assets/scene/quad.js), null : à plat.
// locked : cadenas de l'éditeur (la place ne change plus par erreur), sans effet dans OBS.
// game : ce qui change quand un jeu est détecté (core/game.js) : { version, x, y, w, h, hidden, fit, bw, bh, persp } ;
// null : pareil avec ou sans jeu. La page de la scène passe de l'un à l'autre toute seule.
// bg : fond de l'aperçu dans l'éditeur seulement (jamais dans le stream) : { mode: none|obs|image, scene, source (vide : toute la scène), opacity }.
// L'image de fond est dans scenes-hark/<id>.jpg.
// Scène automatique (/scene/@auto) : une seule source dans OBS, qui affiche la mise en page liée à la scène en cours
// (« scenes » : noms des scènes d'OBS), sinon celle marquée « fallback » (toutes les autres scènes), sinon rien.
// Une scène n'est liée qu'à une mise en page, et une seule sert partout ailleurs. scenes-hark-auto.json : { delay },
// attente en ms entre le début de la transition d'OBS et le changement (transition stinger : son point de transition).
// Version verticale (live vertical en même temps que l'horizontal) : une mise en page à part, « of » porte l'identifiant de
// l'horizontale. Une au plus par mise en page, toujours en 1080×1920, nommée d'après elle et sans lien à elle avec les
// scènes : elle suit ceux de l'horizontale (/scene/@auto-vertical). Supprimée avec elle.

const fs = require("fs");
const path = require("path");
const { readJson, writeJson } = require("./files");
const { clean: cleanPersp, bounds } = require("../assets/scene/quad");

// Formats de la scène (taille de la source navigateur d'OBS). x, y, w, h sont en pixels du format choisi.
const FORMATS = {
  "1080p": { width: 1920, height: 1080, label: "1920×1080 (1080p)" },
  "1440p": { width: 2560, height: 1440, label: "2560×1440 (1440p)" },
  "720p": { width: 1280, height: 720, label: "1280×720 (720p)" },
  vertical: { width: 1080, height: 1920, label: "1080×1920 (vertical)" },
};
const formatOf = (l) => FORMATS[l && l.format] || FORMATS["1080p"];
const AUTO = "@auto"; // jamais l'identifiant d'une mise en page (voir ID_RE)
const AUTO_VERTICAL = "@auto-vertical"; // la version verticale de ce que montre @auto
const MAX_DELAY = 20000;
const MAX_LAYOUTS = 20;
const MAX_ITEMS = 30;
const MAX_IMAGE = 2 * 1024 * 1024;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PAGE_RE = /^[\w./-]{1,200}(\?[\w=&.%-]{0,200})?$/;

const int = (v, min, max, def) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

// Identifiant lisible à partir du nom (« Fin de live » → fin-de-live), unique dans la liste.
function slug(name, taken) {
  const base = String(name).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 30) || "scene";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

// Un overlay tel qu'il s'affiche, avec ou sans jeu détecté.
const itemFor = (it, playing) => (playing && it.game ? { ...it, ...it.game } : it);

function cleanItem(it, ids, format = FORMATS["1080p"]) {
  if (!it || typeof it !== "object") return null;
  const plugin = String(it.plugin || "");
  const page = String(it.page || "");
  if (!ID_RE.test(plugin) || !PAGE_RE.test(page) || page.includes("..")) return null;
  let id = String(it.id || "");
  if (!/^[a-z0-9]{2,12}$/.test(id) || ids.has(id)) { do id = "i" + Math.random().toString(36).slice(2, 8); while (ids.has(id)); }
  ids.add(id);
  const place = cleanPlace(it, format);
  const game = it.game && typeof it.game === "object" ? cleanPlace({ ...place, ...it.game }, format) : null;
  return { id, plugin, page, ...place, locked: !!it.locked, game: game && JSON.stringify(game) !== JSON.stringify(place) ? game : null };
}

// Place, taille, version et visibilité.
function cleanPlace(it, { width: WIDTH, height: HEIGHT }) {
  const w = int(it.w, 20, WIDTH * 2, 640);
  const h = int(it.h, 20, HEIGHT * 2, 360);
  const persp = cleanPersp(it.persp);
  const seen = bounds({ x: 0, y: 0, w, h, persp }); // ce qu'on voit, perspective comprise : 20 px au moins restent dans la scène
  return {
    version: ID_RE.test(String(it.version || "")) ? String(it.version) : null,
    x: int(it.x, Math.ceil(20 - seen.x - seen.w), Math.floor(WIDTH - 20 - seen.x), 0),
    y: int(it.y, Math.ceil(20 - seen.y - seen.h), Math.floor(HEIGHT - 20 - seen.y), 0),
    w, h,
    hidden: !!it.hidden,
    fit: !!it.fit,
    bw: int(it.bw, 100, 3840, w),
    bh: int(it.bh, 100, 2160, h),
    persp,
  };
}

function cleanLayout(l, taken) {
  if (!l || typeof l !== "object") return null;
  const name = String(l.name || "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) return null;
  let id = String(l.id || "");
  if (!ID_RE.test(id) || taken.has(id)) id = slug(name, taken);
  taken.add(id);
  const ids = new Set();
  const format = FORMATS[l.format] ? l.format : "1080p";
  const items = (Array.isArray(l.items) ? l.items : []).map((it) => cleanItem(it, ids, FORMATS[format])).filter(Boolean).slice(0, MAX_ITEMS);
  const bg = l.bg && typeof l.bg === "object" ? l.bg : {};
  return {
    id, name, format, of: ID_RE.test(l.of || "") ? String(l.of) : null, items,
    scenes: [...new Set((Array.isArray(l.scenes) ? l.scenes : []).filter((s) => typeof s === "string" && s && s.length <= 200))].slice(0, 50),
    fallback: l.fallback === true,
    bg: { mode: ["obs", "image"].includes(bg.mode) ? bg.mode : "none", scene: String(bg.scene || "").slice(0, 200), source: String(bg.source || "").slice(0, 200), opacity: int(bg.opacity, 10, 100, 60) },
  };
}

function cleanLayouts(list) {
  const taken = new Set();
  const read = (Array.isArray(list) ? list : []).map((l) => cleanLayout(l, taken)).filter(Boolean);
  // Versions verticales : rattachées à une vraie mise en page, une seule chacune ; sinon, mises en page ordinaires.
  const paired = new Set();
  for (const l of read) {
    const main = l.of && read.find((m) => m.id === l.of && m !== l && !m.of);
    if (!main || paired.has(main.id) || l.format !== "vertical") { l.of = null; continue; }
    paired.add(main.id);
    Object.assign(l, { name: main.name.slice(0, 29).trim() + " (vertical)", scenes: [], fallback: false });
  }
  const mains = new Set(read.filter((l) => !l.of).slice(0, MAX_LAYOUTS).map((l) => l.id));
  const all = read.filter((l) => mains.has(l.of || l.id));
  const linked = new Set();
  let fallback = false;
  for (const l of all) {
    l.scenes = l.scenes.filter((s) => !linked.has(s) && linked.add(s));
    l.fallback = l.fallback && !fallback;
    fallback = fallback || l.fallback;
  }
  return all;
}

function createHarkScenes({ dataDir, onAutoScene = () => {} }) {
  const file = path.join(dataDir, "scenes-hark.json");
  const list = () => cleanLayouts(readJson(file, []));
  const get = (id) => list().find((l) => l.id === id) || null;

  // Mise en page de la scène automatique pour cette scène d'OBS ; null : rien à afficher.
  function forScene(scene) {
    const all = list();
    return (scene && all.find((l) => l.scenes.includes(scene))) || all.find((l) => l.fallback) || null;
  }

  const verticalOf = (l) => (l && list().find((v) => v.of === l.id)) || null;

  // Délai de la scène automatique, et scène d'OBS qu'elle montre (en retard de ce délai sur OBS).
  const autoFile = path.join(dataDir, "scenes-hark-auto.json");
  const autoDelay = () => int(readJson(autoFile, {})?.delay, 0, MAX_DELAY, 0);
  function setAutoDelay(ms) {
    if (ms === "" || ms === null || !Number.isFinite(Number(ms))) throw new Error("Délai en millisecondes attendu.");
    setAuto({ delay: int(ms, 0, MAX_DELAY, 0) });
    return autoDelay();
  }
  function setAuto(change) {
    fs.mkdirSync(dataDir, { recursive: true });
    writeJson(autoFile, { ...readJson(autoFile, {}), ...change });
  }
  // Jeu détecté ou fermé : les overlays glissent vers leur autre place (oui, sauf si c'est coupé).
  const glide = () => readJson(autoFile, {})?.glide !== false;
  function setGlide(on) { setAuto({ glide: !!on }); return glide(); }
  let autoScene = null;
  let autoTimer = null;
  function follow(scene) {
    clearTimeout(autoTimer);
    const show = () => { autoScene = scene; onAutoScene(scene); };
    const wait = autoScene && scene && scene !== autoScene ? autoDelay() : 0; // première scène connue : tout de suite
    if (!wait) return show();
    autoTimer = setTimeout(show, wait);
    autoTimer.unref?.();
  }

  // Ajoute (sans id ou id inconnu) ou remplace une mise en page. Renvoie { layout, layouts }.
  function save(layout) {
    const all = list();
    const i = all.findIndex((l) => l.id === layout?.id);
    // Version verticale : rattachée une fois pour toutes, à sa création.
    const of = i < 0 ? layout?.of || null : all[i].of;
    if (of) {
      const main = all.find((l) => l.id === of && !l.of);
      if (!main) throw new Error("Mise en page introuvable");
      if (i < 0 && main.format === "vertical") throw new Error("Cette mise en page est déjà verticale.");
      if (i < 0 && all.some((l) => l.of === of)) throw new Error("Cette mise en page a déjà une version verticale.");
      layout = { ...layout, name: main.name, format: "vertical" };
    } else if (i < 0 && all.filter((l) => !l.of).length >= MAX_LAYOUTS) throw new Error(MAX_LAYOUTS + " mises en page au maximum.");
    else if (i >= 0 && layout.format === "vertical" && all.some((l) => l.of === all[i].id)) throw new Error("Cette mise en page a déjà une version verticale : supprime-la d'abord.");
    const name = String(layout?.name || "").replace(/\s+/g, " ").trim();
    if (!name) throw new Error("Donne un nom à la mise en page.");
    if (!of && all.some((l, j) => j !== i && !l.of && l.name.toLowerCase() === name.toLowerCase())) throw new Error(`Une mise en page s'appelle déjà « ${name} ».`);
    const taken = new Set(all.filter((_, j) => j !== i).map((l) => l.id));
    // Liens avec les scènes d'OBS : gardés s'ils ne sont pas envoyés.
    const { scenes = all[i]?.scenes, fallback = all[i]?.fallback } = layout;
    // Pareil pour la disposition « avec un jeu » de chaque overlay.
    const items = (Array.isArray(layout.items) ? layout.items : []).map((it) => (it && it.game === undefined ? { ...it, game: all[i]?.items.find((o) => o.id === it.id)?.game } : it));
    const clean = cleanLayout({ ...layout, items, scenes: of ? [] : scenes, fallback: !of && fallback, of, id: i < 0 ? (of ? slug(of + "-vertical", taken) : "") : layout.id }, taken);
    if (!clean) throw new Error("Mise en page invalide.");
    if (i < 0) all.push(clean); else all[i] = clean;
    // Le dernier choix l'emporte : la scène quitte la mise en page qui l'avait.
    for (const l of all) if (l !== clean) { l.scenes = l.scenes.filter((s) => !clean.scenes.includes(s)); if (clean.fallback) l.fallback = false; }
    fs.mkdirSync(dataDir, { recursive: true });
    const layouts = cleanLayouts(all); // noms des versions verticales à jour
    writeJson(file, layouts);
    return { layout: layouts.find((l) => l.id === clean.id), layouts };
  }

  function remove(id) {
    const gone = list().filter((l) => l.id === id || l.of === id).map((l) => l.id);
    const all = list().filter((l) => !gone.includes(l.id));
    writeJson(file, all);
    for (const old of gone) fs.rmSync(imagePath(old), { force: true });
    return { layouts: all };
  }

  // Image de fond de l'aperçu (JPEG, déjà réduite par l'éditeur) ; null l'efface.
  const imageDir = path.join(dataDir, "scenes-hark");
  const imagePath = (id) => path.join(imageDir, id + ".jpg");
  const hasImage = (id) => ID_RE.test(id) && fs.existsSync(imagePath(id));
  function setImage(id, buf) {
    if (!get(id)) throw new Error("Mise en page introuvable");
    if (!buf) return fs.rmSync(imagePath(id), { force: true });
    if (buf.length > MAX_IMAGE) throw new Error("Image trop lourde (2 Mo au maximum).");
    if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error("Image JPEG attendue.");
    fs.mkdirSync(imageDir, { recursive: true });
    fs.writeFileSync(imagePath(id), buf);
  }

  return { list, get, forScene, verticalOf, follow, autoScene: () => autoScene, autoDelay, setAutoDelay, glide, setGlide, save, remove, file, imagePath, hasImage, setImage };
}

module.exports = { createHarkScenes, cleanLayouts, itemFor, MAX_ITEMS, FORMATS, formatOf, AUTO, AUTO_VERTICAL };
