// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Hôte d'un plugin : ce script tourne dans un processus Deno séparé, lancé par le serveur avec les
// permissions de Deno (voir launchHost dans plugin-process.js ; sans réseau sauf les sites déclarés en HTTPS).
// Il ne peut lire que le dossier du plugin et écrire que dans son dossier de données ; il ne peut lancer
// aucun programme. Tout le reste (API Twitch, chat, fichiers output/, pages) passe par des messages au
// serveur, qui vérifie les autorisations déclarées dans plugin.json.

const fs = require("fs");
const path = require("path");
// Moteur des messages (variables et conditions), le même que celui des pages (/core/template.js).
const template = require(path.join(__dirname, "..", "assets", "core", "template.js"));

let ctx = null; // { id, dir, dataDir, manifest, settings, broadcaster, dependencies, excluded }
let plugin = null; // ce qu'exporte le main.js du plugin
const listeners = new Map(); // nom d'événement -> [fonctions]
const routes = new Map(); // "GET /chemin" -> fonction
const shared = new Set(); // routes GET lisibles par les plugins qui dépendent de celui-ci
const sharedPost = new Set(); // routes POST que ces plugins peuvent appeler (actions)
const pending = new Map(); // numéro de requête -> { resolve, reject, timer }
let nextId = 1;
const nameKey = (n) => String(n ?? "").trim().replace(/^@/, "").toLowerCase();
let excludedKeys = new Set();
function setExcluded(names) {
  ctx.excluded = Array.isArray(names) ? names : [];
  excludedKeys = new Set(ctx.excluded.map(nameKey));
}

const send = (msg) => process.send && process.send(msg);

function rpc(action, args, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("Pas de réponse du serveur (" + action + ")"));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    send({ type: "rpc", id, action, args });
  });
}

function emit(name, ...args) {
  for (const fn of listeners.get(name) || []) {
    try {
      const r = fn(...args);
      if (r && typeof r.catch === "function") r.catch((err) => log("Erreur dans « " + name + " » :", err.message));
    } catch (err) {
      log("Erreur dans « " + name + " » :", err.message);
    }
  }
}

