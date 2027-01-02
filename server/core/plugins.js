// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Gestion des plugins : découverte dans plugins/, accord de l'utilisateur, activation, désinstallation, événements
// transmis et résumés pour l'accueil. Le reste est rangé par sujet :
// - plugin-manifest.js : contrôle de plugin.json et autorisations ;
// - plugin-process.js  : processus isolé de chaque plugin (il exécute plugin-host.js) ;
// - plugin-rpc.js      : demandes d'un plugin au cœur, refusées sans l'autorisation correspondante ;
// - plugin-pages.js    : pages, réglages, médias et API d'un plugin ;
// - plugin-versions.js : versions d'affichage ;
// - plugin-official.js : plugins livrés avec Hark! ; packages.js : installation (commune aux thèmes).
//
// Un plugin ne peut jamais modifier le cœur : il ne voit ni les fichiers de server/, ni les
// jetons Twitch, ni les autres plugins. Il passe par des messages, qui vérifient
// les autorisations déclarées dans son plugin.json et acceptées par l'utilisateur.

const fs = require("fs");
const path = require("path");
const { readJson, writeJson } = require("./files");
const { createPackages } = require("./packages");
const { sanitizeSettings } = require("./settings");
const { EVENT_TYPES, validateManifest, fingerprint, describePermissions } = require("./plugin-manifest");
const { createOfficialPlugins, folderDigest, RENAMED_PLUGINS } = require("./plugin-official");
const { createVersions } = require("./plugin-versions");
const { createPages } = require("./plugin-pages");
const { createRpc } = require("./plugin-rpc");
const { createProcesses } = require("./plugin-process");

