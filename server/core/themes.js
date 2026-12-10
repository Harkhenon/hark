// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Thèmes de Hark! : un dossier par thème dans themes/ (theme.json, CSS, gabarits HTML, script de style).
// Un thème ne contient jamais de code exécuté par le serveur. Dans le navigateur :
// - son CSS habille l'accueil, le panel et les onglets des plugins (jamais les overlays d'OBS) ;
// - ses gabarits HTML sont nettoyés (sanitize-html.js) puis placés dans des emplacements prévus ;
// - son script tourne dans une iframe isolée, sans réseau, et ne peut que demander des changements de style.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { readZip } = require("./zip");
const { sanitizeHtml } = require("./sanitize-html");

const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const MODES = ["dark", "light"];
const SETTING_MODES = ["auto", "dark", "light"];
const STYLE_TARGETS = ["all", "home", "panel", "plugins"];

// Emplacements HTML qu'un thème peut remplir, et ce qu'ils doivent toujours contenir.
// Un bloc obligatoire oublié par le gabarit est ajouté à la fin, pour que rien d'utile ne disparaisse.
const SLOTS = {
  "background": { label: "Fond décoratif (accueil et panel)", required: [] },
  "home.hero": { label: "En-tête de l'accueil", required: ["actions"] },
  "home.before-tabs": { label: "Accueil, avant les onglets", required: [] },
  "home.footer": { label: "Pied de page de l'accueil", required: ["credits"] },
  "panel.brand": { label: "Logo du panel", required: [] },
  "panel.footer": { label: "Pied de page du panel", required: ["credits"] },
};

// Fichiers acceptés dans un thème, et ceux que le navigateur peut recevoir tels quels.
const ALLOWED_EXT = new Set([".json", ".css", ".js", ".html", ".md", ".txt", ".png", ".jpg", ".jpeg", ".gif", ".webp",
  ".svg", ".ico", ".woff", ".woff2", ".ttf", ".otf"]);
const SERVED_TYPES = {
  ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2",
  ".ttf": "font/ttf", ".otf": "font/otf",
};
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]);
const LICENSE_FILES = ["LICENSE", "LICENSE.txt", "LICENSE.md", "LICENCE", "LICENCE.txt", "LICENCE.md"];
const FILE_RE = /^[\w.-]+(\/[\w.-]+)*$/; // chemins de fichiers d'un thème : lettres, chiffres, _ . - et /

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function isAllowedFile(rel) {
  const base = path.posix.basename(rel);
  return LICENSE_FILES.includes(base) || ALLOWED_EXT.has(path.posix.extname(rel).toLowerCase());
}

