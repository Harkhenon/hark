// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Gestion des plugins : découverte dans plugins/, validation de plugin.json, approbation des
// autorisations, lancement de chaque plugin dans un processus isolé (core/plugin-host.js),
// activation / désactivation, installation depuis un .zip et désinstallation.
//
// Un plugin ne peut jamais modifier le cœur : il ne voit ni les fichiers de server/, ni les
// jetons Twitch, ni les autres plugins. Il passe par les messages traités ici, qui vérifient
// les autorisations déclarées dans son plugin.json et acceptées par l'utilisateur.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { fork, spawn } = require("child_process");
const { readZip } = require("./zip");

const HOST_FILE = path.join(__dirname, "plugin-host.js");
// package.json de Hark! (« type: commonjs ») : Deno le lit pour charger les plugins en CommonJS.
const PACKAGE_FILE = path.join(__dirname, "..", "..", "package.json");
const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const HELIX_RE = /^(GET|POST|PATCH|PUT|DELETE) (\/[a-z0-9_/]+)$/;
const OUTPUT_RE = /^[\w.-]{1,60}\.txt$/;
const HOST_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
const CPU_COUNT = Math.max(1, require("os").cpus().length);
// Pilotage d'OBS qu'un plugin peut demander (permission « obs »), et leur description pour l'utilisateur.
const OBS_PERMS = {
  watch: "savoir quelle scène est affichée",
  scene: "changer de scène",
  source: "afficher ou cacher des sources",
  audio: "couper ou rétablir le son des sources audio",
};

// Événements Twitch (EventSub) qu'un plugin peut demander, et comment s'y abonner.
const EVENT_TYPES = {
  "channel.follow": { label: "les nouveaux follows", version: "2", condition: (id) => ({ broadcaster_user_id: id, moderator_user_id: id }) },
  "channel.subscribe": { label: "les nouveaux abonnements", version: "1" },
  "channel.subscription.message": { label: "les réabonnements (avec leur message)", version: "1" },
  "channel.subscription.gift": { label: "les subs offerts", version: "1" },
  "channel.cheer": { label: "les bits (cheers)", version: "1" },
  "channel.raid": { label: "les raids reçus", version: "1", condition: (id) => ({ to_broadcaster_user_id: id }) },
  "channel.channel_points_custom_reward_redemption.add": { label: "les récompenses de points de chaîne", version: "1" },
  "channel.chat.message": { label: "les messages du chat", version: "1", condition: (id) => ({ broadcaster_user_id: id, user_id: id }) },
  "stream.online": { label: "le début du live", version: "1" },
  "stream.offline": { label: "la fin du live", version: "1" },
  "channel.update": { label: "les changements de titre, de catégorie et de tags de la chaîne", version: "2" },
};

const STATIC_TYPES = {
  ".html": "text/html", ".css": "text/css", ".js": "application/javascript", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".webm": "video/webm", ".mp4": "video/mp4",
};

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const CATEGORIES = ["ecran", "chat", "interaction", "musique", "dons", "autre"];