function log(...args) {
  send({ type: "log", text: args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ") });
}

// L'objet « hark » reçu par le plugin.
function makeApi() {
  const dataFile = (name) => {
    const safe = path.basename(String(name));
    if (!safe || safe !== String(name)) throw new Error("Nom de fichier invalide : " + name);
    return path.join(ctx.dataDir, safe);
  };
  return Object.freeze({
    id: ctx.id,
    manifest: ctx.manifest,
    dataDir: ctx.dataDir,
    log,
    on(name, fn) {
      if (typeof fn !== "function") throw new Error("hark.on : fonction attendue");
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    settings: Object.freeze({
      get: () => ctx.settings,
      set: (partial) => rpc("settings.set", { partial }).then((s) => (ctx.settings = s)),
    }),
    // Essai de la relance automatique seulement (tools/test-plugins/plantage-hark) ; refusé sans le fichier
    // « autoriser-test-plantage » dans le dossier de données.
    _testCrashHark: () => rpc("test.crash", {}),
    twitch: Object.freeze({
      get broadcaster() { return ctx.broadcaster; },
      helix: (method, endpoint, body) => rpc("helix", { method, endpoint, body }),
    }),
    // Bots et pseudos que le streamer a exclus (Paramètres › Connexions), communs à tous les outils : à ne pas compter ni citer.
    // has(identifiant, pseudo…) : un seul de ces noms dans la liste suffit. hark.on("excluded", fn) prévient d'un changement.
    excluded: Object.freeze({
      list: () => [...(ctx.excluded || [])],
      has: (...names) => names.some((n) => excludedKeys.has(nameKey(n))),
    }),
    chat: Object.freeze({
      send: (message, replyTo) => rpc("chat.send", { message, replyTo }),
      // Commandes du chat auxquelles le plugin répond, pour que les autres les connaissent (« Commandes » les liste,
      // signale les doublons, et les met dans {commands}) : [{ name: "!mort", description, permission }].
      commands: (list) => send({ type: "commands", list: Array.isArray(list) ? list : [] }),
      // Commandes publiées par les autres plugins actifs : [{ plugin, pluginName, icon, name, description, permission }].
      allCommands: () => rpc("plugins.commands", {}),
    }),
    // Pilotage d'OBS (permission « obs ») : il faut aussi que le streamer l'autorise dans « Connexion OBS ».
    obs: Object.freeze({
      status: () => rpc("obs.status", {}),
      // Jeu que montre OBS (permission « game ») : { exe, title, since, known }, ou null. known : false pour une capture d'écran.
      game: () => rpc("obs.game", {}),
      // Une de ses pages est-elle à l'antenne (source seule ou Scène Hark!) ? null : OBS pas connecté, ou page dans aucune source.
      pageOnAir: (page) => rpc("obs.onair", { page: String(page) }),
      scenes: () => rpc("obs", { kind: "scene", op: "list" }),
      setScene: (scene) => rpc("obs", { kind: "scene", op: "set", args: { scene } }),
      sources: (scene) => rpc("obs", { kind: "source", op: "list", args: { scene } }),
      setSourceVisible: (source, visible, scene) => rpc("obs", { kind: "source", op: "set", args: { source, visible, scene } }),
      audioInputs: () => rpc("obs", { kind: "audio", op: "list" }),
      setMute: (input, muted) => rpc("obs", { kind: "audio", op: "set", args: { input, muted } }),
    }),
    output: Object.freeze({
      write: (name, text) => rpc("output.write", { name, text: String(text ?? "") }),
    }),
    // Plugins dont celui-ci se sert (« dependencies » de plugin.json) : [{ id, name, features, required, state, ok }].
    // hark.on("dependencies", fn) prévient quand l'un est activé, mis en pause, installé ou désinstallé.
    dependencies: Object.freeze({
      get: () => (ctx.dependencies || []).map((d) => ({ ...d })),
      has: (id) => !!(ctx.dependencies || []).find((d) => d.id === id)?.ok,
      // Lit une route partagée d'un plugin déclaré dans « dependencies » : JSON (ou texte). Erreur s'il est absent.
      read: (id, route, query) => rpc("plugins.read", { id: String(id), route: String(route), query: query && typeof query === "object" ? query : {} }),
      // Appelle une route POST partagée (action) d'un plugin déclaré dans « dependencies », avec un corps JSON.
      call: (id, route, body) => rpc("plugins.read", { id: String(id), route: String(route), body: body === undefined ? {} : body, post: true }),
    }),
    // Messages avec variables et conditions : hark.template.fill("Mort n°{value}{si value > 10} (aïe){fin}", { value })
    template: Object.freeze({ ...template }),
    // Cartes affichées sur l'accueil de Hark! (4 au plus) :
    // [{ icon, label, value, sub, tag, highlight, bars: [{ label, value }], buttons: [{ label, title, action }] }]
    // Un clic sur un bouton : hark.on("home:action", (action) => …).
    home: Object.freeze({
      set: (cards) => send({ type: "home", cards: Array.isArray(cards) ? cards : [] }),
      // Les « Actions rapides » n'existent plus (0.7.6) : sans effet, pour les plugins écrits avant.
      actions: () => {},
    }),
    // Envoie un événement aux pages du plugin (overlay, onglet du panel) via /plugins/<id>/events.
    broadcast: (event, data) => send({ type: "broadcast", event: String(event), data }),
    // Routes appelées par les pages du plugin : /plugins/<id>/api/<chemin>.
    http: Object.freeze({
      // { shared: true } : lisible aussi par les plugins qui dépendent de celui-ci (hark.dependencies.read).
      get: (route, fn, opts) => { routes.set("GET " + route, fn); if (opts?.shared) shared.add(route); else shared.delete(route); },
      // { shared: true } : appelable aussi par les plugins qui dépendent de celui-ci (hark.dependencies.call).
      post: (route, fn, opts) => { routes.set("POST " + route, fn); if (opts?.shared) sharedPost.add(route); else sharedPost.delete(route); },
    }),
    // Petits fichiers JSON dans le dossier de données du plugin.
    storage: Object.freeze({
      read(name, fallback = null) {
        try { return JSON.parse(fs.readFileSync(dataFile(name), "utf8")); } catch { return fallback; }
      },
      write(name, value) {
        const file = dataFile(name);
        fs.writeFileSync(file + ".tmp", JSON.stringify(value, null, 2));
        fs.renameSync(file + ".tmp", file);
      },
    }),
  });
}

async function handleHttp(msg) {
  const fn = routes.get(msg.method + " " + msg.path);
  // Demande d'un autre plugin : seulement les routes partagées.
  if (msg.from && !(msg.method === "GET" ? shared : msg.method === "POST" ? sharedPost : new Set()).has(msg.path)) {
    return send({ type: "http-res", id: msg.id, status: 403, contentType: "text/plain", body: "Route non partagée : " + msg.path });
  }
  if (!fn) return send({ type: "http-res", id: msg.id, status: 404, contentType: "text/plain", body: "Introuvable" });
  try {
    let json;
    try { json = msg.body ? JSON.parse(msg.body) : undefined; } catch { json = undefined; }
    const r = (await fn({ method: msg.method, path: msg.path, query: msg.query, body: msg.body, json, from: msg.from || null })) ?? {};
    let { status = 200, contentType, body } = r;
    if (r.json !== undefined) { contentType = "application/json"; body = JSON.stringify(r.json); }
    else if (r.html !== undefined) { contentType = "text/html"; body = String(r.html); }
    else if (r.text !== undefined) { contentType = "text/plain"; body = String(r.text); }
    send({ type: "http-res", id: msg.id, status, contentType: contentType || "text/plain", body: body ?? "" });
  } catch (err) {
    log("Erreur sur " + msg.method + " " + msg.path + " :", err.message);
    send({ type: "http-res", id: msg.id, status: 500, contentType: "text/plain", body: err.message });
  }
}

process.on("message", async (msg) => {
  if (!msg || typeof msg !== "object") return;
  switch (msg.type) {
    case "init": {
      ctx = msg.ctx;
      setExcluded(ctx.excluded);
      const api = makeApi();
      try {
        if (ctx.manifest.main) {
          plugin = require(path.join(ctx.dir, ctx.manifest.main));
          const start = typeof plugin === "function" ? plugin : plugin && plugin.start;
          if (typeof start === "function") await start(api);
        }
        send({ type: "ready" });
      } catch (err) {
        log("L'outil n'a pas pu démarrer :", err.stack || err.message);
        process.exit(3);
      }
      break;
    }
    case "rpc-res": {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(Object.assign(new Error(msg.error), msg.status ? { status: msg.status } : {}));
      else p.resolve(msg.result);
      break;
    }
    case "event":
      emit("twitch:" + msg.name, msg.data);
      break;
    case "settings":
      ctx.settings = msg.settings;
      emit("settings", msg.settings);
      break;
    case "dependencies":
      ctx.dependencies = Array.isArray(msg.dependencies) ? msg.dependencies : [];
      emit("dependencies", ctx.dependencies.map((d) => ({ ...d })));
      break;
    case "excluded":
      setExcluded(msg.names);
      emit("excluded", [...ctx.excluded]);
      break;
    case "obs-scene":
      emit("obs:scene", msg.scene || null);
      break;
    case "obs-game":
      emit("obs:game", msg.game || null);
      break;
    case "home-action":
      emit("home:action", String(msg.action || ""));
      break;
    case "connected":
      ctx.broadcaster = msg.broadcaster;
      emit("connected", msg.broadcaster);
      break;
    case "http":
      handleHttp(msg);
      break;
    case "stop":
      try {
        if (plugin && typeof plugin.stop === "function") await plugin.stop();
      } catch (err) {
        log("Erreur à l'arrêt :", err.message);
      }
      process.exit(0);
  }
});

// Mémoire et temps processeur utilisés, affichés sur le tableau de bord de l'accueil (toutes les 5 s).
const sendStats = () => {
  const c = process.cpuUsage(), m = process.memoryUsage();
  send({ type: "stats", rss: m.rss, heap: m.heapTotal, cpu: c.user + c.system });
};
setInterval(sendStats, 5000).unref();
setTimeout(sendStats, 1500).unref();

// Le serveur a disparu (plantage) : on s'arrête aussi.
process.on("disconnect", () => process.exit(0));
process.on("uncaughtException", (err) => {
  log("Erreur fatale :", err.stack || err.message);
  process.exit(1);
});
process.on("unhandledRejection", (err) => log("Erreur non gérée :", (err && err.message) || String(err)));
