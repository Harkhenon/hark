// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Serveur local de Hark! (le cœur) : connexion Twitch, EventSub, accueil, panel et gestion des plugins.
// Le chat, les alertes, les commandes, le dernier follower / sub… sont des plugins (dossier plugins/).
// Aucune dépendance npm. Tourne sous Deno 2.9+ (moteur fourni dans runtime/, plugins isolés sans réseau).
// Sous Node.js, le cœur démarre mais les plugins ne se lancent pas (Node ne sait pas leur couper le réseau).
//
// Démarrage : deno run --no-prompt --no-remote -A server.js   (ou double-clic sur start.bat)
// Puis ouvrir http://localhost:3000 pour connecter le compte Twitch (une seule fois).

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { readJson, writeJson } = require("./core/files");
const { createSupporters } = require("./core/supporters");
const { createPluginManager, RENAMED_PLUGINS, EVENT_TYPES } = require("./core/plugins");
const { createThemeManager } = require("./core/themes");
const { migrate } = require("./core/migrate");
const { createObsClient } = require("./core/obs");
const { createGameWatch, CHOICES: GAME_CHOICES } = require("./core/game");
const { createTwitch } = require("./core/twitch");
const { createChat } = require("./core/chat");
const { createUpdateChecker } = require("./core/updates");
const { createUpdater } = require("./core/updater");
const { createCrashGuard } = require("./core/crash");
const { createHarkScenes, itemFor, AUTO, AUTO_VERTICAL } = require("./core/hark-scenes");
const { createStats } = require("./core/stats");
const { createAutoBackup } = require("./core/auto-backup");
const { createExcluded } = require("./core/excluded");
const { createLiveHistory } = require("./core/live-history");
const { createChannelStats } = require("./core/channel-stats");
const { createHttp } = require("./core/http");
const { createAddresses, pluginIdOfPath, LEGACY_ROUTES } = require("./core/addresses");
const { createPages } = require("./core/pages");
const { createLog } = require("./core/log");

const DIR = __dirname; // fichiers de l'application (pages, scripts)

// Dossier des données de l'utilisateur (réglages, connexion Twitch, médias…) :
// - variable d'environnement HARK_DATA si elle est définie ;
// - sinon le dossier de server.js s'il contient déjà un config.json (installation « à la main », mode portable) ;
// - sinon le dossier utilisateur du système, qui survit aux mises à jour de Hark!.
function resolveDataDir() {
  if (process.env.HARK_DATA) return path.resolve(process.env.HARK_DATA);
  if (fs.existsSync(path.join(DIR, "config.json"))) return DIR;
  if (process.platform === "win32") return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Hark");
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "Hark");
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "hark");
}
const DATA_DIR = resolveDataDir();
fs.mkdirSync(DATA_DIR, { recursive: true });

const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const TOKENS_FILE = path.join(DATA_DIR, "tokens.json");
// Fichiers texte pour OBS écrits par les plugins : dossier « output » à la racine de Hark!.
const ROOT_DIR = path.join(DIR, "..");
const OUTPUT_DIR = path.join(ROOT_DIR, "output");
// Pages : un dossier par page dans server/ (HTML, CSS et JS séparés).
const ASSETS_DIR = path.join(DIR, "assets"); // pages : un dossier par page (html, css, js)

const config = readJson(CONFIG_FILE, {}); // facultatif : port, et clientId/clientSecret pour une application Twitch personnelle
const PORT = Number(process.env.PORT) || config.port || 3000;

// Application Twitch « Hark! » (type Public) : son identifiant peut être publié, il n'y a pas de clé secrète.
// Un config.json avec clientId + clientSecret (application personnelle) reste prioritaire.
const PUBLIC_CLIENT_ID = "yamilzvol0dkmev929xjogm27nxg1t"; // application Twitch « Hark » (type Public)
const CLIENT_ID = config.clientId || process.env.HARK_CLIENT_ID || PUBLIC_CLIENT_ID;
const CLIENT_SECRET = config.clientSecret || "";
// Dossiers dont les fichiers CSS et JS sont servis en /assets/<page>/<fichier>.
const ASSET_PAGES = new Set(["shell", "panel", "home", "theme", "scene"]);
const ASSET_TYPES = { ".css": "text/css", ".js": "application/javascript", ".svg": "image/svg+xml" };

