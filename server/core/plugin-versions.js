// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Versions d'affichage d'un plugin : plusieurs apparences du même outil, une par source OBS (?v=<id>) ou selon la
// scène affichée dans OBS.
// Une version garde seulement les réglages qui diffèrent de la Principale (settings.json) et hérite du reste.
// Une page l'affiche avec ?v=<id> ; l'identifiant vient du nom à la création et ne change plus.

const fs = require("fs");
const path = require("path");
const { readJson, writeJson } = require("./files");
const { sanitizeSettings } = require("./settings");

const VERSION_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_VERSIONS = 30;

// currentScene() : scène affichée dans OBS ; broadcast(id, événement, données) : aux pages ouvertes du plugin.
function createVersions({ dataDirOf, currentScene, broadcast }) {
  const versionsFile = (id) => path.join(dataDirOf(id), "versions.json");

  // Garde les réglages connus (types du manifeste) qui ne sont pas communs à toutes les versions.
  function sanitizeOverrides(p, input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return {};
    const full = sanitizeSettings(input, p.manifest.settings);
    const shared = new Set(p.manifest.shared);
    const out = {};
    for (const k of Object.keys(input)) {
      if (!Object.prototype.hasOwnProperty.call(full, k)) continue;
      // Réglages liés à une couleur (<clé>Mode, <clé>2, <clé>Angle) : communs si leur couleur l'est.
      const owner = Object.prototype.hasOwnProperty.call(p.manifest.settings, k) ? k : k.replace(/(Mode|2|Angle)$/, "");
      if (shared.has(owner)) continue;
      out[k] = full[k];
    }
    return out;
  }

  function sanitizeVersion(p, v) {
    if (!v || typeof v !== "object" || !VERSION_ID_RE.test(String(v.id)) || v.id === "principale") return null;
    return {
      id: String(v.id),
      name: String(v.name || v.id).trim().slice(0, 40) || String(v.id),
      overrides: sanitizeOverrides(p, v.overrides),
      scenes: Array.isArray(v.scenes) ? v.scenes.filter((s) => typeof s === "string" && s.length <= 200).slice(0, 50) : [],
    };
  }

  // versions.json : { follow, versions: [...] } (0.2.2 : la liste seule).
  function load(p) {
    const raw = readJson(versionsFile(p.manifest.id), []);
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.versions) ? raw.versions : [];
    const seen = new Set(), scenes = new Set();
    p.versions = list.map((v) => sanitizeVersion(p, v)).filter((v) => v && !seen.has(v.id) && seen.add(v.id)).slice(0, MAX_VERSIONS);
    // Une scène ne mène qu'à une version (la première qui la cite).
    for (const v of p.versions) v.scenes = v.scenes.filter((s) => !scenes.has(s) && scenes.add(s));
    p.follow = !Array.isArray(raw) && raw?.follow === true;
  }

  function save(p) {
    fs.mkdirSync(dataDirOf(p.id), { recursive: true });
    writeJson(versionsFile(p.id), { follow: p.follow, versions: p.versions });
    broadcast(p.id, "versions", map(p));
  }

  // Version selon la scène d'OBS (si « Changer de version selon la scène » est activé) : pour les pages sans ?v=.
  function auto(p) {
    if (!p.follow) return null;
    const scene = currentScene();
    return (scene && p.versions.find((v) => v.scenes.includes(scene))?.id) || null;
  }

  // Ce que reçoivent les pages : { versions: { id: overrides }, auto } (la Principale n'y est pas ; auto : version
  // de la scène en cours pour les pages sans ?v=, null sinon).
  // build : empreinte de Hark! et des fichiers du plugin. Une page (source OBS) qui la voit changer en se reconnectant
  // se recharge : après une mise à jour, elle prend les nouveaux fichiers sans rafraîchir la source à la main.
  const map = (p) => ({ versions: Object.fromEntries(p.versions.map((v) => [v.id, v.overrides])), auto: auto(p), build: p.build });
  const settingsFor = (p, vid) => {
    if (vid === "auto") vid = auto(p);
    const v = vid && p.versions.find((x) => x.id === vid);
    return v ? { ...p.settings, ...v.overrides } : p.settings;
  };

  // Réglages « selon la scène » (depuis le cœur : accueil et panel) : scènes d'une version, interrupteur du plugin.
  function setScenes(p, { version, scenes, follow }) {
    if (typeof follow === "boolean") p.follow = follow;
    if (version != null) {
      const v = p.versions.find((x) => x.id === version);
      if (!v) throw new Error("Version introuvable");
      const list = [...new Set((Array.isArray(scenes) ? scenes : []).filter((s) => typeof s === "string" && s && s.length <= 200))].slice(0, 50);
      for (const other of p.versions) if (other !== v) other.scenes = other.scenes.filter((s) => !list.includes(s)); // une scène, une version
      v.scenes = list;
    }
    save(p);
    return { follow: p.follow, versions: p.versions.map((v) => ({ id: v.id, name: v.name, scenes: v.scenes })) };
  }

  // Identifiant tiré du nom : « Début de live » -> « debut-de-live » (unique dans le plugin).
  function versionIdFrom(p, name) {
    const base = String(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "version";
    const taken = new Set(["principale", ...p.versions.map((v) => v.id)]);
    let id = base, n = 2;
    while (taken.has(id)) id = `${base}-${n++}`;
    return id;
  }

  function act(p, body) {
    const b = body && typeof body === "object" ? body : {};
    const name = String(b.name || "").trim().slice(0, 40);
    const find = () => {
      const v = p.versions.find((x) => x.id === b.id);
      if (!v) throw new Error("Version introuvable");
      return v;
    };
    switch (b.action) {
      case "create": {
        if (!name) throw new Error("Nom manquant");
        if (p.versions.length >= MAX_VERSIONS) throw new Error(`${MAX_VERSIONS} versions au plus`);
        const from = b.from && p.versions.find((x) => x.id === b.from);
        const v = { id: versionIdFrom(p, name), name, overrides: from ? { ...from.overrides } : sanitizeOverrides(p, b.overrides), scenes: [] };
        p.versions.push(v);
        save(p);
        return v;
      }
      case "rename": {
        if (!name) throw new Error("Nom manquant");
        const v = find();
        v.name = name;
        save(p);
        return v;
      }
      case "delete": {
        find();
        p.versions = p.versions.filter((x) => x.id !== b.id);
        save(p);
        return null;
      }
      case "save": {
        const v = find();
        v.overrides = sanitizeOverrides(p, b.overrides);
        save(p);
        return v;
      }
      default:
        throw new Error("Action inconnue");
    }
  }

  return { load, act, setScenes, auto, map, settingsFor };
}

module.exports = { createVersions };