// Chemin relatif d'un fichier du thème, vérifié (pas de « .. », extension attendue, fichier présent).
function themeFile(dir, value, exts, what) {
  const rel = str(value, 200).replace(/\\/g, "/").replace(/^\.\//, "");
  if (!rel || !FILE_RE.test(rel) || rel.split("/").includes("..")) throw new Error(`${what} : chemin invalide (${value})`);
  if (!exts.includes(path.posix.extname(rel).toLowerCase())) throw new Error(`${what} : fichier ${exts.join(" ou ")} attendu (${rel})`);
  if (!fs.existsSync(path.join(dir, rel))) throw new Error(`${what} : fichier introuvable (${rel})`);
  return rel;
}

function validateManifest(raw, dir) {
  if (!raw || typeof raw !== "object") throw new Error("theme.json illisible");
  const id = str(raw.id, 40);
  if (!ID_RE.test(id)) throw new Error("Identifiant invalide (minuscules, chiffres et tirets, 2 à 40 caractères)");
  const name = str(raw.name, 40);
  if (!name) throw new Error("Nom manquant");
  const licenseUrl = str(raw.licenseUrl, 200);
  const m = {
    id,
    name,
    version: str(raw.version, 20) || "0.0.0",
    author: str(raw.author, 60),
    license: str(raw.license, 60),
    licenseUrl: /^https?:\/\/[^\s"'<>]+$/i.test(licenseUrl) ? licenseUrl : "",
    description: str(raw.description, 300),
    icon: str(raw.icon, 8) || "🎨",
    preview: null,
    modes: [],
    styles: { all: [], home: [], panel: [], plugins: [] },
    templates: {},
    script: null,
  };
  for (const mode of Array.isArray(raw.modes) ? raw.modes : MODES) {
    if (MODES.includes(mode) && !m.modes.includes(mode)) m.modes.push(mode);
  }
  if (!m.modes.length) throw new Error("« modes » doit contenir \"dark\" et/ou \"light\"");
  if (raw.preview != null) m.preview = themeFile(dir, raw.preview, [...IMAGE_EXT], "Aperçu");
  const styles = raw.styles && typeof raw.styles === "object" ? raw.styles : {};
  for (const [target, list] of Object.entries(styles)) {
    if (!STYLE_TARGETS.includes(target)) throw new Error("styles : cible inconnue « " + target + " » (all, home, panel, plugins)");
    for (const file of [].concat(list).slice(0, 20)) m.styles[target].push(themeFile(dir, file, [".css"], "Style"));
  }
  const templates = raw.templates && typeof raw.templates === "object" ? raw.templates : {};
  for (const [slot, file] of Object.entries(templates)) {
    if (!SLOTS[slot]) throw new Error("templates : emplacement inconnu « " + slot + " » (" + Object.keys(SLOTS).join(", ") + ")");
    m.templates[slot] = themeFile(dir, file, [".html"], "Gabarit");
  }
  if (raw.script != null) m.script = themeFile(dir, raw.script, [".js"], "Script");
  return m;
}

// Ce que contient un thème, affiché avant de l'installer ou de l'activer.
function describeContents(m) {
  const out = [];
  const css = STYLE_TARGETS.flatMap((t) => m.styles[t]).length;
  if (css) out.push({ icon: "🎨", text: "Styles CSS : " + [m.styles.all.length && "partout", m.styles.home.length && "accueil",
    m.styles.panel.length && "panel", m.styles.plugins.length && "onglets des plugins"].filter(Boolean).join(", ") });
  const slots = Object.keys(m.templates);
  if (slots.length) out.push({ icon: "🧱", text: "Gabarits HTML (nettoyés, sans script) : " + slots.map((s) => SLOTS[s].label.toLowerCase()).join(", ") });
  if (m.script) out.push({ icon: "✨", text: "Script de style, isolé : sans réseau ni accès à tes données, il ne peut que changer des couleurs et des classes" });
  out.push({ icon: "🌗", text: m.modes.length === 2 ? "Modes clair et sombre" : m.modes[0] === "dark" ? "Mode sombre uniquement" : "Mode clair uniquement" });
  if (!css && !slots.length && !m.script) out.push({ icon: "ℹ️", text: "Ce thème ne contient aucun style" });
  return out;
}

function createThemeManager(deps) {
  const { rootDir, dataDir, log, readJson, writeJson, onChanged } = deps;
  const THEMES_DIR = path.join(rootDir, "themes");
  // Copies des thèmes officiels livrées avec Hark! : réinstallables après une désinstallation.
  const BUNDLED_DIR = path.join(rootDir, "server", "themes-officiels");
  const STATE_FILE = path.join(dataDir, "appearance.json");
  fs.mkdirSync(THEMES_DIR, { recursive: true });

  let state = readJson(STATE_FILE, {});
  if (!SETTING_MODES.includes(state.mode)) state.mode = "auto";
  if (typeof state.theme !== "string") state.theme = null;
  const saveState = () => writeJson(STATE_FILE, state);

  const themes = new Map(); // id -> { id, dir, manifest, error }
  const pendingInstalls = new Map(); // jeton -> { manifest, tmpDir, update }
  let stamp = Date.now(); // change à chaque modification : les pages savent qu'il faut se recharger

  function scan() {
    for (const f of fs.readdirSync(THEMES_DIR)) {
      if (f.startsWith(".install-")) fs.rmSync(path.join(THEMES_DIR, f), { recursive: true, force: true });
    }
    themes.clear();
    for (const entry of fs.readdirSync(THEMES_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const dir = path.join(THEMES_DIR, entry.name);
      let manifest = null;
      let error = null;
      try {
        manifest = validateManifest(readJson(path.join(dir, "theme.json"), null), dir);
        if (manifest.id !== entry.name) throw new Error(`Le dossier doit s'appeler « ${manifest.id} » (identifiant du thème)`);
      } catch (err) {
        error = err.message;
        manifest = null;
      }
      themes.set(entry.name, { id: entry.name, dir, manifest, error });
    }
    // Le thème actif a disparu ou est devenu invalide : retour au thème par défaut.
    if (state.theme && !themes.get(state.theme)?.manifest) {
      log(`Thème « ${state.theme} » introuvable ou invalide : thème par défaut utilisé.`);
      state.theme = null;
      saveState();
    }
    stamp = Date.now();
  }

  const active = () => (state.theme ? themes.get(state.theme) : null);

  function summary(t) {
    const m = t.manifest;
    if (!m) return { id: t.id, name: t.id, error: t.error, active: false, invalid: true };
    return {
      id: m.id, name: m.name, version: m.version, author: m.author, license: m.license, licenseUrl: m.licenseUrl,
      description: m.description, icon: m.icon, modes: m.modes, hasScript: !!m.script,
      preview: m.preview ? "/api/themes/preview?id=" + encodeURIComponent(m.id) : null,
      licenseFile: t.dir && LICENSE_FILES.some((f) => fs.existsSync(path.join(t.dir, f))),
      contents: describeContents(m),
      active: state.theme === m.id,
      error: null,
    };
  }

  function list() {
    return {
      mode: state.mode,
      active: state.theme,
      themesDir: THEMES_DIR,
      themes: [...themes.values()].map(summary).sort((a, b) => a.name.localeCompare(b.name, "fr")),
      bundled: bundled(),
    };
  }

  // Réglages d'apparence lisibles par toutes les pages (aucune donnée personnelle).
  function appearance() {
    const t = active();
    return {
      mode: state.mode,
      theme: t ? { id: t.manifest.id, version: t.manifest.version, modes: t.manifest.modes, hasScript: !!t.manifest.script } : null,
      modes: t ? t.manifest.modes : MODES,
      stamp,
    };
  }

  // themeChanged : le thème lui-même a changé (les pages ouvertes se rechargent) ; sinon seul le mode a changé.
  function changed(themeChanged = true) {
    if (themeChanged) stamp = Date.now();
    onChanged(appearance());
  }

  function activate(id) {
    if (id === null || id === "") {
      state.theme = null;
    } else {
      const t = themes.get(String(id));
      if (!t?.manifest) throw new Error("Thème introuvable ou invalide : " + id);
      state.theme = t.manifest.id;
    }
    saveState();
    log(state.theme ? `Thème activé : ${active().manifest.name}.` : "Thème par défaut activé.");
    changed();
  }

  function setMode(mode) {
    if (!SETTING_MODES.includes(mode)) throw new Error("Mode inconnu : " + mode);
    state.mode = mode;
    saveState();
    changed(false);
  }

  function uninstall(id) {
    const t = themes.get(String(id));
    if (!t) throw new Error("Thème introuvable : " + id);
    fs.rmSync(t.dir, { recursive: true, force: true });
    if (state.theme === t.id) state.theme = null;
    saveState();
    log(`Thème désinstallé : ${t.manifest?.name || t.id}.`);
    scan();
    changed();
  }

  // --- Installation : .zip envoyé depuis l'accueil, ou thème officiel livré avec Hark! ---------

  function prepareInstall(buf) {
    return prepareEntries(readZip(buf));
  }

  function prepareBundled(id) {
    if (!ID_RE.test(String(id))) throw new Error("Thème introuvable : " + id);
    const dir = path.join(BUNDLED_DIR, id);
    if (!fs.existsSync(path.join(dir, "theme.json"))) throw new Error("Thème introuvable : " + id);
    const entries = [];
    const walk = (sub) => {
      for (const e of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
        const rel = sub ? sub + "/" + e.name : e.name;
        if (e.isDirectory()) walk(rel);
        else if (e.isFile()) entries.push({ name: rel, data: fs.readFileSync(path.join(dir, rel)) });
      }
    };
    walk("");
    return prepareEntries(entries);
  }

  function bundled() {
    if (!fs.existsSync(BUNDLED_DIR)) return [];
    const out = [];
    for (const e of fs.readdirSync(BUNDLED_DIR, { withFileTypes: true })) {
      if (!e.isDirectory() || themes.has(e.name)) continue;
      try {
        const m = validateManifest(readJson(path.join(BUNDLED_DIR, e.name, "theme.json"), null), path.join(BUNDLED_DIR, e.name));
        if (m.id === e.name) out.push({ id: m.id, name: m.name, icon: m.icon, description: m.description });
      } catch {}
    }
    return out;
  }

  function prepareEntries(entries) {
    // theme.json à la racine, ou dans un unique dossier principal.
    let prefix = "";
    if (!entries.some((e) => e.name === "theme.json")) {
      const tops = new Set(entries.map((e) => e.name.split("/")[0]));
      if (tops.size === 1 && entries.some((e) => e.name === [...tops][0] + "/theme.json")) prefix = [...tops][0] + "/";
      else throw new Error("theme.json introuvable dans l'archive");
    }
    const token = crypto.randomBytes(12).toString("hex");
    const tmpDir = path.join(THEMES_DIR, ".install-" + token);
    try {
      for (const e of entries) {
        if (!e.name.startsWith(prefix)) continue;
        const rel = e.name.slice(prefix.length);
        if (!rel || rel.endsWith("/")) continue;
        if (!FILE_RE.test(rel) || rel.split("/").includes("..")) throw new Error("Chemin refusé : " + e.name);
        if (!isAllowedFile(rel)) throw new Error("Type de fichier refusé dans un thème : " + rel);
        const file = path.resolve(tmpDir, rel);
        if (!file.startsWith(tmpDir + path.sep)) throw new Error("Chemin refusé : " + e.name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, e.data);
      }
      const manifest = validateManifest(readJson(path.join(tmpDir, "theme.json"), null), tmpDir);
      const update = themes.has(manifest.id);
      pendingInstalls.set(token, { manifest, tmpDir, update });
      setTimeout(() => cancelInstall(token), 15 * 60 * 1000).unref();
      const preview = summary({ id: manifest.id, dir: tmpDir, manifest });
      preview.preview = null; // l'aperçu n'est servi qu'une fois le thème installé
      return { token, update, theme: preview };
    } catch (err) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      throw err;
    }
  }

  function confirmInstall(token, activateNow) {
    const inst = pendingInstalls.get(String(token));
    if (!inst) throw new Error("Installation expirée : renvoie le fichier .zip");
    pendingInstalls.delete(token);
    const target = path.join(THEMES_DIR, inst.manifest.id);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(inst.tmpDir, target);
    log(`Thème ${inst.update ? "mis à jour" : "installé"} : ${inst.manifest.name} ${inst.manifest.version}.`);
    scan();
    if (activateNow) activate(inst.manifest.id);
    else changed();
  }

  function cancelInstall(token) {
    const inst = pendingInstalls.get(String(token));
    if (!inst) return;
    pendingInstalls.delete(token);
    fs.rmSync(inst.tmpDir, { recursive: true, force: true });
  }

  // --- Ce que reçoit le navigateur --------------------------------------------------------

  // Feuille de style du thème actif pour une page : styles « all » puis ceux de la page.
  function stylesheet(target) {
    const t = active();
    if (!t || !STYLE_TARGETS.includes(target) || target === "all") return "";
    const files = [...t.manifest.styles.all, ...t.manifest.styles[target]];
    return files.map((f) => {
      try {
        return `/* ${t.manifest.id} : ${f} */\n` + fs.readFileSync(path.join(t.dir, f), "utf8");
      } catch {
        return "";
      }
    }).join("\n");
  }

  // Fichier du thème actif servi sous /theme/<chemin> : images, polices, CSS, et son script (iframe isolée).
  function file(rel) {
    const t = active();
    if (!t || !FILE_RE.test(rel) || rel.split("/").includes("..")) return null;
    const ext = path.posix.extname(rel).toLowerCase();
    const type = SERVED_TYPES[ext] || (rel === t.manifest.script ? "application/javascript" : null);
    if (!type) return null;
    const full = path.join(t.dir, rel);
    if (!full.startsWith(t.dir + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
    return { type, data: fs.readFileSync(full) };
  }

  function previewImage(id) {
    const t = themes.get(String(id));
    if (!t?.manifest?.preview) return null;
    const ext = path.posix.extname(t.manifest.preview).toLowerCase();
    return { type: SERVED_TYPES[ext], data: fs.readFileSync(path.join(t.dir, t.manifest.preview)) };
  }

  function licenseText(id) {
    const t = themes.get(String(id));
    if (!t) return null;
    for (const f of LICENSE_FILES) {
      const full = path.join(t.dir, f);
      if (fs.existsSync(full)) return fs.readFileSync(full, "utf8").slice(0, 100000);
    }
    return null;
  }

  // Emplacement HTML : gabarit du thème actif (nettoyé), sinon celui du cœur. Les {{blocs}} du cœur
  // (déjà sûrs) sont placés où le gabarit les demande ; un bloc obligatoire oublié est ajouté à la fin.
  function slot(name, parts, fallback) {
    const def = SLOTS[name];
    const t = active();
    let tpl = fallback;
    let themed = false;
    if (t && t.manifest.templates[name]) {
      try {
        tpl = sanitizeHtml(fs.readFileSync(path.join(t.dir, t.manifest.templates[name]), "utf8"), { srcPrefix: "/theme/" });
        themed = true;
      } catch (err) {
        log(`Thème ${t.manifest.id} : gabarit ${name} illisible (${err.message}).`);
      }
    }
    const used = new Set();
    let html = tpl.replace(/\{\{\s*([a-z][\w-]*)\s*\}\}/gi, (m, key) => {
      if (!Object.hasOwn(parts, key) || used.has(key)) return "";
      used.add(key);
      return parts[key];
    });
    for (const key of def.required) if (!used.has(key) && parts[key]) html += parts[key];
    return themed ? `<div class="theme-slot" data-slot="${name}">${html}</div>` : html;
  }

  scan();

  return {
    THEMES_DIR, SLOTS, list, scan, appearance, activate, setMode, uninstall,
    prepareInstall, prepareBundled, confirmInstall, cancelInstall,
    stylesheet, file, previewImage, licenseText, slot,
    activeScript: () => active()?.manifest.script || null,
  };
}

module.exports = { createThemeManager, validateManifest, SLOTS };
