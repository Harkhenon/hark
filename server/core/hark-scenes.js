// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Scène Hark! : plusieurs overlays des outils dans une seule source navigateur plein écran (1920×1080).
// Chaque mise en page (« Jeu », « Discussion »…) a sa propre adresse : /scene/<id>. Stockées dans scenes-hark.json :
//   [{ id, name, items: [{ id, plugin, page, version, x, y, w, h, hidden }] }]
// x, y, w, h en pixels de la scène 1920×1080 ; l'ordre des items est l'ordre d'empilement (le dernier dessus).

const fs = require("fs");
const path = require("path");

const WIDTH = 1920;
const HEIGHT = 1080;
const MAX_LAYOUTS = 20;
const MAX_ITEMS = 30;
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

function cleanItem(it, ids) {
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
  const items = (Array.isArray(l.items) ? l.items : []).map((it) => cleanItem(it, ids)).filter(Boolean).slice(0, MAX_ITEMS);
  return { id, name, items };
}

function cleanLayouts(list) {
  const taken = new Set();
  return (Array.isArray(list) ? list : []).map((l) => cleanLayout(l, taken)).filter(Boolean).slice(0, MAX_LAYOUTS);
}

function createHarkScenes({ dataDir, readJson, writeJson }) {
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
    return { layouts: all };
  }

  return { list, get, save, remove, file };
}

module.exports = { createHarkScenes, cleanLayouts, WIDTH, HEIGHT, MAX_ITEMS };
