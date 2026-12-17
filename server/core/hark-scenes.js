// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Scène Hark! : plusieurs overlays des outils dans une seule source navigateur plein écran (1920×1080 par défaut,
// ou 1440p, 720p, vertical : champ format).
// Chaque mise en page (« Jeu », « Discussion »…) a sa propre adresse : /scene/<id>. Stockées dans scenes-hark.json :
//   [{ id, name, format, bg, items: [{ id, plugin, page, version, x, y, w, h, hidden, fit, bw, bh }] }]
// x, y, w, h en pixels de la scène 1920×1080 ; l'ordre des items est l'ordre d'empilement (le dernier dessus).
// fit : « Adapter le contenu » : la page est affichée à sa taille prévue (bw×bh) puis agrandie ou réduite pour
// remplir le cadre, sans déformer (comme une source mise à l'échelle dans OBS).
// bg : fond de l'aperçu dans l'éditeur seulement (jamais dans le stream) : { mode: none|obs|image, scene, source (vide : toute la scène), opacity }.
// L'image de fond est dans scenes-hark/<id>.jpg.

const fs = require("fs");
const path = require("path");
const { readJson, writeJson } = require("./files");

// Formats de la scène (taille de la source navigateur d'OBS). x, y, w, h sont en pixels du format choisi.
const FORMATS = {
  "1080p": { width: 1920, height: 1080, label: "1920×1080 (1080p)" },
  "1440p": { width: 2560, height: 1440, label: "2560×1440 (1440p)" },
  "720p": { width: 1280, height: 720, label: "1280×720 (720p)" },
  vertical: { width: 1080, height: 1920, label: "1080×1920 (vertical)" },
};
const formatOf = (l) => FORMATS[l && l.format] || FORMATS["1080p"];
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

function cleanItem(it, ids, { width: WIDTH, height: HEIGHT } = FORMATS["1080p"]) {
  if (!it || typeof it !== "object") return null;
  const plugin = String(it.plugin || "");
  const page = String(it.page || "");
  if (!ID_RE.test(plugin) || !PAGE_RE.test(page) || page.includes("..")) return null;
  let id = String(it.id || "");
  if (!/^[a-z0-9]{2,12}$/.test(id) || ids.has(id)) { do id = "i" + Math.random().toString(36).slice(2, 8); while (ids.has(id)); }
  ids.add(id);
  const w = int(it.w, 20, WIDTH * 2, 640);
  const h = int(it.h, 20, HEIGHT * 2, 360);
  return {
    id, plugin, page,
    version: ID_RE.test(String(it.version || "")) ? String(it.version) : null,
    x: int(it.x, -w + 20, WIDTH - 20, 0),
    y: int(it.y, -h + 20, HEIGHT - 20, 0),
    w, h,
    hidden: !!it.hidden,
    fit: !!it.fit,
    bw: int(it.bw, 100, 3840, w),
    bh: int(it.bh, 100, 2160, h),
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
    id, name, format, items,
    bg: { mode: ["obs", "image"].includes(bg.mode) ? bg.mode : "none", scene: String(bg.scene || "").slice(0, 200), source: String(bg.source || "").slice(0, 200), opacity: int(bg.opacity, 10, 100, 60) },
  };
}

function cleanLayouts(list) {
  const taken = new Set();
  return (Array.isArray(list) ? list : []).map((l) => cleanLayout(l, taken)).filter(Boolean).slice(0, MAX_LAYOUTS);
}

function createHarkScenes({ dataDir }) {
  const file = path.join(dataDir, "scenes-hark.json");
  const list = () => cleanLayouts(readJson(file, []));
  const get = (id) => list().find((l) => l.id === id) || null;

  // Ajoute (sans id ou id inconnu) ou remplace une mise en page. Renvoie { layout, layouts }.
  function save(layout) {
    const all = list();
    const i = all.findIndex((l) => l.id === layout?.id);
    if (i < 0 && all.length >= MAX_LAYOUTS) throw new Error(MAX_LAYOUTS + " mises en page au maximum.");
    const name = String(layout?.name || "").replace(/\s+/g, " ").trim();
    if (!name) throw new Error("Donne un nom à la mise en page.");
    if (all.some((l, j) => j !== i && l.name.toLowerCase() === name.toLowerCase())) throw new Error(`Une mise en page s'appelle déjà « ${name} ».`);
    const taken = new Set(all.filter((_, j) => j !== i).map((l) => l.id));
    const clean = cleanLayout({ ...layout, id: i < 0 ? "" : layout.id }, taken);
    if (!clean) throw new Error("Mise en page invalide.");
    if (i < 0) all.push(clean); else all[i] = clean;
    fs.mkdirSync(dataDir, { recursive: true });
    writeJson(file, all);
    return { layout: clean, layouts: all };
  }

  function remove(id) {
    const all = list().filter((l) => l.id !== id);
    writeJson(file, all);
    if (ID_RE.test(id)) fs.rmSync(imagePath(id), { force: true });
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

  return { list, get, save, remove, file, imagePath, hasImage, setImage };
}

module.exports = { createHarkScenes, cleanLayouts, MAX_ITEMS, FORMATS, formatOf };