function createPluginManager(deps) {
  const { rootDir, dataDir, outputDir, port, log, helix, sendChat, obs, onPluginsChanged, excluded = () => [], pageOnAir = async () => null, currentGame = () => null } = deps;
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
  const state = readJson(STATE_FILE, { plugins: {} });
  if (!state.plugins) state.plugins = {};
  const saveState = () => writeJson(STATE_FILE, state);
  const official = createOfficialPlugins({ pluginsDir: PLUGINS_DIR, bundledDir: BUNDLED_DIR, dataRoot: DATA_ROOT, dataDir, state, saveState, log });
  official.rename();
  official.refresh();

  const APP_VERSION = String(readJson(path.join(rootDir, "package.json"), {})?.version || "");
  const buildOf = (dir) => { try { return APP_VERSION + "-" + folderDigest(dir).slice(0, 16); } catch { return APP_VERSION; } };

  const plugins = new Map(); // id -> { manifest, dir, status, error, child, settings, versions… } (voir scan)
  let broadcaster = null;

  const dataDirOf = (id) => path.join(DATA_ROOT, id);
  // Chaque plugin a sa propre origine pour le navigateur (http://<id>.localhost:port) : ses pages
  // ne peuvent agir ni sur le cœur (http://localhost) ni sur les autres plugins.
  const originOf = (id) => `http://${id}.localhost:${port}`;
  const pageUrl = (id, page) => `${originOf(id)}/plugins/${id}/${page}`;
  const settingsFile = (id) => path.join(dataDirOf(id), "settings.json");

  const versions = createVersions({
    dataDirOf,
    currentScene: () => obs?.status?.().scene,
    broadcast: (...args) => pages.broadcast(...args),
  });
  const pages = createPages({ plugins, dataDirOf, versions, saveSettings, pageUrl, dependenciesOf });
  const processes = createProcesses({
    dataDirOf, log, pages, onPluginsChanged: changed, dependenciesOf,
    rpc: pluginRpc(createRpc({ dataDir, outputDir, log, helix, sendChat, obs, saveSettings, pageOnAir, currentGame })),
    getBroadcaster: () => broadcaster, getExcluded: excluded,
    isWanted: (p) => plugins.get(p.id) === p && !!state.plugins[p.id]?.enabled,
  });
  const packages = createPackages({
    label: "Plugin", file: "plugin.json", dir: PLUGINS_DIR, bundledDir: BUNDLED_DIR, validate: validateManifest, install,
    isInstalled: (id) => plugins.has(id),
    describe: (manifest, dir) => {
      if (manifest.main && !fs.existsSync(path.join(dir, manifest.main))) throw new Error("Fichier introuvable : " + manifest.main);
      return { plugin: summary({ manifest, status: "pending", id: manifest.id }) };
    },
  });

  function saveSettings(p, partial) {
    p.settings = sanitizeSettings(partial && typeof partial === "object" ? partial : {}, { ...p.manifest.settings, ...p.settings });
    // sanitizeSettings garde le type des valeurs par défaut du manifeste :
    p.settings = sanitizeSettings(p.settings, p.manifest.settings);
    fs.mkdirSync(dataDirOf(p.id), { recursive: true });
    writeJson(settingsFile(p.id), p.settings);
    if (p.child) p.child.send({ type: "settings", settings: p.settings });
    pages.broadcast(p.id, "settings", p.settings);
    return p.settings;
  }

  // --- Dépendances entre plugins ------------------------------------------------------------
  // État de chaque plugin dont p se sert : « ok » (actif), « paused » (installé mais en pause ou arrêté), « missing ».
  function dependenciesOf(p) {
    return (p.manifest.dependencies || []).map((d) => {
      const q = plugins.get(d.plugin);
      const st = !q || q.status === "invalid" ? "missing" : q.status === "active" || q.status === "starting" ? "ok" : "paused";
      return { id: d.plugin, name: q && q.status !== "invalid" ? q.manifest.name : d.name, icon: q?.manifest.icon || "🧩", features: d.features, required: d.required, state: st, ok: st === "ok" };
    });
  }
  // Demandes d'un plugin aux autres : lire une route partagée d'une dépendance déclarée, connaître les commandes
  // du chat des autres. Le reste va au cœur (plugin-rpc.js).
  function pluginRpc(core) {
    return async (p, action, args) => {
      if (action === "plugins.commands") {
        return [...plugins.values()].filter((q) => q !== p && q.status === "active" && q.chatCommands?.length)
          .flatMap((q) => q.chatCommands.map((c) => ({ plugin: q.id, pluginName: q.manifest.name, icon: q.manifest.icon || "🧩", ...c })));
      }
      if (action !== "plugins.read") return core(p, action, args);
      const id = String(args.id || "");
      if (!(p.manifest.dependencies || []).some((d) => d.plugin === id)) throw new Error("« " + id + " » n'est pas dans les dépendances de cet outil");
      const q = plugins.get(id);
      if (!q || q.status !== "active") throw new Error("Outil " + id + " indisponible");
      const route = String(args.route || "").replace(/^\/+/, "");
      if (!/^[\w./-]{1,100}$/.test(route) || route.includes("..")) throw new Error("Route invalide : " + route);
      const query = Object.fromEntries(Object.entries(args.query || {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 40), String(v).slice(0, 200)]));
      let body = "";
      if (args.post) {
        body = JSON.stringify(args.body ?? {});
        if (body.length > 100000) throw new Error("Demande trop grande");
      }
      const r = await pages.ask(q, { method: args.post ? "POST" : "GET", route, query, body, from: p.id });
      if (r.status >= 400) throw new Error(id + " : " + r.text.slice(0, 200));
      if (!/json/.test(r.type)) return r.text;
      try { return JSON.parse(r.text); } catch { return null; }
    };
  }
  // Plugins activés qui se servent de p (prévenir avant de le mettre en pause ou de le désinstaller).
  const dependentsOf = (p) => [...plugins.values()]
    .filter((q) => q !== p && state.plugins[q.id]?.enabled && (q.manifest.dependencies || []).some((d) => d.plugin === p.id))
    .map((q) => { const d = q.manifest.dependencies.find((x) => x.plugin === p.id); return { id: q.id, name: q.manifest.name, icon: q.manifest.icon, features: d.features, required: d.required }; });
  // Un plugin change d'état : ceux qui en dépendent sont prévenus (code et pages), seulement si leur état change.
  function notifyDependencies() {
    for (const p of plugins.values()) {
      if (!p.manifest.dependencies?.length) continue;
      const deps = dependenciesOf(p);
      const sig = JSON.stringify(deps);
      if (p.depSig === sig) continue;
      p.depSig = sig;
      if (p.child) try { p.child.send({ type: "dependencies", dependencies: deps }); } catch {}
      pages.broadcast(p.id, "dependencies", deps);
    }
  }
  function changed() {
    notifyDependencies();
    onPluginsChanged();
  }

  // --- Découverte -----------------------------------------------------------------------

  function readPluginDir(dir) {
    const raw = readJson(path.join(dir, "plugin.json"), null);
    if (!raw) throw new Error("plugin.json absent ou illisible");
    const m = validateManifest(raw, dir);
    if (m.id !== path.basename(dir)) throw new Error(`Le dossier doit s'appeler « ${m.id} » (identifiant de l'outil)`);
    if (m.main && !fs.existsSync(path.join(dir, m.main))) throw new Error("Fichier introuvable : " + m.main);
    return m;
  }

  function scan() {
    packages.clean();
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
      if (existing) stop(id);
      let st = state.plugins[id];
      if (!st && manifest) {
        const ok = autoApprove && official.isOfficial(id, manifest, dir);
        st = state.plugins[id] = ok ? { enabled: true, approved: fingerprint(manifest) } : { enabled: false, approved: null };
        if (!ok) log(`Outil trouvé : ${manifest.name} (${id}), en attente de ton accord sur l'accueil.`);
      }
      const p = {
        id,
        dir,
        build: buildOf(dir),
        manifest: manifest || { id, name: id, icon: "⚠️", version: "", author: "", description: "", permissions: { events: [], helix: [], chat: [], output: [], media: false }, panel: [], sources: [], settings: {} },
        status: "disabled",
        error,
        child: null,
        httpPending: new Map(), // pages qui attendent une réponse du plugin
        memory: 0,
        crashes: [],
        settings: {},
        versions: [],
        follow: false,
      };
      plugins.set(id, p);
      if (error) { p.status = "invalid"; continue; }
      fs.mkdirSync(dataDirOf(id), { recursive: true });
      p.settings = sanitizeSettings(readJson(settingsFile(id), {}), manifest.settings);
      versions.load(p);
      if (st.approved !== fingerprint(manifest)) p.status = "pending";
      else if (st.enabled) start(id);
    }
    for (const id of [...plugins.keys()]) {
      if (!found.has(id)) {
        stop(id);
        plugins.delete(id);
      }
    }
    autoApprove = false;
    saveState();
    changed();
  }

  const start = (id) => processes.start(mustGet(id));

  function stop(id) {
    const p = plugins.get(id);
    if (!p) return;
    processes.stop(p);
    p.status = "disabled";
  }

  function stopAll() {
    for (const id of plugins.keys()) stop(id);
  }

  // --- Événements transmis aux plugins ---------------------------------------------------------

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
  // only : identifiant d'un plugin, ou fonction (id) qui dit à qui l'envoyer.
  function dispatchEvent(type, data, only = null) {
    const got = [];
    for (const p of plugins.values()) {
      if (only && !(typeof only === "function" ? only(p.manifest.id) : p.manifest.id === only)) continue;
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

  // Bots et pseudos exclus modifiés (core/excluded.js).
  function excludedChanged() {
    for (const p of plugins.values()) if (p.child) try { p.child.send({ type: "excluded", names: excluded() }); } catch {}
  }

  // Jeu détecté ou terminé (core/game.js) : événement obs:game, pour les plugins qui ont cette permission.
  function gameChanged(game) {
    for (const p of plugins.values()) if (p.child && p.manifest.permissions.obs?.includes("game")) try { p.child.send({ type: "obs-game", game }); } catch {}
  }

  // Scène d'OBS changée : les plugins qui suivent la scène préviennent leurs pages.
  let lastScene = null;
  function sceneChanged(scene) {
    if (scene === lastScene) return;
    lastScene = scene;
    for (const p of plugins.values()) {
      if (p.follow && p.versions.some((v) => v.scenes.length)) pages.broadcast(p.id, "versions", versions.map(p));
      // Plugins qui ont une permission « obs » : événement obs:scene.
      if (p.child && p.manifest.permissions.obs) try { p.child.send({ type: "obs-scene", scene }); } catch {}
    }
  }

  // Réglages « selon la scène » (depuis le cœur : accueil et panel).
  function setVersionScenes(id, change) {
    const p = plugins.get(id);
    if (!p) throw new Error("Outil introuvable");
    return versions.setScenes(p, change);
  }

  // --- Actions de l'accueil -------------------------------------------------------------

  function mustGet(id) {
    const p = plugins.get(String(id));
    if (!p) throw new Error("Outil introuvable : " + id);
    return p;
  }

  function enable(id) {
    const p = mustGet(id);
    if (p.status === "invalid") throw new Error("Cet outil est invalide : " + p.error);
    state.plugins[id] = { ...state.plugins[id], enabled: true, approved: fingerprint(p.manifest) };
    saveState();
    p.crashes = [];
    if (p.status === "pending" || p.status === "error") p.status = "disabled";
    start(id);
    changed();
  }

  // Bouton d'une carte de l'accueil (hark.home.set, « buttons ») : seulement une action que le plugin a lui-même proposée.
  function homeAction(id, action) {
    const p = mustGet(id);
    if (p.status !== "active" || !p.child) throw new Error("Cet outil n'est pas actif");
    action = String(action || "");
    if (!(p.home || []).some((c) => (c.buttons || []).some((b) => b.action === action))) throw new Error("Action inconnue");
    p.child.send({ type: "home-action", action });
  }

  function disable(id) {
    mustGet(id);
    state.plugins[id] = { ...state.plugins[id], enabled: false };
    saveState();
    stop(id);
    changed();
  }

  function uninstall(id, keepData) {
    const p = mustGet(id);
    stop(id);
    fs.rmSync(p.dir, { recursive: true, force: true });
    if (!keepData) fs.rmSync(dataDirOf(id), { recursive: true, force: true });
    delete state.plugins[id];
    plugins.delete(id);
    saveState();
    log(`Outil désinstallé : ${p.manifest.name}${keepData ? " (réglages et données gardés)" : " (données supprimées)"}.`);
    changed();
  }

  // Installation confirmée (core/packages.js) : l'ancien code part, les données restent.
  function install(manifest, preparedDir, update) {
    const { id } = manifest;
    stop(id);
    packages.replace(id, preparedDir);
    state.plugins[id] = { enabled: true, approved: fingerprint(manifest) };
    saveState();
    log(`Outil ${update ? "mis à jour" : "installé"} : ${manifest.name} ${manifest.version}.`);
    plugins.delete(id);
    scan();
    return summary(plugins.get(id));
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
      memory: p.memory || 0,
      hasCode: !!m.main,
      home: p.status === "active" ? p.home || [] : [],
      chatCommands: p.status === "active" ? p.chatCommands || [] : [],
      homePanel: p.status === "active" && m.homePanel ? { ...m.homePanel, url: pageUrl(m.id, m.homePanel.page) } : null,
      permissions: describePermissions(m),
      origin: originOf(m.id),
      panel: m.panel.map((t) => ({ ...t, url: pageUrl(m.id, t.page) })),
      sources: m.sources.map((s) => ({ ...s, url: pageUrl(m.id, s.page) })),
      dependencies: plugins.get(m.id) === p ? dependenciesOf(p) : (m.dependencies || []).map((d) => ({ id: d.plugin, name: plugins.get(d.plugin)?.manifest.name || d.name, features: d.features, required: d.required })),
      dependents: plugins.get(m.id) === p ? dependentsOf(p) : [],
    };
  }

  // Plugins officiels disponibles mais pas installés.
  const bundled = () => packages.bundled()
    .map((m) => ({ id: m.id, name: m.name, icon: m.icon, version: m.version, description: m.description }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));

  // Consommation des plugins actifs, pour le tableau de bord (relevés envoyés par chaque plugin toutes les 5 s).
  const stats = () => [...plugins.values()].filter((p) => p.child && p.status === "active").map((p) => ({
    id: p.id, name: p.manifest.name, icon: p.manifest.icon, memory: p.memory || 0, cpu: p.cpu || 0,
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
      sources: p.manifest.sources.map((s) => ({ label: s.label, icon: s.icon, description: s.description, page: s.page, width: s.width, height: s.height, url: pageUrl(p.id, s.page) })),
      versions: p.versions.map((v) => ({ id: v.id, name: v.name, scenes: v.scenes })),
      follow: p.follow,
    }));

  return {
    PLUGINS_DIR,
    originOf,
    scan,
    list,
    catalog,
    stats,
    get: (id) => plugins.get(id),
    enable,
    disable,
    homeAction,
    uninstall,
    stopAll,
    excludedChanged,
    prepareInstall: packages.prepare,
    prepareBundled: packages.prepareBundled,
    confirmInstall: packages.confirm,
    cancelInstall: packages.cancel,
    bundled,
    handleHttp: pages.handle,
    wantedEvents,
    dispatchEvent,
    // Plugins actifs qui ne sont pas (ou plus) ceux livrés avec Hark! : [{ id, name }].
    foreignPlugins: () => [...plugins.values()].filter((p) => p.child && !official.isOfficial(p.manifest.id, p.manifest, p.dir)).map((p) => ({ id: p.manifest.id, name: p.manifest.name })),
    // Question du cœur au code d'un plugin (POST) : sa réponse JSON, ou null.
    askPlugin: async (id, route) => {
      const r = await pages.ask(mustGet(id), { method: "POST", route });
      try { return r.status < 400 ? JSON.parse(r.text) : null; } catch { return null; }
    },
    setBroadcaster,
    sceneChanged,
    gameChanged,
    setVersionScenes,
  };
}

module.exports = { createPluginManager, RENAMED_PLUGINS, EVENT_TYPES };