const APP_VERSION = readJson(path.join(ROOT_DIR, "package.json"), {}).version || "?";

// Journal : console et server.log, avec rotation (core/log.js).
const LOG_FILE = path.join(DATA_DIR, "server.log");
const PREVIOUS_LOG_FILE = path.join(DATA_DIR, "server-precedent.log");
const journal = createLog({ file: LOG_FILE, previousFile: PREVIOUS_LOG_FILE });
const log = journal.log;

// Lancé par le script OBS : le serveur s'arrête tout seul quand OBS se ferme (même en cas de plantage).
const PARENT_PID = Number(process.env.HARK_PARENT_PID) || 0;
if (PARENT_PID) {
  setInterval(() => {
    try {
      process.kill(PARENT_PID, 0); // ne tue rien : vérifie seulement que le processus existe
    } catch (err) {
      if (err.code === "ESRCH") {
        log("OBS est fermé : arrêt du serveur.");
        process.exit(0);
      }
    }
  }, 5000).unref();
}

// Erreur fatale : notée dans plantages.log, puis le lanceur relance Hark! (3 fois en 5 minutes au plus).
const LAUNCHER = process.env.HARK_LAUNCHER || "";
const crashGuard = createCrashGuard({
  dataDir: DATA_DIR, serverDir: DIR, launcher: LAUNCHER, logFile: LOG_FILE,
  version: APP_VERSION,
});
process.on("uncaughtException", (err) => {
  log("Erreur fatale :", err.stack || err.message);
  journal.flush(); // plantage au démarrage : les premières lignes vont quand même dans server.log
  let restart = false;
  try { restart = crashGuard.record(err); } catch { /* ne jamais planter ici */ }
  if (restart) log("Hark! va redémarrer tout seul.");
  else if (LAUNCHER) log("Hark! a planté plusieurs fois de suite : il reste arrêté. Relance-le, et signale le problème depuis À propos.");
  process.exit(1);
});
// Une promesse en échec oubliée ne doit pas arrêter Hark! (Node et Deno s'arrêtent par défaut).
process.on("unhandledRejection", (err) => log("Erreur non gérée :", (err && (err.stack || err.message)) || String(err)));

// ---------------------------------------------------------------------------
// Réglages des plugins et événements en direct des pages du cœur
// ---------------------------------------------------------------------------

// Pages du cœur ouvertes (panel) prévenues en direct (liste des plugins).
const eventClients = new Set();