// Vérifie plugin.json. Renvoie le manifeste nettoyé, ou lance une erreur lisible.
function validateManifest(raw, dir) {
  if (!raw || typeof raw !== "object") throw new Error("plugin.json illisible");
  const id = str(raw.id, 40);
  if (!ID_RE.test(id)) throw new Error("Identifiant invalide (minuscules, chiffres et tirets, 2 à 40 caractères)");
  const name = str(raw.name, 40);
  if (!name) throw new Error("Nom manquant");
  const m = {
    id,
    name,
    version: str(raw.version, 20) || "0.0.0",
    author: str(raw.author, 60),
    license: str(raw.license, 60),
    licenseUrl: /^https?:\/\/[^\s"'<>]+$/i.test(str(raw.licenseUrl, 200)) ? str(raw.licenseUrl, 200) : "",
    description: str(raw.description, 300),
    icon: str(raw.icon, 8) || "🧩",
    // Rayon de la page « Mes outils » (filtres) : une valeur connue, sinon « autre ».
    category: CATEGORIES.includes(raw.category) ? raw.category : "autre",
    main: null,
    permissions: { events: [], helix: [], chat: [], output: [], media: false },
    panel: [],
    sources: [],
    homePanel: null,
    settings: raw.settings && typeof raw.settings === "object" && !Array.isArray(raw.settings) ? raw.settings : {},
    shared: [],
  };
  // Réglages communs à toutes les versions d'affichage (comportement du plugin, données) : clés de « settings ».
  for (const k of Array.isArray(raw.sharedSettings) ? raw.sharedSettings : []) {
    if (typeof k === "string" && Object.prototype.hasOwnProperty.call(m.settings, k) && !m.shared.includes(k)) m.shared.push(k);
  }
  if (raw.main != null) {
    const main = str(raw.main, 200);
    const file = path.resolve(dir, main);
    if (!main.endsWith(".js") || !file.startsWith(path.resolve(dir) + path.sep)) throw new Error("« main » doit être un fichier .js du plugin");
    m.main = path.relative(dir, file);
  }
  const p = raw.permissions || {};
  for (const e of Array.isArray(p.events) ? p.events : []) {
    if (!EVENT_TYPES[e]) throw new Error("Événement Twitch inconnu : " + e);
    if (!m.permissions.events.includes(e)) m.permissions.events.push(e);
  }
  for (const h of Array.isArray(p.helix) ? p.helix : []) {
    const match = HELIX_RE.exec(String(h));
    if (!match || match[2].startsWith("/eventsub")) throw new Error("Route de l'API Twitch refusée : " + h);
    m.permissions.helix.push(match[1] + " " + match[2]);
  }
  for (const c of Array.isArray(p.chat) ? p.chat : []) {
    if (c !== "send") throw new Error("Autorisation de chat inconnue : " + c);
    m.permissions.chat = ["send"];
  }
  for (const o of Array.isArray(p.output) ? p.output : []) {
    if (!OUTPUT_RE.test(o)) throw new Error("Fichier output refusé : " + o);
    m.permissions.output.push(o);
  }
  m.permissions.media = p.media === true;
  // Sites Internet que le code du plugin peut contacter, en HTTPS (port 443) uniquement.
  // Ajouté seulement s'il est déclaré : l'accord déjà donné aux plugins sans réseau reste valable.
  const network = [];
  for (const h of Array.isArray(p.network) ? p.network.slice(0, 10) : []) {
    const host = String(h).trim().toLowerCase();
    if (!HOST_RE.test(host) || /^[\d.]+$/.test(host) || host === "localhost" || host.endsWith(".localhost")) {
      throw new Error("Site refusé dans « network » (nom de domaine attendu, sans adresse locale ni IP) : " + h);
    }
    if (!network.includes(host)) network.push(host);
  }
  if (network.length) m.permissions.network = network;
  // Pilotage d'OBS, ajouté seulement s'il est déclaré (même raison que « network »).
  const obsPerms = [];
  for (const o of Array.isArray(p.obs) ? p.obs : []) {
    if (!OBS_PERMS[o]) throw new Error("Permission OBS inconnue : " + o + " (watch, scene, source ou audio)");
    if (!obsPerms.includes(o)) obsPerms.push(o);
  }
  if (obsPerms.length) m.permissions.obs = obsPerms;
  const page = (v) => {
    const s = str(v, 200);
    const file = path.resolve(dir, "public", s);
    if (!s || !file.startsWith(path.resolve(dir, "public") + path.sep)) throw new Error("Page invalide : " + v);
    return path.relative(path.join(dir, "public"), file).split(path.sep).join("/");
  };
  for (const t of Array.isArray(raw.panel) ? raw.panel.slice(0, 6) : []) {
    m.panel.push({ id: str(t.id, 30) || "reglages", label: str(t.label, 30) || name, page: page(t.page) });
  }
  // Boîte dépliable sur l'accueil, qui affiche une page du plugin (réglages rapides, à portée de main).
  if (raw.homePanel && typeof raw.homePanel === "object") {
    m.homePanel = {
      title: str(raw.homePanel.title, 40) || name,
      icon: str(raw.homePanel.icon, 8) || m.icon,
      page: page(raw.homePanel.page),
      height: Math.min(1200, Math.max(80, Number(raw.homePanel.height) || 300)),
    };
  }
  for (const s of Array.isArray(raw.sources) ? raw.sources.slice(0, 12) : []) {
    m.sources.push({
      label: str(s.label, 40) || name,
      description: str(s.description, 160),
      icon: str(s.icon, 8) || m.icon,
      page: page(s.page),
      width: Number(s.width) || 800,
      height: Number(s.height) || 600,
    });
  }
  return m;
}

// Empreinte de ce qui demande l'accord de l'utilisateur : si elle change (mise à jour du
// plugin qui réclame plus de droits), le plugin attend une nouvelle approbation.
const fingerprint = (m) => crypto.createHash("sha1").update(JSON.stringify({ main: !!m.main, permissions: m.permissions })).digest("hex");

// Autorisations en clair, pour l'accueil et la fenêtre d'installation.
function describePermissions(m) {
  const out = [];
  if (m.main) {
    const offline = typeof Deno !== "undefined" && !m.permissions.network;
    out.push({ icon: "⚙️", text: "Exécute du code, isolé : il ne peut écrire que dans son propre dossier de données" + (offline ? ", sans accès à Internet" : "") });
  }
  if (m.permissions.events.length) out.push({ icon: "📡", text: "Reçoit " + m.permissions.events.map((e) => EVENT_TYPES[e].label).join(", ") });
  if (m.permissions.chat.includes("send")) out.push({ icon: "💬", text: "Écrit dans le chat avec ton compte Twitch (ou ton compte bot)", warn: true });
  for (const h of m.permissions.helix) out.push({ icon: "🔌", text: "API Twitch : " + h, warn: !h.startsWith("GET ") });
  if (m.permissions.output.length) out.push({ icon: "📄", text: "Écrit dans output/ : " + m.permissions.output.join(", ") });
  if (m.permissions.media) out.push({ icon: "🖼️", text: "Enregistre des images et des sons que tu choisis" });
  if (m.permissions.obs) {
    // « watch » ne fait que lire la scène affichée : pas d'avertissement pour lui seul.
    const drive = m.permissions.obs.filter((o) => o !== "watch");
    if (drive.length) out.push({ icon: "🎬", text: "Pilote OBS, si tu l'autorises dans « Connexion OBS » : " + drive.map((o) => OBS_PERMS[o]).join(", "), warn: true });
    else out.push({ icon: "🎬", text: "Sait quelle scène d'OBS est affichée" });
  }
  if (m.permissions.network) out.push({ icon: "🌐", text: "Contacte ces sites Internet (HTTPS) : " + m.permissions.network.join(", "), warn: true });
  if (!out.length) out.push({ icon: "✅", text: "Aucune autorisation particulière (pages seulement)" });
  return out;
}

// Plugins officiels renommés (ancien identifiant -> nouveau). Les anciennes adresses restent valables.
const RENAMED_PLUGINS = { "dernier-follow-sub": "badges-twitch" };
// Réglages à adapter lors d'un renommage (clés devenues communes, etc.).
const RENAMED_SETTINGS = {
  "badges-twitch"(s) {
    if (s.followerLabelPosition && !s.labelPosition) s.labelPosition = s.followerLabelPosition;
    delete s.followerLabelPosition;
    delete s.subscriberLabelPosition;
    return s;
  },
};

function createPluginManager(deps) {
  const { rootDir, dataDir, outputDir, port, log, sanitizeSettings } = deps;
  const PLUGINS_DIR = path.join(rootDir, "plugins");
  // Copies des plugins officiels livrées avec Hark! : réinstallables depuis l'accueil après une désinstallation.
  const BUNDLED_DIR = path.join(rootDir, "server", "plugins-officiels");
  const DATA_ROOT = path.join(dataDir, "plugins");
  const STATE_FILE = path.join(dataDir, "plugins.json");
  fs.mkdirSync(PLUGINS_DIR, { recursive: true });
  fs.mkdirSync(DATA_ROOT, { recursive: true });

  // Tout premier lancement : les plugins fournis avec l'archive sont acceptés d'office (une seule fois).
  // Seulement s'ils sont identiques à leur copie officielle (server/plugins-officiels) : un plugin ajouté à la main
  // avant le premier lancement attend l'accord de l'utilisateur. Sans copies officielles (dépôt de développement),
  // tous les plugins présents sont acceptés.
  let autoApprove = !fs.existsSync(STATE_FILE);
  function isOfficial(id, manifest) {
    if (!fs.existsSync(BUNDLED_DIR)) return true;
    try {
      const dir = path.join(BUNDLED_DIR, id);
      return fingerprint(validateManifest(deps.readJson(path.join(dir, "plugin.json"), null), dir)) === fingerprint(manifest);
    } catch { return false; }
  }
  let state = deps.readJson(STATE_FILE, { plugins: {} });
  if (!state.plugins) state.plugins = {};
  const saveState = () => deps.writeJson(STATE_FILE, state);
  renameOfficialPlugins();
  refreshOfficialCopies();
  const APP_VERSION = String(deps.readJson(path.join(rootDir, "package.json"), {})?.version || "");
  const buildOf = (dir) => { try { return APP_VERSION + "-" + folderDigest(dir).slice(0, 16); } catch { return APP_VERSION; } };

  // Empreinte d'un dossier (chemins et contenus de tous ses fichiers).
  function folderDigest(dir) {
    const h = crypto.createHash("sha256");
    const walk = (sub) => {
      const list = fs.readdirSync(path.join(dir, sub), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
      for (const e of list) {
        const rel = sub ? sub + "/" + e.name : e.name;
        if (e.isDirectory()) walk(rel);
        else if (e.isFile()) h.update(rel + "\0").update(crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, rel))).digest("hex") + "\0");
      }
    };
    walk("");
    return h.digest("hex");
  }

  // Plugins officiels installés depuis l'accueil (copies de server/plugins-officiels dans plugins/) : la mise à jour
  // de Hark! ne remplace que la copie de référence. Au lancement, une copie installée encore identique à la
  // version officielle d'avant est remplacée par la nouvelle ; une copie modifiée à la main est laissée telle quelle.
  // Installations d'avant ce suivi (aucune empreinte retenue) : remplacées une fois, l'ancienne copie étant gardée
  // dans <données>/plugins-anciens/.
  function refreshOfficialCopies() {
    if (!fs.existsSync(BUNDLED_DIR)) return;
    let changed = false;
    for (const e of fs.readdirSync(BUNDLED_DIR, { withFileTypes: true })) {
      const id = e.name;
      const src = path.join(BUNDLED_DIR, id);
      const dest = path.join(PLUGINS_DIR, id);
      if (!e.isDirectory() || !ID_RE.test(id) || !fs.existsSync(path.join(src, "plugin.json")) || !fs.existsSync(dest)) continue;
      try {
        const official = folderDigest(src);
        const current = folderDigest(dest);
        const st = state.plugins[id];
        if (!st) continue; // pas encore vu par Hark! : le parcours normal (accord, etc.) s'en charge
        if (current === official) {
          if (st.official !== official) { st.official = official; changed = true; }
          continue;
        }
        if (st.official && st.official !== current) {
          if (st.kept !== current) { log(`Plugin ${id} modifié à la main : pas mis à jour avec Hark!.`); st.kept = current; changed = true; }
          continue;
        }
        if (!st.official) {
          const backup = path.join(dataDir, "plugins-anciens", id + "-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-"));
          fs.mkdirSync(path.dirname(backup), { recursive: true });
          fs.cpSync(dest, backup, { recursive: true });
        }
        const tmp = path.join(PLUGINS_DIR, ".install-" + id);
        fs.rmSync(tmp, { recursive: true, force: true });
        fs.cpSync(src, tmp, { recursive: true });
        fs.rmSync(dest, { recursive: true, force: true });
        fs.renameSync(tmp, dest);
        st.official = official;
        delete st.kept;
        changed = true;
        log(`Plugin ${id} mis à jour avec Hark!.`);
      } catch (err) {
        log(`Mise à jour du plugin ${id} en échec :`, err.message);
      }
    }
    if (changed) saveState();
  }

  // Plugins officiels renommés : données, réglages et état suivent le nouvel identifiant, et
  // l'ancien dossier est retiré dès que le nouveau est là (mise à jour de Hark! par-dessus l'ancienne).
  function renameOfficialPlugins() {
    let changed = false;
    for (const [oldId, newId] of Object.entries(RENAMED_PLUGINS)) {
      if (!fs.existsSync(path.join(PLUGINS_DIR, newId))) continue;
      try {
        for (const base of [PLUGINS_DIR, BUNDLED_DIR]) {
          const oldDir = path.join(base, oldId);
          if (fs.existsSync(oldDir) && fs.existsSync(path.join(base, newId))) fs.rmSync(oldDir, { recursive: true, force: true });
        }
        const oldData = path.join(DATA_ROOT, oldId);
        const newData = path.join(DATA_ROOT, newId);
        if (fs.existsSync(oldData) && !fs.existsSync(newData)) {
          fs.renameSync(oldData, newData);
          const migrateSettings = RENAMED_SETTINGS[newId];
          const file = path.join(newData, "settings.json");
          if (migrateSettings && fs.existsSync(file)) deps.writeJson(file, migrateSettings(deps.readJson(file, {})));
          log(`Plugin ${oldId} renommé en ${newId} : réglages et données conservés.`);
        }
        if (state.plugins[oldId]) {
          // Ses permissions ont changé : l'ancien accord ne correspond plus, il faudra l'accepter à nouveau.
          if (!state.plugins[newId]) state.plugins[newId] = state.plugins[oldId];
          delete state.plugins[oldId];
          changed = true;
        }
      } catch (err) {
        log(`Renommage du plugin ${oldId} en ${newId} en échec :`, err.message);
      }
    }
    if (changed) saveState();
  }

  const plugins = new Map(); // id -> { manifest, dir, dataDir, status, error, child, rss, ... }
  const sseClients = new Map(); // id -> Set(res)
  const pendingInstalls = new Map(); // jeton -> { id, manifest, tmpDir, update }
  let broadcaster = null;

  const dataDirOf = (id) => path.join(DATA_ROOT, id);
  // Chaque plugin a sa propre origine pour le navigateur (http://<id>.localhost:port) : ses pages
  // ne peuvent agir ni sur le cœur (http://localhost) ni sur les autres plugins.
  const originOf = (id) => `http://${id}.localhost:${port}`;
  const settingsFile = (id) => path.join(dataDirOf(id), "settings.json");

  function loadSettings(p) {
    return sanitizeSettings(deps.readJson(settingsFile(p.manifest.id), {}), p.manifest.settings);
  }

  // --- Versions d'affichage ---------------------------------------------------------------
  // Une version garde seulement les réglages qui diffèrent de la Principale (settings.json) et hérite du reste.
  // Une page l'affiche avec ?v=<id> ; l'identifiant vient du nom à la création et ne change plus.
  const versionsFile = (id) => path.join(dataDirOf(id), "versions.json");
  const VERSION_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
  const MAX_VERSIONS = 30;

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
  function loadVersions(p) {
    const raw = deps.readJson(versionsFile(p.manifest.id), []);
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.versions) ? raw.versions : [];
    const seen = new Set(), scenes = new Set();
    p.versions = list.map((v) => sanitizeVersion(p, v)).filter((v) => v && !seen.has(v.id) && seen.add(v.id)).slice(0, MAX_VERSIONS);
    // Une scène ne mène qu'à une version (la première qui la cite).
    for (const v of p.versions) v.scenes = v.scenes.filter((s) => !scenes.has(s) && scenes.add(s));
    p.follow = !Array.isArray(raw) && raw?.follow === true;
  }

  function saveVersions(p) {
    fs.mkdirSync(dataDirOf(p.id), { recursive: true });
    deps.writeJson(versionsFile(p.id), { follow: p.follow, versions: p.versions });
    broadcastTo(p.id, "versions", versionsMap(p));
  }

  // Version selon la scène d'OBS (si « Changer de version selon la scène » est activé) : pour les pages sans ?v=.
  function autoVersion(p) {
    if (!p.follow) return null;
    const scene = deps.obs?.status?.().scene;
    return (scene && p.versions.find((v) => v.scenes.includes(scene))?.id) || null;
  }

  // Ce que reçoivent les pages : { versions: { id: overrides }, auto } (la Principale n'y est pas ; auto : version
  // de la scène en cours pour les pages sans ?v=, null sinon).
  // build : empreinte de Hark! et des fichiers du plugin. Une page (source OBS) qui la voit changer en se reconnectant
  // se recharge : après une mise à jour, elle prend les nouveaux fichiers sans rafraîchir la source à la main.
  const versionsMap = (p) => ({ versions: Object.fromEntries(p.versions.map((v) => [v.id, v.overrides])), auto: autoVersion(p), build: p.build });
  const settingsFor = (p, vid) => {
    if (vid === "auto") vid = autoVersion(p);
    const v = vid && p.versions.find((x) => x.id === vid);
    return v ? { ...p.settings, ...v.overrides } : p.settings;
  };

  // Scène d'OBS changée : les plugins qui suivent la scène préviennent leurs pages.
  let lastScene = null;
  // Clic sur un bouton « Actions rapides » d'un plugin (accueil).
  function quickAction(id, actionId) {
    const p = plugins.get(String(id));
    if (!p || !p.child || p.status !== "active") throw new Error("Outil inactif.");
    if (!(p.quick || []).some((a) => a.id === actionId)) throw new Error("Action inconnue.");
    p.child.send({ type: "home-action", id: actionId });
  }

  function sceneChanged(scene) {
    if (scene === lastScene) return;
    lastScene = scene;
    for (const p of plugins.values()) {
      if (p.follow && p.versions.some((v) => v.scenes.length)) broadcastTo(p.id, "versions", versionsMap(p));
      // Plugins qui ont une permission « obs » : événement obs:scene.
      if (p.child && p.manifest.permissions.obs) try { p.child.send({ type: "obs-scene", scene }); } catch {}
    }
  }

  // Réglages « selon la scène » (depuis le cœur : accueil et panel) : scènes d'une version, interrupteur du plugin.
  function setVersionScenes(id, { version, scenes, follow }) {
    const p = plugins.get(id);
    if (!p) throw new Error("Plugin introuvable");
    if (typeof follow === "boolean") p.follow = follow;
    if (version != null) {
      const v = p.versions.find((x) => x.id === version);
      if (!v) throw new Error("Version introuvable");
      const list = [...new Set((Array.isArray(scenes) ? scenes : []).filter((s) => typeof s === "string" && s && s.length <= 200))].slice(0, 50);
      for (const other of p.versions) if (other !== v) other.scenes = other.scenes.filter((s) => !list.includes(s)); // une scène, une version
      v.scenes = list;
    }
    saveVersions(p);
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

  function versionAction(p, body) {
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
        saveVersions(p);
        return v;
      }
      case "rename": {
        if (!name) throw new Error("Nom manquant");
        const v = find();
        v.name = name;
        saveVersions(p);
        return v;
      }
      case "delete": {
        find();
        p.versions = p.versions.filter((x) => x.id !== b.id);
        saveVersions(p);
        return null;
      }
      case "save": {
        const v = find();
        v.overrides = sanitizeOverrides(p, b.overrides);
        saveVersions(p);
        return v;
      }
      default:
        throw new Error("Action inconnue");
    }
  }

  // --- Découverte -----------------------------------------------------------------------

  function readPluginDir(dir) {
    const raw = deps.readJson(path.join(dir, "plugin.json"), null);
    if (!raw) throw new Error("plugin.json absent ou illisible");
    const m = validateManifest(raw, dir);
    if (m.id !== path.basename(dir)) throw new Error(`Le dossier doit s'appeler « ${m.id} » (identifiant du plugin)`);
    if (m.main && !fs.existsSync(path.join(dir, m.main))) throw new Error("Fichier introuvable : " + m.main);
    return m;
  }

  function scan() {
    // Restes d'une installation interrompue.
    for (const f of fs.readdirSync(PLUGINS_DIR)) {
      if (f.startsWith(".install-")) fs.rmSync(path.join(PLUGINS_DIR, f), { recursive: true, force: true });
    }
    const found = new Set();
    for (const entry of fs.readdirSync(PLUGINS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const dir = path.join(PLUGINS_DIR, entry.name);
      found.add(entry.name);
      let manifest = null;
      let error = null;
      try {
        manifest = readPluginDir(dir);
      } catch (err) {
        error = err.message;
      }
      const id = entry.name;
      const existing = plugins.get(id);
      if (existing && existing.child && manifest && JSON.stringify(existing.manifest) === JSON.stringify(manifest)) continue; // inchangé
      if (existing) stop(id, "rescan");
      let st = state.plugins[id];
      if (!st && manifest) {
        const ok = autoApprove && isOfficial(id, manifest);
        st = state.plugins[id] = ok ? { enabled: true, approved: fingerprint(manifest) } : { enabled: false, approved: null };
        if (!ok) log(`Plugin trouvé : ${manifest.name} (${id}), en attente de ton accord sur l'accueil.`);
      }
      const p = {
        id,
        dir,
        build: buildOf(dir),
        manifest: manifest || { id, name: id, icon: "⚠️", version: "", author: "", description: "", permissions: { events: [], helix: [], chat: [], output: [], media: false }, panel: [], sources: [], settings: {} },
        status: "disabled",
        error,
        child: null,
        rss: 0,
        crashes: [],
        settings: {},
        versions: [],
        follow: false,
      };
      plugins.set(id, p);
      if (error) { p.status = "invalid"; continue; }
      fs.mkdirSync(dataDirOf(id), { recursive: true });
      p.settings = loadSettings(p);
      loadVersions(p);
      if (st.approved !== fingerprint(manifest)) p.status = "pending";
      else if (st.enabled) start(id);
    }
    for (const id of [...plugins.keys()]) {
      if (!found.has(id)) {
        stop(id, "removed");
        plugins.delete(id);
      }
    }
    autoApprove = false;
    saveState();
    deps.onPluginsChanged();
  }

  // --- Cycle de vie ---------------------------------------------------------------------

  // Lance l'hôte d'un plugin dans un processus séparé, avec le strict nécessaire :
  // lecture de son dossier et de son dossier de données, écriture dans ses données, rien d'autre.
  // Sous Deno : aucun réseau, aucun programme, aucune variable d'environnement, aucun module
  // téléchargé (distant ou npm), et jamais de question posée (--no-prompt : ce qui n'est pas autorisé est refusé).
  // Sous Node (ancien mode) : permissions de Node, qui ne savent pas couper le réseau.
  function launchHost(p, id) {
    const dataDir = dataDirOf(id);
    const env = { SystemRoot: process.env.SystemRoot || "", HARK_PLUGIN: id };
    const options = { cwd: dataDir, env, stdio: ["ignore", "pipe", "pipe", "ipc"], serialization: "json" };
    if (typeof Deno !== "undefined") {
      Object.assign(env, { NO_COLOR: "1", DENO_NO_UPDATE_CHECK: "1" });
      if (process.env.DENO_DIR) env.DENO_DIR = process.env.DENO_DIR;
      // Lancé depuis server/core, où le plugin ne peut rien écrire : il ne peut pas y glisser
      // de fichier de configuration Deno (deno.json) pour changer la façon dont il est chargé.
      options.cwd = path.dirname(HOST_FILE);
      return spawn(Deno.execPath(), [
        "run",
        "--no-prompt",
        "--no-remote",
        // Rien n'est téléchargé (paquets npm compris) : « --no-npm » désactiverait aussi le CommonJS.
        "--cached-only",
        "--allow-read=" + [HOST_FILE, PACKAGE_FILE, p.dir, dataDir].join(","),
        "--allow-write=" + dataDir,
        // Réseau : seulement les sites déclarés dans plugin.json, et seulement le port HTTPS. Même un
        // domaine qui pointerait vers cet ordinateur ne peut donc pas joindre le serveur de Hark!.
        ...(p.manifest.permissions.network ? ["--allow-net=" + p.manifest.permissions.network.map((h) => h + ":443").join(",")] : []),
        "--v8-flags=--max-old-space-size=256",
        HOST_FILE,
      ], options);
    }
    return fork(HOST_FILE, [], {
      ...options,
      execArgv: [
        "--permission",
        "--allow-fs-read=" + HOST_FILE,
        "--allow-fs-read=" + p.dir,
        "--allow-fs-read=" + dataDir,
        "--allow-fs-write=" + dataDir,
        "--max-old-space-size=256",
      ],
    });
  }

  function start(id) {
    const p = plugins.get(id);
    if (!p || p.child || p.status === "invalid") return;
    p.error = null;
    if (!p.manifest.main) { // plugin sans code : seulement des pages
      p.status = "active";
      return;
    }
    p.status = "starting";
    const child = launchHost(p, id);
    p.child = child;
    p.stopping = false;
    const prefix = `[${id}]`;
    const pipeLog = (stream) => stream.on("data", (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => log(prefix, l)));
    pipeLog(child.stdout);
    pipeLog(child.stderr);

    // Le code d'un plugin peut envoyer n'importe quel message : une erreur ici ne doit jamais toucher le cœur.
    child.on("message", (msg) => onChildMessage(p, child, msg).catch((err) => log(prefix, "message refusé :", err.message)));
    // Sans écouteur, une erreur du processus d'un plugin arrête tout Hark!. Deno en émet une quand le plugin s'arrête
    // pendant que le canal de messages se ferme des deux côtés à la fois (ERR_IPC_DISCONNECTED) : sans gravité.
    child.on("error", (err) => {
      if (err?.code !== "ERR_IPC_DISCONNECTED") log(prefix, "erreur du processus :", err?.message || String(err));
    });
    child.on("exit", (code) => {
      if (p.child !== child) return;
      p.child = null;
      p.rss = 0; p.cpu = 0; p.cpuAt = 0;
      p.home = [];
      for (const r of (p.httpPending || new Map()).values()) r.fail("Le plugin s'est arrêté");
      p.httpPending = new Map();
      if (p.stopping) return;
      // Plantage : relance, sauf s'il plante en boucle.
      const now = Date.now();
      p.crashes = p.crashes.filter((t) => now - t < 60000).concat(now);
      if (p.crashes.length >= 3) {
        p.status = "error";
        p.error = "Le plugin a planté plusieurs fois : il est arrêté. Réactive-le après correction.";
        log(prefix, "arrêté après plusieurs plantages.");
        deps.onPluginsChanged();
        return;
      }
      p.status = "starting";
      log(prefix, `s'est arrêté (code ${code}), relance dans 2 s.`);
      setTimeout(() => {
        if (!p.child && p.status === "starting" && state.plugins[id]?.enabled) start(id);
      }, 2000);
    });
    child.send({
      type: "init",
      ctx: { id, dir: p.dir, dataDir: dataDirOf(id), manifest: p.manifest, settings: p.settings, broadcaster },
    });
  }

  function stop(id, reason) {
    const p = plugins.get(id);
    if (!p) return;
    if (p.child) {
      p.stopping = true;
      const child = p.child;
      try { child.send({ type: "stop" }); } catch {}
      setTimeout(() => { try { child.kill(); } catch {} }, 3000).unref();
      p.child = null;
      p.rss = 0; p.cpu = 0; p.cpuAt = 0;
    }
    p.home = [];
    for (const res of sseClients.get(id) || []) res.end();
    sseClients.delete(id);
    if (reason !== "rescan") p.status = "disabled";
  }

  // --- Messages d'un plugin -------------------------------------------------------------

  async function onChildMessage(p, child, msg) {
    if (!msg || typeof msg !== "object" || p.child !== child) return;
    switch (msg.type) {
      case "ready":
        p.status = "active"; // les plantages de la dernière minute restent comptés
        log(`Plugin ${p.manifest.name} démarré.`);
        deps.onPluginsChanged();
        break;
      case "log":
        log(`[${p.id}]`, String(msg.text).slice(0, 2000));
        break;
      case "stats": {
        // Part du processeur : temps de calcul depuis le dernier relevé, rapporté au temps écoulé et aux cœurs.
        const now = Date.now(), cpu = Number(msg.cpu) || 0;
        if (p.cpuAt && cpu >= p.cpuTime && now > p.cpuAt) {
          p.cpu = Math.min(100, (cpu - p.cpuTime) / ((now - p.cpuAt) * 10) / CPU_COUNT);
        }
        p.cpuTime = cpu;
        p.cpuAt = now;
        p.rss = Number(msg.rss) || 0;
        break;
      }
      case "home": {
        const t = (v, n) => (v == null ? "" : String(v).slice(0, n));
        p.home = (Array.isArray(msg.cards) ? msg.cards : []).slice(0, 4).map((c) => ({
          icon: t(c && c.icon, 8), label: t(c && c.label, 40), value: t(c && c.value, 60),
          sub: t(c && c.sub, 80), tag: t(c && c.tag, 20), highlight: !!(c && c.highlight),
        }));
        break;
      }
      case "home-actions": {
        const t = (v, n) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim().slice(0, n));
        p.quick = (Array.isArray(msg.actions) ? msg.actions : []).slice(0, 6)
          .map((a) => ({ id: t(a && a.id, 40), icon: t(a && a.icon, 8), label: t(a && a.label, 40), title: t(a && a.title, 120) }))
          .filter((a) => /^[\w.-]{1,40}$/.test(a.id) && a.label);
        deps.onQuickChanged?.();
        break;
      }
      case "broadcast":
        broadcastTo(p.id, String(msg.event).slice(0, 60), msg.data);
        break;
      case "http-res": {
        const r = p.httpPending?.get(String(msg.id));
        if (r) r.done(msg);
        break;
      }
      case "rpc": {
        let result, error;
        try {
          result = await handleRpc(p, msg.action, msg.args || {});
        } catch (err) {
          error = err.message;
        }
        if (p.child === child) child.send({ type: "rpc-res", id: msg.id, result, error });
        break;
      }
    }
  }

  async function handleRpc(p, action, args) {
    const perms = p.manifest.permissions;
    switch (action) {
      case "settings.set":
        return saveSettings(p, args.partial);
      case "helix": {
        const method = String(args.method || "GET").toUpperCase();
        const endpoint = String(args.endpoint || "");
        const route = method + " " + endpoint.split("?")[0];
        if (!perms.helix.includes(route)) throw new Error("Route non autorisée pour ce plugin : " + route);
        return deps.helix(method, endpoint, args.body);
      }
      // Essai de la relance automatique (tools/test-plugins/plantage-hark) : fait planter le cœur de Hark!. Fermé
      // par défaut : il faut créer à la main un fichier « autoriser-test-plantage » dans le dossier de données.
      case "test.crash": {
        if (!fs.existsSync(path.join(dataDir, "autoriser-test-plantage"))) {
          throw new Error("Essai refusé : crée un fichier vide « autoriser-test-plantage » dans le dossier de données de Hark!.");
        }
        log(`Plugin ${p.manifest.name} : plantage d'essai de Hark! demandé.`);
        setTimeout(() => { throw new Error("Plantage d'essai demandé par le plugin " + p.manifest.id); }, 300);
        return { ok: true };
      }
      case "chat.send":
        if (!perms.chat.includes("send")) throw new Error("Ce plugin n'a pas le droit d'écrire dans le chat");
        return deps.sendChat(String(args.message || "").slice(0, 500), args.replyTo ? String(args.replyTo) : null);
      case "obs.status":
        if (!perms.obs) throw new Error("Ce plugin n'a pas accès à OBS");
        return deps.obs.status();
      case "obs": {
        const kind = String(args.kind || "");
        // « watch » permet de lister les scènes (pas d'en changer).
        const watchList = kind === "scene" && args.op !== "set" && perms.obs?.includes("watch");
        if (!perms.obs || (!perms.obs.includes(kind) && !watchList)) throw new Error("Ce plugin n'a pas le droit de piloter OBS (" + kind + ")");
        const r = await deps.obs.control(kind, args.op === "set" ? "set" : "list", args.args && typeof args.args === "object" ? args.args : {});
        if (args.op === "set") log(`Plugin ${p.manifest.name} → OBS : ${kind} ${JSON.stringify(r)}`);
        return r;
      }
      case "output.write": {
        const name = String(args.name || "");
        if (!perms.output.includes(name)) throw new Error("Fichier output non autorisé : " + name);
        fs.mkdirSync(outputDir, { recursive: true });
        fs.writeFileSync(path.join(outputDir, name), String(args.text).slice(0, 10000));
        return true;
      }
      default:
        throw new Error("Action inconnue : " + action);
    }
  }

  function saveSettings(p, partial) {
    p.settings = sanitizeSettings(partial && typeof partial === "object" ? partial : {}, { ...p.manifest.settings, ...p.settings });
    // sanitizeSettings garde le type des valeurs par défaut du manifeste :
    p.settings = sanitizeSettings(p.settings, p.manifest.settings);
    fs.mkdirSync(dataDirOf(p.id), { recursive: true });
    deps.writeJson(settingsFile(p.id), p.settings);
    if (p.child) p.child.send({ type: "settings", settings: p.settings });
    broadcastTo(p.id, "settings", p.settings);
    return p.settings;
  }

  function broadcastTo(id, event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data ?? null)}\n\n`;
    for (const res of sseClients.get(id) || []) res.write(payload);
  }

  // --- Twitch ---------------------------------------------------------------------------

  // Types d'événements voulus par les plugins actifs (pour l'abonnement EventSub du cœur).
  function wantedEvents() {
    const set = new Set();
    for (const p of plugins.values()) {
      if (state.plugins[p.id]?.enabled && p.status !== "pending" && p.status !== "invalid" && p.status !== "error") {
        p.manifest.permissions.events.forEach((e) => set.add(e));
      }
    }
    return set;
  }

  // Renvoie les noms des plugins qui ont reçu l'événement (pour le mode test de l'accueil).
  // only : un seul plugin (test lancé depuis sa page de réglages).
  function dispatchEvent(type, data, only = null) {
    const got = [];
    for (const p of plugins.values()) {
      if (only && p.manifest.id !== only) continue;
      if (p.child && p.manifest.permissions.events.includes(type)) {
        try { p.child.send({ type: "event", name: type, data }); got.push(p.manifest.name); } catch {}
      }
    }
    return got;
  }

  function setBroadcaster(b) {
    // scopes : autorisations accordées par le streamer (un plugin peut ainsi proposer de reconnecter Twitch).
    broadcaster = b ? { id: b.id, login: b.login, scopes: Array.isArray(b.scopes) ? [...b.scopes] : [] } : null;
    for (const p of plugins.values()) if (p.child) p.child.send({ type: "connected", broadcaster });
  }

  // --- Actions de l'accueil -------------------------------------------------------------

  function mustGet(id) {
    const p = plugins.get(String(id));
    if (!p) throw new Error("Plugin introuvable : " + id);
    return p;
  }

  function enable(id) {
    const p = mustGet(id);
    if (p.status === "invalid") throw new Error("Ce plugin est invalide : " + p.error);
    state.plugins[id] = { ...state.plugins[id], enabled: true, approved: fingerprint(p.manifest) };
    saveState();
    p.crashes = [];
    if (p.status === "pending" || p.status === "error") p.status = "disabled";
    start(id);
    deps.onPluginsChanged();
  }

  function disable(id) {
    mustGet(id);
    state.plugins[id] = { ...state.plugins[id], enabled: false };
    saveState();
    stop(id);
    deps.onPluginsChanged();
  }

  function uninstall(id, keepData) {
    const p = mustGet(id);
    stop(id);
    fs.rmSync(p.dir, { recursive: true, force: true });
    if (!keepData) fs.rmSync(dataDirOf(id), { recursive: true, force: true });
    delete state.plugins[id];
    plugins.delete(id);
    saveState();
    log(`Plugin désinstallé : ${p.manifest.name}${keepData ? " (réglages et données gardés)" : " (données supprimées)"}.`);
    deps.onPluginsChanged();
  }

  // Étape 1 de l'installation : le .zip est extrait à part et ses autorisations sont renvoyées
  // pour être affichées. Rien n'est installé tant que l'utilisateur n'a pas confirmé.
  function prepareInstall(buf) {
    return prepareEntries(readZip(buf));
  }

  // Plugin officiel livré avec Hark! : même parcours qu'un .zip (autorisations affichées, puis confirmation).
  function prepareBundled(id) {
    if (!ID_RE.test(String(id))) throw new Error("Plugin introuvable : " + id);
    const dir = path.join(BUNDLED_DIR, id);
    if (!fs.existsSync(path.join(dir, "plugin.json"))) throw new Error("Plugin introuvable : " + id);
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

  // Plugins officiels disponibles mais pas installés.
  function bundled() {
    if (!fs.existsSync(BUNDLED_DIR)) return [];
    const out = [];
    for (const e of fs.readdirSync(BUNDLED_DIR, { withFileTypes: true })) {
      if (!e.isDirectory() || plugins.has(e.name)) continue;
      try {
        const m = validateManifest(deps.readJson(path.join(BUNDLED_DIR, e.name, "plugin.json"), null), path.join(BUNDLED_DIR, e.name));
        if (m.id === e.name) out.push({ id: m.id, name: m.name, icon: m.icon, version: m.version, description: m.description });
      } catch {}
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }

  function prepareEntries(entries) {
    // plugin.json à la racine, ou dans un unique dossier principal.
    let prefix = "";
    if (!entries.some((e) => e.name === "plugin.json")) {
      const tops = new Set(entries.map((e) => e.name.split("/")[0]));
      if (tops.size === 1 && entries.some((e) => e.name === [...tops][0] + "/plugin.json")) prefix = [...tops][0] + "/";
      else throw new Error("plugin.json introuvable dans l'archive");
    }
    const token = crypto.randomBytes(12).toString("hex");
    const tmpDir = path.join(PLUGINS_DIR, ".install-" + token);
    try {
      for (const e of entries) {
        if (!e.name.startsWith(prefix)) continue;
        const file = path.resolve(tmpDir, e.name.slice(prefix.length));
        if (!file.startsWith(tmpDir + path.sep)) throw new Error("Chemin refusé : " + e.name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, e.data);
      }
      const raw = deps.readJson(path.join(tmpDir, "plugin.json"), null);
      const manifest = validateManifest(raw, tmpDir);
      if (manifest.main && !fs.existsSync(path.join(tmpDir, manifest.main))) throw new Error("Fichier introuvable : " + manifest.main);
      const update = plugins.has(manifest.id);
      pendingInstalls.set(token, { id: manifest.id, manifest, tmpDir, update });
      setTimeout(() => cancelInstall(token), 15 * 60 * 1000).unref();
      return { token, update, plugin: summary({ manifest, status: "pending", id: manifest.id }) };
    } catch (err) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      throw err;
    }
  }

  function confirmInstall(token) {
    const inst = pendingInstalls.get(String(token));
    if (!inst) throw new Error("Installation expirée : renvoie le fichier .zip");
    pendingInstalls.delete(token);
    const target = path.join(PLUGINS_DIR, inst.id);
    if (plugins.has(inst.id)) stop(inst.id);
    fs.rmSync(target, { recursive: true, force: true }); // mise à jour : l'ancien code part, les données restent
    fs.renameSync(inst.tmpDir, target);
    state.plugins[inst.id] = { enabled: true, approved: fingerprint(inst.manifest) };
    saveState();
    log(`Plugin ${inst.update ? "mis à jour" : "installé"} : ${inst.manifest.name} ${inst.manifest.version}.`);
    plugins.delete(inst.id);
    scan();
    return summary(plugins.get(inst.id));
  }

  function cancelInstall(token) {
    const inst = pendingInstalls.get(String(token));
    if (!inst) return;
    pendingInstalls.delete(token);
    fs.rmSync(inst.tmpDir, { recursive: true, force: true });
  }

  // --- Pages et API d'un plugin : /plugins/<id>/… ----------------------------------------

  // Renvoie true si la requête a été traitée.
  async function handleHttp(req, res, url, helpers) {
    const { send, sendJson, readBody, uploadMedia, MEDIA_TYPES } = helpers;
    const parts = url.pathname.split("/"); // ["", "plugins", id, ...]
    const id = parts[2] || "";
    const rest = parts.slice(3).join("/");
    const p = plugins.get(id);
    if (!p || p.status === "invalid") return send(res, 404, "text/plain", "Plugin introuvable");
    const running = p.status === "active" || p.status === "starting";

    // Pages et réglages d'un plugin désactivé : page vide (pas d'erreur dans OBS).
    if (!running) {
      if (rest.startsWith("api/") || rest === "settings" || rest === "versions" || rest === "events") return send(res, 503, "text/plain", "Plugin désactivé");
      return send(res, 200, "text/html", "<!DOCTYPE html><html><head><meta charset=\"UTF-8\"><title></title></head><body></body></html>");
    }

    if (rest === "events") {
      // Lecture seule : ouvert à toutes les pages (chat ouvert en « Fichier local » dans OBS, par exemple).
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "Access-Control-Allow-Origin": "*" });
      // Versions d'abord : une page ?v=… a tout ce qu'il faut à l'arrivée des réglages.
      res.write(`retry: 3000\nevent: versions\ndata: ${JSON.stringify(versionsMap(p))}\n\n`);
      res.write(`event: settings\ndata: ${JSON.stringify(p.settings)}\n\n`);
      if (!sseClients.has(id)) sseClients.set(id, new Set());
      sseClients.get(id).add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 25000);
      req.on("close", () => { clearInterval(ping); sseClients.get(id)?.delete(res); });
      return;
    }

    if (rest === "settings") {
      if (req.method === "GET") {
        // ?v=<id> : cette version ; ?v=auto : celle de la scène en cours (si le plugin suit la scène).
        let vid = url.searchParams.get("v");
        if (vid === "auto") vid = autoVersion(p);
        return sendJson(res, { settings: settingsFor(p, vid), defaults: p.manifest.settings, version: p.versions.some((v) => v.id === vid) ? vid : null });
      }
      if (req.method !== "POST" || !String(req.headers["content-type"] || "").startsWith("application/json")) {
        return send(res, 415, "text/plain", "POST JSON attendu");
      }
      return sendJson(res, saveSettings(p, JSON.parse(await readBody(req))));
    }

    if (rest === "versions") {
      if (req.method === "GET") {
        return sendJson(res, {
          versions: p.versions,
          follow: p.follow,
          auto: autoVersion(p),
          shared: p.manifest.shared,
          sources: p.manifest.sources.map((s) => ({ label: s.label, icon: s.icon, page: s.page, width: s.width, height: s.height, url: `${originOf(id)}/plugins/${id}/${s.page}` })),
        });
      }
      if (req.method !== "POST" || !String(req.headers["content-type"] || "").startsWith("application/json")) {
        return send(res, 415, "text/plain", "POST JSON attendu");
      }
      try {
        const version = versionAction(p, JSON.parse(await readBody(req)));
        return sendJson(res, { version, versions: p.versions });
      } catch (err) {
        return send(res, 400, "text/plain", err.message);
      }
    }

    if (rest === "media" || rest.startsWith("media/")) {
      if (!p.manifest.permissions.media) return send(res, 403, "text/plain", "Ce plugin n'utilise pas de médias");
      const dir = path.join(dataDirOf(id), "media");
      fs.mkdirSync(dir, { recursive: true });
      const prefix = `/plugins/${id}/media/`;
      if (rest === "media") {
        if (req.method === "POST") return uploadMedia(req, res, dir, prefix);
        const files = fs.readdirSync(dir).filter((f) => MEDIA_TYPES[path.extname(f).toLowerCase()]);
        return sendJson(res, files.map((f) => prefix + encodeURIComponent(f)));
      }
      const name = path.basename(decodeURIComponent(rest.slice(6)));
      const file = path.join(dir, name);
      if (!name || !fs.existsSync(file)) return send(res, 404, "text/plain", "Introuvable");
      res.writeHead(200, {
        "Content-Type": MEDIA_TYPES[path.extname(name).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
      });
      return fs.createReadStream(file).pipe(res);
    }

    if (rest.startsWith("api/")) {
      if (!p.child) return send(res, 503, "text/plain", "Plugin en cours de démarrage");
      if (req.method !== "GET" && req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
      // Même protection que les réglages : une page web tierce ne peut pas envoyer de JSON sans permission.
      if (req.method === "POST" && !String(req.headers["content-type"] || "").startsWith("application/json")) {
        return send(res, 415, "text/plain", "POST JSON attendu");
      }
      const body = req.method === "POST" ? await readBody(req, 1024 * 1024) : "";
      const reqId = crypto.randomBytes(6).toString("hex");
      if (!p.httpPending) p.httpPending = new Map();
      return new Promise((resolve) => {
        const timer = setTimeout(() => entry.fail("Le plugin ne répond pas"), 15000);
        const entry = {
          done(msg) {
            clearTimeout(timer);
            p.httpPending.delete(reqId);
            const status = Math.trunc(Number(msg.status));
            send(res, status >= 200 && status <= 599 ? status : 200, String(msg.contentType || "text/plain").replace(/[^\w/+.-]/g, "").slice(0, 100), String(msg.body ?? ""));
            resolve();
          },
          fail(text) {
            clearTimeout(timer);
            p.httpPending.delete(reqId);
            send(res, 504, "text/plain", text);
            resolve();
          },
        };
        p.httpPending.set(reqId, entry);
        p.child.send({ type: "http", id: reqId, method: req.method, path: "/" + rest.slice(4), query: Object.fromEntries(url.searchParams), body });
      });
    }

    // Fichiers du dossier public/ du plugin.
    const publicDir = path.join(p.dir, "public");
    const file = path.resolve(publicDir, decodeURIComponent(rest || "index.html"));
    const type = STATIC_TYPES[path.extname(file).toLowerCase()];
    if (!file.startsWith(publicDir + path.sep) || !type || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return send(res, 404, "text/plain", "Introuvable");
    }
    res.writeHead(200, { "Content-Type": type + (type.startsWith("text/") || type.endsWith("javascript") ? "; charset=utf-8" : ""), "Cache-Control": "no-store" });
    return fs.createReadStream(file).pipe(res);
  }

  // --- Résumés pour l'accueil et le panel ------------------------------------------------

  function summary(p) {
    const m = p.manifest;
    return {
      id: m.id,
      name: m.name,
      version: m.version,
      author: m.author,
      license: m.license,
      licenseUrl: m.licenseUrl,
      description: m.description,
      icon: m.icon,
      category: m.category,
      status: p.status,
      error: p.error || null,
      enabled: !!state.plugins[m.id]?.enabled,
      memory: p.rss || 0,
      hasCode: !!m.main,
      home: p.status === "active" ? p.home || [] : [],
      quick: p.status === "active" ? p.quick || [] : [],
      homePanel: p.status === "active" && m.homePanel ? { ...m.homePanel, url: `${originOf(m.id)}/plugins/${m.id}/${m.homePanel.page}` } : null,
      permissions: describePermissions(m),
      origin: originOf(m.id),
      panel: m.panel.map((t) => ({ ...t, url: `${originOf(m.id)}/plugins/${m.id}/${t.page}` })),
      sources: m.sources.map((s) => ({ ...s, url: `${originOf(m.id)}/plugins/${m.id}/${s.page}` })),
    };
  }

  // Consommation des plugins actifs, pour le tableau de bord (relevés envoyés par chaque plugin toutes les 5 s).
  const stats = () => [...plugins.values()].filter((p) => p.child && p.status === "active").map((p) => ({
    id: p.id, name: p.manifest.name, icon: p.manifest.icon, memory: p.rss || 0, cpu: p.cpu || 0,
  }));

  const list = () => [...plugins.values()].sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "fr")).map(summary);

  // Sources OBS possibles des plugins actifs : pages déclarées et versions d'affichage.
  const catalog = () => [...plugins.values()]
    .filter((p) => p.status === "active" && p.manifest.sources.length)
    .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "fr"))
    .map((p) => ({
      id: p.id,
      name: p.manifest.name,
      icon: p.manifest.icon,
      tab: p.manifest.panel.length ? `plugin:${p.id}:${p.manifest.panel[0].id}` : null, // onglet de réglages du panel
      sources: p.manifest.sources.map((s) => ({ label: s.label, icon: s.icon, description: s.description, page: s.page, width: s.width, height: s.height, url: `${originOf(p.id)}/plugins/${p.id}/${s.page}` })),
      versions: p.versions.map((v) => ({ id: v.id, name: v.name, scenes: v.scenes })),
      follow: p.follow,
    }));

  function stopAll() {
    for (const id of plugins.keys()) stop(id);
  }

  return {
    PLUGINS_DIR,
    ID_RE,
    originOf,
    scan,
    list,
    catalog,
    sceneChanged,
    quickAction,
    setVersionScenes,
    enable,
    disable,
    uninstall,
    prepareInstall,
    prepareBundled,
    bundled,
    confirmInstall,
    cancelInstall,
    handleHttp,
    wantedEvents,
    dispatchEvent,
    stats,
    setBroadcaster,
    stopAll,
    get: (id) => plugins.get(id),
  };
}

module.exports = { createPluginManager, RENAMED_PLUGINS, EVENT_TYPES, validateManifest, describePermissions };