function broadcast(event, value) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(value)}\n\n`;
  for (const client of eventClients) client.write(payload);
}

// Adresses et origines (core/addresses.js), réponses et contrôles communs (core/http.js).
const addresses = createAddresses({ port: PORT });
const HOME = addresses.home; // http://localhost:<port>
const web = createHttp({ port: PORT, home: HOME, log });
const { send, sendPage, redirect } = web;

// Consommation et activité, pour le tableau de bord (core/stats.js).
const stats = createStats({ pluginStats: () => pluginManager.stats() });

// Compte Twitch du streamer (core/twitch.js) et messages de Hark! dans le chat (core/chat.js).
const twitch = createTwitch({
  tokensFile: TOKENS_FILE, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, port: PORT, eventTypes: EVENT_TYPES, log,
  wantedEvents: () => pluginManager.wantedEvents(),
  onConnected: (user) => pluginManager.setBroadcaster(user),
  onEvent: (type, e) => {
    if (type === "channel.chat.message" && chat.isOwn(e)) return;
    stats.countEvent(type, e);
    liveHistory.onEvent(type, e);
    pluginManager.dispatchEvent(type, e);
  },
});
const chat = createChat({
  dataDir: DATA_DIR, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, twitch, log,
  onChange: (state) => broadcast("bot", state),
});

// Spectateurs, followers et abonnés de la chaîne, pour l'accueil (core/channel-stats.js).
const channelStats = createChannelStats({ twitch });

// Historique des lives : durée, spectateurs, followers (core/live-history.js).
const liveHistory = createLiveHistory({ dataDir: DATA_DIR, twitch, log, isExcluded: (...names) => excluded.has(...names) });

// Bots et pseudos exclus, communs à Hark! et à ses outils (core/excluded.js).
const excluded = createExcluded({ dataDir: DATA_DIR, log, onChange: () => pluginManager.excludedChanged() });

// Sauvegarde automatique des réglages, une par jour (core/auto-backup.js).
const autoBackup = createAutoBackup({ dataDir: DATA_DIR, version: APP_VERSION, log });

// Tipeurs (« À propos ») : liste publique de Tipeee relue au lancement, dernière liste connue sinon.
const supporters = createSupporters({ file: path.join(DATA_DIR, "supporters.json"), log });

// Connexion à OBS (obs-websocket) : lecture, et pilotage par les plugins si le streamer l'autorise. Voir core/obs.js.
// Scène d'OBS changée : les plugins qui changent de version selon la scène préviennent leurs pages.
const obs = createObsClient({ file: path.join(DATA_DIR, "obs.json"), log, onScene: (scene) => {
  try { pluginManager.sceneChanged(scene); } catch {} // (pas encore créé au tout début)
  try { harkScenes.follow(scene); } catch {} // la scène automatique change de mise en page, après son délai
}, onConnected: refreshObsAfterUpdate, liveStartedAt });

// Jeu capturé par OBS, transmis par hark.lua (core/game.js) : seulement quand c'est OBS qui a lancé Hark!.
const game = createGameWatch({ serverDir: DIR, choices: path.join(DATA_DIR, GAME_CHOICES), enabled: LAUNCHER === "obs", log, onChange: (g) => {
  broadcast("game", g);
  try { pluginManager.gameChanged(g); } catch {} // (pas encore créé au tout début)
  broadcast("hark-scene", { id: null }); // overlays placés autrement quand un jeu est détecté
} });

// Après une mise à jour de Hark! : OBS garde ouvertes les pages de ses sources, avec les anciens fichiers.
// À la première connexion à OBS dans une nouvelle version, on actualise une fois les sources de Hark!.
async function refreshObsAfterUpdate() {
  const file = path.join(DATA_DIR, "obs-refresh.json");
  const done = readJson(file, {});
  if (done.version === APP_VERSION) return;
  const ours = new RegExp("^https?://([a-z0-9-]+\\.)?(localhost|127\\.0\\.0\\.1):" + PORT + "(/|$)", "i");
  const n = await obs.refreshBrowserSources((url) => ours.test(url));
  try { writeJson(file, { version: APP_VERSION, at: new Date().toISOString() }); } catch {}
  if (n) log(`OBS : ${n} source(s) de Hark! actualisée(s) après la mise à jour en ${APP_VERSION}.`);
}

// Avis de mise à jour (voir core/updates.js) : activer / désactiver, vérifier maintenant.
// HARK_UPDATE_URL / HARK_UPDATE_TEST_KEY : fausse Release et clé de test (tests automatiques seulement).
const updates = createUpdateChecker({
  file: path.join(DATA_DIR, "updates.json"),
  url: process.env.HARK_UPDATE_URL || readJson(path.join(ROOT_DIR, "package.json"), {}).harkUpdateUrl || "",
  current: APP_VERSION,
  log,
  onChange: () => broadcast("update", updateState()),
});
updates.start();
// Live en cours d'après Twitch, ou null. Lance une erreur si Twitch ne répond pas.
async function currentLive() {
  const user = twitch.user();
  if (!user) return null;
  const r = await twitch.helix("GET", "/streams?user_id=" + encodeURIComponent(user.id));
  return (Array.isArray(r && r.data) && r.data[0]) || null;
}
async function isLive() { return !!(await currentLive()); }
async function liveStartedAt() { return Date.parse((await currentLive())?.started_at) || null; }

// Mise à jour en un clic (voir core/updater.js).
const updater = createUpdater({
  rootDir: ROOT_DIR,
  checker: updates,
  keys: [...require("./core/update-key"), ...(process.env.HARK_UPDATE_TEST_KEY ? [process.env.HARK_UPDATE_TEST_KEY] : [])],
  log,
  onChange: () => broadcast("update", updateState()),
  beforeInstall: async () => pluginManager.stopAll(),
  // En live ? (la mise à jour coupe les overlays quelques secondes : l'accueil demande confirmation)
  isLive,
});
const updateState = () => ({ ...updates.state(), updater: updater.state() });

const pluginManager = createPluginManager({
  excluded: () => excluded.list(),
  pageOnAir: overlayOnAir,
  currentGame: () => game.status().game,
  rootDir: ROOT_DIR,
  dataDir: DATA_DIR,
  outputDir: OUTPUT_DIR,
  port: PORT,
  log,
  helix: twitch.helix,
  sendChat: chat.send,
  obs,
  onPluginsChanged: () => {
    clearTimeout(pluginsChangedTimer);
    pluginsChangedTimer = setTimeout(() => {
      twitch.syncSubscriptions();
      broadcast("plugins", pluginManager.list());
      broadcast("hark-scene", { id: null }); // un outil activé / désactivé : les scènes Hark! se recalculent
    }, 300);
  },
});
let pluginsChangedTimer = null;

// --- Scène Hark! : plusieurs overlays dans une seule source plein écran (core/hark-scenes.js) ---------------------
const harkScenes = createHarkScenes({ dataDir: DATA_DIR, onAutoScene: () => broadcast("hark-scene", { id: AUTO }) });

// Page d'un outil à l'antenne dans OBS : dans sa propre source, ou dans une Scène Hark! (et pas masquée). null : inconnu.
function overlayOnAir(id, page) {
  const catalog = pluginManager.catalog(), playing = !!game.status().game;
  const inLayout = (l) => !!l && l.items.some((it) => it.plugin === id && it.page.split("?")[0] === page && !itemFor(it, playing).hidden);
  return obs.pageOnAir((url) => {
    const own = addresses.matchHarkUrl(url, catalog);
    if (own) return own.plugin === id && own.page.split("?")[0] === page;
    if (!url.startsWith(HOME + "/scene/")) return false;
    let scene;
    try { scene = decodeURIComponent(url.slice((HOME + "/scene/").length).split(/[?#]/)[0]); } catch { return false; }
    if (scene === AUTO_VERTICAL) return inLayout(harkScenes.verticalOf(harkScenes.forScene(harkScenes.autoScene())));
    return inLayout(scene === AUTO ? harkScenes.forScene(harkScenes.autoScene()) : harkScenes.get(scene));
  });
}

const themeManager = createThemeManager({
  rootDir: ROOT_DIR,
  dataDir: DATA_DIR,
  log,
  onChanged: (appearance) => broadcast("appearance", appearance),
});

// Accueil et panel (core/pages.js).
const pages = createPages({
  assetsDir: ASSETS_DIR, port: PORT, version: APP_VERSION, pluginManager, themeManager, supporters,
  session: () => {
    const { connected, login, missing, eventSub } = twitch.state();
    return { login: connected ? login : null, missing: connected ? missing : [], eventSub };
  },
});

// Événements en direct des pages du cœur (voir broadcast).
function liveEvents(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    ...web.corsHeaders(res),
    Connection: "keep-alive",
  });
  res.write("retry: 3000\n\n");
  eventClients.add(res);
  const ping = setInterval(() => res.write(": ping\n\n"), 25000);
  req.on("close", () => {
    clearInterval(ping);
    eventClients.delete(res);
  });
}

// Routes : { exact: { adresse: (req, res, url) }, under: { début d'adresse: (req, res, suite, url) } }.
const shared = {
  http: web, home: HOME, port: PORT, version: APP_VERSION, rootDir: ROOT_DIR, serverDir: DIR, dataDir: DATA_DIR, assetsDir: ASSETS_DIR,
  logFile: LOG_FILE, previousLogFile: PREVIOUS_LOG_FILE, launcher: LAUNCHER, matchHarkUrl: addresses.matchHarkUrl,
  log, broadcast, crashGuard, stats, channelStats, twitch, chat, obs, game, updates, updater, updateState, pluginManager, themeManager, harkScenes, autoBackup, liveHistory, excluded, isLive,
};
const themeRoutes = require("./routes/themes")(shared);
const routes = [
  { exact: { "/": (req, res) => sendPage(res, pages.home), "/panel": (req, res) => sendPage(res, pages.panel), "/api/events": liveEvents }, under: {} },
  themeRoutes,
  require("./routes/plugins")(shared),
  require("./routes/obs")(shared),
  require("./routes/scenes")(shared),
  require("./routes/bilan")(shared),
  require("./routes/rehearsal")(shared),
  require("./routes/twitch")(shared),
  require("./routes/system")(shared),
];
const exact = Object.assign({}, ...routes.map((r) => r.exact));
const under = Object.assign({}, ...routes.map((r) => r.under));

// Adresse complète d'une page de plugin (/plugins/<id>/…), sur l'origine de ce plugin.
const pluginUrl = (p) => pluginManager.originOf(pluginIdOfPath(p)) + p;

// Outils communs du cœur pour les pages des plugins : /core/client.js (et son relais /core/events-worker.js), /core/forms.js…
const JS = "application/javascript";
const CORE_ASSETS = {
  "client.js": JS, "events-worker.js": JS, "live.js": JS, "forms.js": JS, "color.js": JS, "forms.css": "text/css", "oat.css": "text/css", "icons.css": "text/css", "appearance.js": JS, "details.js": JS,
  "alerts.js": JS, "alerts.css": "text/css", "alerts-panel.js": JS, "template.js": JS,
};

const handler = async (req, res) => {
  const host = String(req.headers.host || "").toLowerCase();
  if (!addresses.isAllowedHost(host)) {
    return send(res, 403, "text/plain", "Accès refusé : utilise http://localhost:" + PORT);
  }
  const hostName = host.replace(/:\d+$/, "");
  res.harkOrigin = addresses.isHarkOrigin(req.headers.origin) ? req.headers.origin : null;
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    // Outils communs pour les pages des plugins (réglages, événements en direct, formulaires).
    if (url.pathname.startsWith("/core/")) {
      const name = url.pathname.slice(6);
      if (!Object.hasOwn(CORE_ASSETS, name)) return send(res, 404, "text/plain", "Introuvable");
      return send(res, 200, CORE_ASSETS[name], fs.readFileSync(path.join(ASSETS_DIR, "core", name), "utf8"));
    }

    // Thème actif : styles, images et polices, aussi pour les onglets des plugins (voir serveTheme).
    if (url.pathname.startsWith("/theme/")) return themeRoutes.serveTheme(req, res, url);

    // Origine d'un plugin (http://<id>.localhost) : uniquement ses propres pages, réglages et API.
    const pluginHost = addresses.pluginOfHost(host);
    const pathPlugin = pluginIdOfPath(url.pathname);
    // Plugin renommé : ses anciennes adresses (sources OBS déjà configurées) mènent au nouveau.
    if (pathPlugin && Object.hasOwn(RENAMED_PLUGINS, pathPlugin)) {
      const newId = RENAMED_PLUGINS[pathPlugin];
      return redirect(res, pluginUrl(`/plugins/${newId}` + url.pathname.slice(`/plugins/${pathPlugin}`.length)) + url.search);
    }
    if (pluginHost) {
      if (pathPlugin !== pluginHost) return redirect(res, pathPlugin ? pluginUrl(url.pathname) + url.search : HOME + req.url);
      // Une modification ne peut venir que des pages de ce plugin (ou d'OBS, sans origine).
      if (req.method !== "GET" && req.method !== "HEAD" && req.headers.origin && req.headers.origin !== pluginManager.originOf(pluginHost)) {
        return send(res, 403, "text/plain", "Action réservée aux pages de cet outil");
      }
      return await pluginManager.handleHttp(req, res, url, web);
    }
    if (url.pathname.startsWith("/plugins/")) {
      return pathPlugin ? redirect(res, pluginUrl(url.pathname) + url.search) : send(res, 404, "text/plain", "Introuvable");
    }

    // Pages du cœur : toujours sur http://localhost.
    if (hostName !== "localhost" && (url.pathname === "/" || url.pathname === "/panel")) return redirect(res, HOME + req.url);
    // Toute modification du cœur venant d'une autre page (un plugin, un site web) est refusée.
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers.origin && req.headers.origin !== HOME) {
      return send(res, 403, "text/plain", "Action réservée aux pages de Hark!");
    }
    // Anciennes adresses des modules devenus des plugins (sources OBS déjà configurées).
    if (Object.hasOwn(LEGACY_ROUTES, url.pathname)) return redirect(res, pluginUrl(LEGACY_ROUTES[url.pathname]) + url.search);
    // Anciens fichiers du dossier media/ (images et sons des alertes, déplacés dans le plugin Alertes).
    if (url.pathname.startsWith("/media/")) return redirect(res, pluginUrl("/plugins/alertes/media/" + url.pathname.slice(7)));

    // Pages et actions du cœur, rangées par sujet dans routes/ : adresse exacte, sinon début d'adresse (« /api/obs/ »).
    if (Object.hasOwn(exact, url.pathname)) return await exact[url.pathname](req, res, url);
    const start = Object.keys(under).find((p) => url.pathname.startsWith(p));
    if (start) return await under[start](req, res, url.pathname.slice(start.length), url);

    // CSS et JS des pages : /assets/<page>/<fichier>.css|.js, uniquement dans les dossiers prévus.
    if (url.pathname.startsWith("/assets/")) {
      const [, , page, name = ""] = url.pathname.split("/");
      const type = ASSET_TYPES[path.extname(name).toLowerCase()];
      const file = path.join(ASSETS_DIR, page || "", path.basename(name));
      if (!ASSET_PAGES.has(page) || !type || !fs.existsSync(file)) return send(res, 404, "text/plain", "Introuvable");
      return send(res, 200, type, fs.readFileSync(file, "utf8"));
    }

    return send(res, 404, "text/plain", "Introuvable");
  } catch (err) {
    log("Erreur :", err.message);
    return send(res, 500, "text/plain", err.message);
  }
};

// Écoute uniquement sur cet ordinateur (IPv4 et IPv6), jamais sur le réseau local.
const server = http.createServer(handler);
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") log(`Le port ${PORT} est déjà utilisé (serveur déjà lancé ?).`);
  else log("Erreur serveur :", err.message);
  process.exit(1);
});

// « localhost » peut désigner ::1 (IPv6) : on écoute aussi dessus, si IPv6 est disponible.
const server6 = http.createServer(handler);
server6.on("error", (err) => {
  if (err.code === "EADDRINUSE") log(`Le port ${PORT} est déjà utilisé en IPv6 (serveur déjà lancé ?).`);
  // Pas d'IPv6 sur cette machine : IPv4 suffit.
});

server.listen(PORT, "127.0.0.1", () => {
  server6.listen(PORT, "::1");
  // Nouveau journal à chaque lancement ; celui d'avant est gardé (utile après un plantage, pour le signalement).
  journal.start();
  crashGuard.start();
  log(`API démarrée sur http://localhost:${PORT}`);
  // Sans Deno, les plugins ne peuvent pas être isolés du réseau : ils ne se lancent pas (voir plugin-process.js).
  if (typeof Deno === "undefined" && process.env.HARK_TEST_NODE_PLUGINS !== "1") {
    log("Hark! tourne sans Deno : les plugins ne se lanceront pas. Lance Hark! avec start.bat, start.sh ou depuis OBS.");
  }
  migrate(DATA_DIR, log); // données d'avant les plugins -> dossiers des plugins (une seule fois)
  pluginManager.scan();
  twitch.start();
  obs.connect();
  game.start();
  updater.start();
  supporters.refresh();
  autoBackup.start();
  liveHistory.start();
});

// Les plugins s'arrêtent avec le serveur (ils le font aussi seuls s'il plante).
process.on("exit", () => { obs.stop(); pluginManager.stopAll(); });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));
