// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Serveur local de Hark! (le cœur) : connexion Twitch, EventSub, accueil, panel et gestion des plugins.
// Le chat, les alertes, les commandes, le dernier follower / sub… sont des plugins (dossier plugins/).
// Aucune dépendance npm. Tourne sous Deno 2.9+ (moteur fourni dans runtime/, plugins isolés sans réseau),
// ou sous Node.js 22+ en ancien mode (plugins isolés, mais avec accès au réseau).
//
// Démarrage : deno run --no-prompt --no-remote -A server.js   (ou double-clic sur start.bat)
// Puis ouvrir http://localhost:3000 pour connecter le compte Twitch (une seule fois).

const http = require("http");
const fs = require("fs");
const path = require("path");

const os = require("os");
const crypto = require("crypto");
const { sanitizeSettings } = require("./core/settings");
const { createSupporters, TIPEEE_PAGE } = require("./core/supporters");
const { createPluginManager, RENAMED_PLUGINS, EVENT_TYPES } = require("./core/plugins");
const { createThemeManager } = require("./core/themes");
const { migrate } = require("./core/migrate");
const { createObsClient } = require("./core/obs");
const { createChatBot } = require("./core/chat-bot");
const { createIrcSender } = require("./core/chat-irc");
const { TEST_TYPES, makeTestEvent } = require("./core/test-events");
const { createBackup, restoreBackup, checkBackup } = require("./core/backup");
const { createUpdateChecker } = require("./core/updates");
const { createUpdater } = require("./core/updater");
const { createCrashGuard } = require("./core/crash");
const { createHarkScenes, FORMATS: SCENE_FORMATS, formatOf } = require("./core/hark-scenes");
const { buildReport } = require("./core/report");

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
const PANEL_FILE = path.join(ASSETS_DIR, "panel", "panel.html");

const config = readJson(CONFIG_FILE, {}); // facultatif : port, et clientId/clientSecret pour une application Twitch personnelle
const PORT = Number(process.env.PORT) || config.port || 3000;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

// Application Twitch « Hark! » (type Public) : son identifiant peut être publié, il n'y a pas de clé secrète.
// Un config.json avec clientId + clientSecret (application personnelle) reste prioritaire.
const PUBLIC_CLIENT_ID = "yamilzvol0dkmev929xjogm27nxg1t"; // application Twitch « Hark » (type Public)
const CLIENT_ID = config.clientId || process.env.HARK_CLIENT_ID || PUBLIC_CLIENT_ID;
const CLIENT_SECRET = config.clientSecret || "";
// Avec une clé secrète : connexion classique (redirection vers /callback).
// Sans : connexion par code à saisir sur twitch.tv/activate (« Device Code Flow »).
const USE_DEVICE_FLOW = !CLIENT_SECRET;
// Dossiers dont les fichiers CSS et JS sont servis en /assets/<page>/<fichier>.
const ASSET_PAGES = new Set(["shell", "panel", "home", "theme", "scene"]);
const ASSET_TYPES = { ".css": "text/css", ".js": "application/javascript", ".svg": "image/svg+xml" };
// Autorisations demandées à Twitch. En ajouter une impose de reconnecter le compte (lien sur l'accueil).
const SCOPES = [
  "moderator:read:followers",   // follows
  "channel:read:subscriptions", // subs, resubs, subs offerts
  "bits:read",                  // cheers (bits)
  "channel:read:redemptions",   // points de chaîne
  "user:read:chat",             // commandes : lecture du chat
  "user:write:chat",            // commandes : réponses dans le chat
];
// Demandées à la connexion, mais jamais signalées comme manquantes : seules des options s'en servent.
const OPTIONAL_SCOPES = [
  "chat:edit",                  // messages « /me » (chat IRC), option du bot du chat
  "moderator:manage:shoutouts", // shoutout officiel de Twitch (plugin Raids)
  "channel:manage:broadcast",   // titre, catégorie, tags… de la chaîne (plugin Infos de stream)
];
const ALL_SCOPES = [...SCOPES, ...OPTIONAL_SCOPES];
const hasScope = (scope) => !!(tokens && Array.isArray(tokens.scope) && tokens.scope.includes(scope));

let tokens = readJson(TOKENS_FILE, null);
let broadcaster = null; // { id, login }
let eventSubStatus = "déconnecté";

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.writeFileSync(file + ".tmp", JSON.stringify(value, null, 2));
  fs.renameSync(file + ".tmp", file);
}

// Écrit dans la console et dans server.log (utile quand le serveur est lancé par OBS, sans fenêtre).
const LOG_FILE = path.join(DATA_DIR, "server.log");
const PREVIOUS_LOG_FILE = path.join(DATA_DIR, "server-precedent.log");

function log(...args) {
  const line = `[${new Date().toLocaleTimeString("fr-FR")}] ` +
    args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + "\n");
}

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
  version: readJson(path.join(ROOT_DIR, "package.json"), {}).version || "?",
});
process.on("uncaughtException", (err) => {
  log("Erreur fatale :", err.stack || err.message);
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

// Autorisations qui manquent au token actuel (compte connecté avant l'ajout d'une fonctionnalité).
function missingScopes() {
  if (!tokens) return SCOPES;
  const granted = Array.isArray(tokens.scope) ? tokens.scope : [];
  return SCOPES.filter((s) => !granted.includes(s));
}

function readBody(req, limit = 200000) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > limit) {
        reject(new Error("Requête trop volumineuse"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

// ---------------------------------------------------------------------------
// OAuth Twitch
// ---------------------------------------------------------------------------

async function exchangeCode(code) {
  const res = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      code,
      grant_type: "authorization_code",
      redirect_uri: REDIRECT_URI,
    }),
  });
  if (!res.ok) throw new Error(`Échange du code refusé (${res.status}) : ${await res.text()}`);
  tokens = await res.json();
  writeJson(TOKENS_FILE, tokens);
}

let refreshing = null;
function refreshTokens() {
  if (!refreshing) refreshing = doRefreshTokens().finally(() => { refreshing = null; });
  return refreshing;
}
async function doRefreshTokens() {
  if (!tokens?.refresh_token) throw new Error("Non connecté à Twitch");
  const res = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      // Application publique (connexion par code) : pas de clé secrète au rafraîchissement.
      ...(CLIENT_SECRET ? { client_secret: CLIENT_SECRET } : {}),
      refresh_token: tokens.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    if (res.status !== 400 && res.status !== 401) throw new Error(`Twitch ne répond pas au rafraîchissement du token (${res.status}), nouvel essai plus tard.`);
    tokens = null;
    fs.rmSync(TOKENS_FILE, { force: true });
    throw new Error("Rafraîchissement du token impossible, reconnecte-toi sur http://localhost:" + PORT);
  }
  tokens = await res.json();
  writeJson(TOKENS_FILE, tokens);
  log("Token rafraîchi.");
}

// Connexion par code (Device Code Flow) : le serveur demande un code à Twitch, l'utilisateur
// le valide sur twitch.tv/activate, et le serveur interroge Twitch jusqu'à recevoir le token.
let deviceAuth = null; // { userCode, verificationUri, expiresAt, status: "pending" | "done" | "error", error }
const oauthStates = new Map(); // connexion classique : valeur « state » -> expiration

async function startDeviceAuth() {
  if (deviceAuth?.status === "pending" && Date.now() < deviceAuth.expiresAt - 30000) return deviceAuth;
  const res = await fetch("https://id.twitch.tv/oauth2/device", {
    method: "POST",
    body: new URLSearchParams({ client_id: CLIENT_ID, scopes: ALL_SCOPES.join(" ") }),
  });
  if (!res.ok) throw new Error(`Twitch a refusé la demande de code (${res.status}) : ${await res.text()}`);
  const d = await res.json();
  const auth = {
    userCode: d.user_code,
    verificationUri: d.verification_uri,
    expiresAt: Date.now() + d.expires_in * 1000,
    status: "pending",
    error: null,
  };
  deviceAuth = auth;
  pollDeviceToken(auth, d.device_code, Math.max(1, d.interval || 5));
  return auth;
}

async function pollDeviceToken(auth, deviceCode, intervalSec) {
  while (deviceAuth === auth && auth.status === "pending") {
    await new Promise((r) => setTimeout(r, intervalSec * 1000));
    if (Date.now() > auth.expiresAt) {
      Object.assign(auth, { status: "error", error: "Le code a expiré. Recommence la connexion." });
      return;
    }
    try {
      const res = await fetch("https://id.twitch.tv/oauth2/token", {
        method: "POST",
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          scopes: ALL_SCOPES.join(" "),
          device_code: deviceCode,
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        tokens = body;
        writeJson(TOKENS_FILE, tokens);
        auth.status = "done";
        log("Compte Twitch connecté (connexion par code).");
        if (ws) { ws.onclose = null; ws.close(); ws = null; }
        await start();
        return;
      }
      const reason = String(body.message || "");
      if (reason === "authorization_pending") continue;
      if (reason === "slow_down") { intervalSec += 5; continue; }
      Object.assign(auth, {
        status: "error",
        error: reason === "authorization_denied" ? "Connexion refusée sur Twitch." : "Erreur Twitch : " + (reason || res.status),
      });
      return;
    } catch (err) {
      log("Connexion par code :", err.message); // coupure réseau : on réessaie
    }
  }
}

// opts (compte bot) : { title, intro, statusUrl, retryUrl, back }
function devicePage(auth, nonce, opts = {}) {
  const code = escapeHtml(auth.userCode);
  const link = escapeHtml(auth.verificationUri);
  const statusUrl = opts.statusUrl || "/api/auth/status";
  const retryUrl = opts.retryUrl || "/auth";
  const back = opts.back || "/";
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hark! — ${escapeHtml(opts.title || "Connexion Twitch")}</title>
<style>
  body { margin:0; min-height:100vh; display:grid; place-items:center; font-family:"Segoe UI",Inter,Roboto,Arial,sans-serif;
         color:#efeff1; background: radial-gradient(900px 450px at 20% -10%, #9147ff33, transparent 60%), #0e0e10; }
  .box { background:#18181b; border:1px solid #2f2f35; border-radius:16px; padding:32px 36px; max-width:460px; text-align:center; }
  h1 { margin:0 0 6px; font-size:26px; } h1 span { color:#bf94ff; }
  p { color:#adadb8; line-height:1.5; }
  .code { font: 800 40px Consolas, monospace; letter-spacing: 6px; color:#fff; background:#0e0e10; border:1px dashed #9147ff;
          border-radius:12px; padding:14px 10px; margin:18px 0; user-select:all; }
  a.btn { display:inline-block; padding:12px 20px; border-radius:10px; font-weight:700; color:#fff; text-decoration:none;
          background:linear-gradient(135deg,#9147ff,#772ce8); box-shadow:0 6px 20px #9147ff55; }
  #state { margin-top:18px; font-size:14px; }
  .err { color:#ff6b6b; } a { color:#bf94ff; }
  .tip { text-align:left; background:#2a1d3f; border:1px solid #9147ff66; border-radius:10px; padding:10px 14px; font-size:14px; color:#e5dcff; }
  .copy { margin-left:8px; padding:12px 16px; border-radius:10px; border:1px solid #3d3d45; background:#1f1f23; color:#efeff1; font-weight:700; cursor:pointer; }
</style></head><body><div class="box">
<h1>Hark<span>!</span> — ${escapeHtml(opts.title || "Connexion Twitch")}</h1>
${opts.intro || "<p>Clique sur le bouton, connecte-toi à Twitch si besoin, puis vérifie que ce code s'affiche et valide :</p>"}
<div class="code">${code}</div>
<a class="btn" href="${link}" target="_blank" rel="noopener">Ouvrir Twitch pour valider</a>${opts.copyLink ? `<button class="copy" id="copy-link" data-link="${link}">Copier le lien</button>` : ""}
<p id="state">⏳ En attente de ta validation sur Twitch…</p>
</div>
<script nonce="${nonce}">
const state = document.getElementById("state");
const copyBtn = document.getElementById("copy-link");
if (copyBtn) copyBtn.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(copyBtn.dataset.link); copyBtn.textContent = "✓ Copié"; } catch { copyBtn.textContent = "Copie impossible"; }
});
const timer = setInterval(async () => {
  try {
    const s = await fetch(${JSON.stringify(statusUrl)}).then(r => r.json());
    if (s.status === "done") { clearInterval(timer); state.textContent = "✓ Compte connecté ! Retour à l'accueil…"; setTimeout(() => location.href = ${JSON.stringify(back)}, 1200); }
    else if (s.status === "error") { clearInterval(timer); state.innerHTML = '<span class="err">' + s.error.replace(/[<>&]/g, "") + '</span> <a href=${JSON.stringify(retryUrl)}>Recommencer</a>'; }
  } catch {}
}, 2000);
</script></body></html>`;
}

// Appel à l'API Helix, avec rafraîchissement automatique du token si expiré.
async function helix(method, endpoint, body, retried = false) {
  if (!tokens) throw new Error("Non connecté à Twitch");
  const res = await fetch("https://api.twitch.tv/helix" + endpoint, {
    method,
    headers: {
      "Client-Id": CLIENT_ID,
      Authorization: "Bearer " + tokens.access_token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !retried) {
    await refreshTokens();
    return helix(method, endpoint, body, true);
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`Helix ${method} ${endpoint} -> ${res.status} : ${text}`);
  return text ? JSON.parse(text) : null;
}

// ---------------------------------------------------------------------------
// Récupération initiale + EventSub (temps réel)
// ---------------------------------------------------------------------------

async function start() {
  if (!tokens) {
    log(`Pas encore connecté. Ouvre http://localhost:${PORT} pour lier ton compte Twitch.`);
    return;
  }
  try {
    const users = await helix("GET", "/users");
    broadcaster = { id: users.data[0].id, login: users.data[0].login };
    log(`Connecté en tant que ${broadcaster.login} (${broadcaster.id}).`);
    pluginManager.setBroadcaster({ ...broadcaster, scopes: Array.isArray(tokens.scope) ? tokens.scope : [] });
    if (missingScopes().length) {
      log(`Autorisations manquantes (${missingScopes().join(", ")}) : reconnecte ton compte sur http://localhost:${PORT}`);
    }
    connectEventSub();
  } catch (err) {
    log("Erreur au démarrage :", err.message);
  }
}

let ws = null;
let keepaliveTimer = null;
let eventSubSession = null; // identifiant de la session WebSocket en cours
const subscribedTypes = new Map(); // type d'événement -> identifiant de l'abonnement Twitch

// Abonne la session EventSub aux événements voulus par les plugins actifs et
// retire ceux dont plus personne n'a besoin (plugin désactivé). Appels mis en file.
let syncChain = Promise.resolve();
function syncSubscriptions() {
  syncChain = syncChain.then(async () => {
    if (!eventSubSession || !broadcaster) return;
    const session = eventSubSession;
    const wanted = pluginManager.wantedEvents();
    for (const type of wanted) {
      if (subscribedTypes.has(type) || eventSubSession !== session) continue;
      const def = EVENT_TYPES[type];
      try {
        const r = await helix("POST", "/eventsub/subscriptions", {
          type,
          version: def.version,
          condition: def.condition ? def.condition(broadcaster.id) : { broadcaster_user_id: broadcaster.id },
          transport: { method: "websocket", session_id: session },
        });
        subscribedTypes.set(type, r?.data?.[0]?.id);
        log("EventSub abonné à", type);
      } catch (err) {
        log("EventSub échec pour", type, ":", err.message);
      }
    }
    for (const [type, id] of subscribedTypes) {
      if (wanted.has(type) || eventSubSession !== session) continue;
      subscribedTypes.delete(type);
      try {
        if (id) await helix("DELETE", `/eventsub/subscriptions?id=${encodeURIComponent(id)}`);
        log("EventSub désabonné de", type);
      } catch (err) {
        log("EventSub : désabonnement de", type, "en échec :", err.message);
      }
    }
  }).catch((err) => log("EventSub :", err.message));
  return syncChain;
}

function connectEventSub(url = "wss://eventsub.wss.twitch.tv/ws", isReconnect = false) {
  const socket = new WebSocket(url);
  let keepaliveMs = 30000;

  const armKeepalive = () => {
    clearTimeout(keepaliveTimer);
    keepaliveTimer = setTimeout(() => {
      log("EventSub : plus de keepalive, reconnexion…");
      socket.close();
    }, keepaliveMs + 5000);
  };

  socket.onmessage = async (event) => {
    const msg = JSON.parse(event.data);
    const type = msg.metadata.message_type;
    armKeepalive();

    if (type === "session_welcome") {
      const old = ws;
      ws = socket;
      keepaliveMs = (msg.payload.session.keepalive_timeout_seconds || 30) * 1000;
      armKeepalive();
      eventSubSession = msg.payload.session.id;
      if (isReconnect && old) {
        // Les abonnements suivent la nouvelle session : rien à refaire.
        old.onclose = null;
        old.close();
      } else {
        subscribedTypes.clear();
        await syncSubscriptions();
      }
      eventSubStatus = "connecté";
    } else if (type === "session_reconnect") {
      connectEventSub(msg.payload.session.reconnect_url, true);
    } else if (type === "notification") {
      handleEvent(msg.payload.subscription.type, msg.payload.event);
    } else if (type === "revocation") {
      log("EventSub : abonnement révoqué", msg.payload.subscription.type, msg.payload.subscription.status);
    }
  };

  socket.onclose = () => {
    if (ws !== socket && ws !== null) return; // socket remplacé lors d'un reconnect
    eventSubStatus = "déconnecté";
    clearTimeout(keepaliveTimer);
    ws = null;
    eventSubSession = null;
    subscribedTypes.clear(); // Twitch supprime les abonnements d'une session fermée
    log("EventSub déconnecté, nouvelle tentative dans 5 s.");
    setTimeout(() => connectEventSub(), 5000);
  };
  socket.onerror = () => {};
}

// Les plugins reçoivent les événements qu'ils ont demandés, sauf les messages du chat envoyés
// par Hark! lui-même (réponses des commandes) : un plugin ne se répond jamais à lui-même.
const sentMessages = new Map(); // id des messages envoyés par Hark! -> horodatage

function handleEvent(type, e) {
  for (const [id, t] of sentMessages) if (Date.now() - t > 60000) sentMessages.delete(id);
  if (type === "channel.chat.message" && sentMessages.has(e.message_id)) return;
  if (type === "channel.chat.message") {
    while (sentActions.length && Date.now() - sentActions[0].at > 60000) sentActions.shift();
    const text = String(e.message?.text || "").replace(/^\u0001ACTION |\u0001$/g, "").trim();
    const i = sentActions.findIndex((a) => a.userId === e.chatter_user_id && a.text === text);
    if (i >= 0) { sentActions.splice(i, 1); return; }
  }
  countEvent(type);
  pluginManager.dispatchEvent(type, e);
}

// --- Tableau de bord : consommation et activité, relevées toutes les 5 s -----------------------
// Rien n'est enregistré sur le disque : les compteurs repartent de zéro à chaque démarrage.
const STATS_EVERY = 5000;
const STATS_HISTORY = 60; // 5 minutes de relevés
const eventStats = { total: 0, byType: {}, recent: [] }; // recent : horodatages de la dernière minute

function countEvent(type) {
  eventStats.total++;
  eventStats.byType[type] = (eventStats.byType[type] || 0) + 1;
  eventStats.recent.push(Date.now());
  if (eventStats.recent.length > 5000) eventStats.recent.shift();
}

const cpuTotals = () => os.cpus().reduce((a, c) => {
  const t = c.times;
  a.idle += t.idle;
  a.all += t.user + t.nice + t.sys + t.idle + t.irq;
  return a;
}, { idle: 0, all: 0 });

const sampler = { at: Date.now(), cpus: cpuTotals(), core: process.cpuUsage(), last: null, history: [] };

function takeSample() {
  const now = Date.now();
  const cpus = cpuTotals();
  const core = process.cpuUsage();
  const all = cpus.all - sampler.cpus.all;
  const system = all > 0 ? Math.max(0, Math.min(100, 100 * (1 - (cpus.idle - sampler.cpus.idle) / all))) : 0;
  const coreCpu = Math.min(100, ((core.user - sampler.core.user) + (core.system - sampler.core.system)) / ((now - sampler.at) * 10) / CPU_COUNT);
  Object.assign(sampler, { at: now, cpus, core });
  const plugins = pluginManager.stats();
  const pluginsCpu = plugins.reduce((n, p) => n + p.cpu, 0);
  const pluginsMem = plugins.reduce((n, p) => n + p.memory, 0);
  while (eventStats.recent.length && now - eventStats.recent[0] > 60000) eventStats.recent.shift();
  sampler.last = {
    time: now,
    uptime: Math.round(process.uptime()),
    cpu: { system: round1(system), hark: round1(Math.min(system || 100, coreCpu + pluginsCpu)), core: round1(coreCpu), cores: CPU_COUNT, model: String((os.cpus()[0] || {}).model || "").replace(/\0/g, "").trim() },
    memory: { total: os.totalmem(), free: os.freemem(), core: process.memoryUsage().rss, plugins: pluginsMem },
    plugins: plugins.map((p) => ({ ...p, cpu: round1(p.cpu) })),
    events: { total: eventStats.total, perMinute: eventStats.recent.length, byType: { ...eventStats.byType } },
  };
  sampler.history.push({ t: now, cpu: sampler.last.cpu.system, hark: sampler.last.cpu.hark, mem: sampler.last.memory.core + pluginsMem, events: eventStats.recent.length });
  if (sampler.history.length > STATS_HISTORY) sampler.history.shift();
}
const round1 = (n) => Math.round(n * 10) / 10;
const CPU_COUNT = Math.max(1, os.cpus().length);
setTimeout(takeSample, 1000).unref();
setInterval(takeSample, STATS_EVERY).unref();

// Compte bot du chat (facultatif) et style des messages : voir core/chat-bot.js et core/chat-irc.js.
const chatBot = createChatBot({
  file: path.join(DATA_DIR, "bot.json"),
  styleFile: path.join(DATA_DIR, "chat-style.json"),
  clientId: CLIENT_ID,
  clientSecret: CLIENT_SECRET,
  log,
  onChange: () => broadcast("bot", botState()),
});
const ircSender = createIrcSender({ log });
// Messages /me envoyés par IRC : Twitch ne renvoie pas leur identifiant, on les reconnaît à leur auteur et leur texte.
const sentActions = []; // { userId, text, at }

function botState() {
  return { ...chatBot.state(), streamerCanAction: hasScope("chat:edit"), streamer: broadcaster?.login || null };
}

// Envoi d'un message dans le chat (plugins avec l'autorisation « chat »). Avec le compte bot s'il est
// connecté et activé, sinon (ou s'il ne peut pas écrire) avec le compte du streamer.
async function sendChat(message, replyTo) {
  if (!broadcaster) throw new Error("Compte Twitch non connecté");
  if (!String(message || "").trim()) throw new Error("Message vide");
  if (chatBot.active(broadcaster.id)) {
    const bot = chatBot.user();
    try {
      const r = await sendAs({ bot: true, id: bot.id, login: bot.login }, message, replyTo);
      if (r.sent) return { ...r, sender: bot.login };
      // Refusé par la chaîne (mode followers, slow mode… quand le bot n'est pas modérateur) : on passe par le streamer.
      const why = r.reason || "raison inconnue";
      log(`Bot du chat : message refusé (${why}), envoyé avec ton compte.`);
      chatBot.setError(`Twitch a refusé un message du bot (« ${why} ») : il a été envoyé avec ton compte. Nomme le bot modérateur (/mod ${bot.login}) pour éviter ça.`);
    } catch (err) {
      log("Bot du chat : envoi impossible, message envoyé avec ton compte :", err.message);
      chatBot.setError("Le dernier message n'a pas pu partir avec le bot (" + err.message.slice(0, 160) + ") : il a été envoyé avec ton compte.");
    }
  }
  const r = await sendAs({ bot: false, id: broadcaster.id, login: broadcaster.login }, message, replyTo);
  if (!r.sent) log(`Message de ${broadcaster.login} refusé par Twitch :`, r.reason || "raison inconnue");
  return { ...r, sender: broadcaster.login };
}

// Envoie avec un compte donné, en appliquant le style choisi (préfixe, /me). Le /me passe par IRC ; s'il
// échoue (connexion, autorisation chat:edit absente), le message part normalement, préfixe compris.
async function sendAs(account, message, replyTo) {
  const st = chatBot.style();
  const apply = !account.bot || st.withBot;
  const text = ((apply && st.prefixEnabled ? st.prefix : "") + message).slice(0, 500);
  if (apply && st.action && (account.bot ? chatBot.canAction() : hasScope("chat:edit"))) {
    try {
      const r = await ircAction(account, text, replyTo);
      if (r.sent) {
        sentActions.push({ userId: account.id, text: text.trim(), at: Date.now() });
        if (sentActions.length > 50) sentActions.shift();
      }
      return { sent: r.sent, id: null, reason: r.reason };
    } catch (err) {
      log(`Message /me impossible (${err.message}) : envoyé en message normal.`);
    }
  }
  const res = account.bot
    ? await chatBot.sendMessage(broadcaster.id, text, replyTo)
    : await helix("POST", "/chat/messages", {
      broadcaster_id: broadcaster.id,
      sender_id: broadcaster.id,
      message: text,
      ...(replyTo ? { reply_parent_message_id: replyTo } : {}),
    });
  const result = res?.data?.[0];
  if (result?.message_id) sentMessages.set(result.message_id, Date.now());
  return { sent: !!result?.is_sent, id: result?.message_id || null, reason: result?.drop_reason?.message || null };
}

async function ircAction(account, text, replyTo, retried = false) {
  const token = account.bot ? chatBot.token() : tokens?.access_token;
  try {
    return await ircSender.sendAction({ login: account.login, token, channel: broadcaster.login, text, replyTo });
  } catch (err) {
    if (!err.auth || retried) throw err;
    ircSender.forget(account.login); // jeton expiré : on le rafraîchit et on réessaie une fois
    if (account.bot) await chatBot.refresh(); else await refreshTokens();
    return ircAction(account, text, replyTo, true);
  }
}

// ---------------------------------------------------------------------------
// Serveur HTTP
// ---------------------------------------------------------------------------

// Les réponses ne sont lisibles par une autre origine que si c'est une page de Hark! (http://localhost ou
// http://<plugin>.localhost) : un site web ouvert dans le navigateur ne peut rien lire (compte Twitch, dossiers…).
const corsHeaders = (res) => (res.harkOrigin ? { "Access-Control-Allow-Origin": res.harkOrigin, Vary: "Origin" } : {});

function send(res, status, contentType, body) {
  res.writeHead(status, {
    "Content-Type": contentType + "; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...corsHeaders(res),
  });
  res.end(body);
}

// Pages du cœur (accueil, panel, connexion) : politique de sécurité stricte. Seuls les scripts de Hark!
// s'exécutent (fichiers du serveur, ou balises <script> portant le nonce de la page) : un gabarit ou un CSS
// de thème ne peut lancer aucun code, ni charger quoi que ce soit hors de l'ordinateur (sauf Google Fonts).
function sendPage(res, render) {
  const nonce = crypto.randomBytes(16).toString("base64");
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data:",
      "connect-src 'self'",
      `frame-src 'self' http://*.localhost:${PORT}`,
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'self'",
    ].join("; "),
  });
  res.end(render(nonce));
}

const MEDIA_TYPES = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".webm": "video/webm", ".mp4": "video/mp4",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4",
};

const MAX_UPLOAD = 100 * 1024 * 1024; // 100 Mo

// Reçoit un fichier choisi dans l'onglet d'un plugin et le copie dans le dossier media/ du plugin.
// Le navigateur ne donne jamais le chemin réel d'un fichier : on le copie donc à côté du serveur.
// Le corps est le fichier brut (application/octet-stream) et son nom est dans l'en-tête X-Filename :
// ce format oblige le navigateur à une requête préalable, ce qui empêche un site tiers d'envoyer des fichiers.
function uploadMedia(req, res, dir, urlPrefix) {
  if (!String(req.headers["content-type"] || "").startsWith("application/octet-stream") || !req.headers["x-filename"]) {
    return send(res, 415, "text/plain", "Fichier attendu");
  }
  const original = path.basename(decodeURIComponent(String(req.headers["x-filename"])));
  const ext = path.extname(original).toLowerCase();
  if (!MEDIA_TYPES[ext]) return send(res, 400, "text/plain", "Type de fichier non pris en charge : " + (ext || "sans extension"));
  if (Number(req.headers["content-length"]) > MAX_UPLOAD) return send(res, 413, "text/plain", "Fichier trop volumineux (100 Mo max)");

  // Nom sans caractères gênants ; suffixe -1, -2… si un fichier du même nom existe déjà.
  const base = path.basename(original, path.extname(original)).replace(/[^\p{L}\p{N}_.-]+/gu, "_").slice(0, 80) || "fichier";
  let name = base + ext;
  for (let i = 1; fs.existsSync(path.join(dir, name)); i++) name = `${base}-${i}${ext}`;
  const file = path.join(dir, name);

  let size = 0;
  let failed = false;
  const out = fs.createWriteStream(file);
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > MAX_UPLOAD && !failed) {
      failed = true;
      req.unpipe(out);
      out.destroy();
      fs.rmSync(file, { force: true });
      send(res, 413, "text/plain", "Fichier trop volumineux (100 Mo max)");
      req.destroy();
    }
  });
  req.pipe(out);
  out.on("finish", () => {
    if (failed) return;
    log("Fichier ajouté dans media :", name);
    sendJson(res, { url: urlPrefix + encodeURIComponent(name), name });
  });
  out.on("error", (err) => {
    if (failed) return;
    failed = true;
    fs.rmSync(file, { force: true });
    send(res, 500, "text/plain", err.message);
  });
}

const sendJson = (res, value, status = 200) => send(res, status, "application/json", JSON.stringify(value));

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function homePage(nonce) {
  const look = themeManager.appearance();
  const backgroundSlot = themeManager.slot("background", {}, "").replace(/^<div class="theme-slot"/, '<div class="theme-slot theme-background" aria-hidden="true"');
  const connected = !!(tokens && broadcaster);
  const missing = connected ? missingScopes() : [];
  const base = `http://localhost:${PORT}`;
  const chip = (ok, label) => `<span class="chip ${ok ? "ok" : "ko"}"><i></i>${label}</span>`;
  const pluginList = pluginManager.list();
  const homeCard = (c) => `
  <div class="card pcard${c.highlight ? " highlight" : ""}">
    <div class="big-icon">${escapeHtml(c.icon)}</div>
    <div class="label">${escapeHtml(c.label)}</div>
    <div class="value">${escapeHtml(c.value || "—")}${c.tag ? '<span class="tag">' + escapeHtml(c.tag) + "</span>" : ""}</div>
    <div class="sub">${escapeHtml(c.sub) || "&nbsp;"}</div>
  </div>`;

  // Blocs du cœur qu'un thème peut placer dans ses gabarits ({{logo}}, {{actions}}…).
  const heroParts = {
    logo: '<h1 class="logo">Hark<span>!</span></h1>',
    greeting: `<p class="hello">${connected ? `GG <b>${escapeHtml(broadcaster.login)}</b>, tout est prêt.` : "Bienvenue sur <b>Hark!</b>"}</p>`,
    tagline: `<p class="tagline">Les outils de stream${connected ? ` de <b>${escapeHtml(broadcaster.login)}</b>` : ""}, à la carte grâce aux plugins.</p>`,
    chips: `<div class="chips">${chip(connected, connected ? "Twitch : " + escapeHtml(broadcaster.login) : "Twitch non connecté")}${chip(eventSubStatus === "connecté", "Temps réel : " + escapeHtml(eventSubStatus))}</div>`,
    // La version et le bouton Twitch sont maintenant dans la barre du haut (topActions) : {{actions}} reste vide.
    actions: "",
  };
  // Barre du haut, à gauche du relevé : la version installée, lien vers « À propos » (où se font les mises à jour et où
  // l'on lit les nouveautés) ; une nouvelle version s'annonce dans la même bulle (texte rempli par assets/home/backup.js).
  // « Connecter / Reconnecter Twitch » seulement s'il le faut (pas connecté, ou autorisations manquantes).
  const needAuth = !connected || missing.length > 0;
  const topActions = `<div class="actions top-actions"><a class="chip" id="hero-version" href="#about" title="À propos de Hark! et mises à jour"><i></i>Hark! v${escapeHtml(APP_VERSION)}</a>`
    + (needAuth ? `<a class="btn small${connected ? "" : " primary"}" id="top-auth" href="/auth">🔑 ${connected ? "Reconnecter" : "Connecter"} Twitch</a>` : "")
    + "</div>";
  const footerParts = {
    credits: 'Hark! par Harkhenon · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.fr" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a> · gratuit, même pour vos lives monétisés',
    theme: themeCredit(),
    port: `serveur local sur le port ${PORT}`,
  };

  const version = readJson(path.join(ROOT_DIR, "package.json"), {}).version || "?";

  return `<!DOCTYPE html><html lang="fr" data-appearance="${escapeHtml(JSON.stringify(look))}"><head><meta charset="UTF-8">
<script src="/core/appearance.js"></script>
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Hark!</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='15' fill='%239147ff'/%3E%3Cg transform='rotate(12 32 32)'%3E%3Cpath d='M32 13v24' stroke='white' stroke-width='9' stroke-linecap='round'/%3E%3Ccircle cx='32' cy='50' r='5.5' fill='white'/%3E%3C/g%3E%3C/svg%3E">
<link rel="stylesheet" href="/assets/shell/shell.css">
<link rel="stylesheet" href="/assets/home/home.css">
<link rel="stylesheet" href="/theme/@home.css?v=${look.stamp}">
</head><body>${backgroundSlot}<div class="app">

<aside class="sidebar">
  <div class="side-brand">${heroParts.logo}</div>
  <nav class="side-nav" aria-label="Menu principal">
    <div class="side-label">Pilotage</div>
    ${pilotageNav(true)}
    <div class="side-label">Raccourcis</div>
    <div id="side-plugin-tabs"></div>
    <div class="side-label">Réglages</div>
    ${reglagesNav(true)}
    <a class="nav-item" href="/panel#server"><span class="nav-ico">${ICONS.server}</span><span class="nav-text">Serveur</span></a>
  </nav>
  <div class="side-foot">
    ${heroParts.chips}
    <div class="side-version">HARK! v${escapeHtml(version)} · PORT ${PORT}</div>
  </div>
</aside>

<main class="content">
<div class="topbar">
  <div>
    <div class="crumb" id="crumb">Hark! / Pilotage</div>
    <h1 id="page-title">Accueil</h1>
    <div class="topbar-sub" id="page-sub"></div>
  </div>
  <div class="topbar-right">
    ${topActions}
    ${restartButton()}
    <span class="refresh" id="refresh" title="Prochain relevé"><svg viewBox="0 0 20 20" aria-hidden="true"><circle class="bg" cx="10" cy="10" r="8" pathLength="100"/><circle class="fg" cx="10" cy="10" r="8" pathLength="100"/></svg>5 s</span>
    ${tipeeeButton}
    <span class="clock" id="clock"></span>
  </div>
</div>

${!connected ? `<div class="warn" id="twitch-warn">⚠️ Connecte ton compte Twitch pour que les plugins reçoivent les follows, subs, messages du chat… <a href="/auth">Connecter mon compte</a></div>` : ""}
${missing.length ? `<div class="warn">⚠️ Des autorisations manquent (${escapeHtml(missing.join(", "))}). <a href="/auth">Reconnecte ton compte Twitch</a> une fois pour les accorder.</div>` : ""}

<section class="home-pane" data-pane="dashboard">
<div class="obs-state tone-warn" id="crash-notice" hidden>
  <span class="ico">⚠️</span>
  <div class="update-body"><b id="crash-title"></b><p id="crash-help"></p></div>
  <div class="update-actions">
    <a class="btn small primary" href="#about" id="crash-report">🐞 Signaler le problème</a>
    <button type="button" class="btn small" id="crash-ok">OK</button>
  </div>
</div>
${themeManager.slot("home.hero", heroParts, HOME_HERO)}
${themeManager.slot("home.before-tabs", {}, "")}
<details class="home-box setup panel-card" id="setup" data-box="setup" open hidden></details>
<details class="home-box quick" id="quick" data-box="quick" open><summary><h2>Actions rapides</h2></summary><div class="quick-row" id="quick-row"></div></details>
<div id="plugin-boxes"></div>
<div id="dashboard-cards"></div>
<details class="home-box" data-box="plugins-info" id="home-cards-section" open${pluginList.some((p) => p.home.length) ? "" : " hidden"}>
  <summary><h2>Infos des outils <small>mises à jour en direct</small></h2></summary>
  <div class="grid" id="home-cards">
    ${pluginList.flatMap((p) => p.home).sort((x, y) => y.highlight - x.highlight).map(homeCard).join("")}
  </div>
</details>
</section>

<section class="home-pane" data-pane="sources" hidden>
<p class="pane-help">Ce que tes plugins affichent dans OBS, et où. « Ajouter » crée la source dans la scène choisie, à la bonne taille.</p>
<div class="srcs-bar"><span id="sources-obs" class="sub"></span><button class="btn small" id="sources-refresh" type="button">↻ Actualiser</button></div>
<div class="srcs" id="sources-list"><div class="empty">Chargement…</div></div>
</section>

<section class="home-pane" data-pane="scene" hidden>
<p class="pane-help">Plusieurs overlays de tes outils dans <b>une seule source</b> d'OBS, en plein écran (1920×1080, 1440p, 720p ou vertical). Place-les à la souris ; chaque mise en page a sa propre adresse.</p>
<div class="hs-bar"><div class="hs-layouts" id="hs-layouts" role="tablist" aria-label="Mises en page"></div>
  <button type="button" class="btn small" id="hs-new">＋ Nouvelle mise en page</button></div>
<div class="empty" id="hs-empty" hidden></div>
<div class="hs-main" id="hs-main" hidden>
  <div class="hs-left">
    <div class="hs-tools">
      <label class="hs-check"><input type="checkbox" role="switch" class="hs-switch" id="hs-snap"> Aimanter (grille de 20 px, bords et centre)</label>
      <label class="hs-check"><input type="checkbox" role="switch" class="hs-switch" id="hs-live" checked> Aperçu des overlays</label>
      <div class="hs-bgbar">
        <label class="hs-check">Fond <select id="hs-bg-mode" aria-label="Fond de l'aperçu">
          <option value="none">Aucun</option><option value="obs">Scène d'OBS</option><option value="image">Image du PC</option></select></label>
        <select id="hs-bg-scene" aria-label="Scène d'OBS affichée en fond" hidden></select>
        <button type="button" class="btn small" id="hs-bg-refresh" hidden title="Reprendre l'image de la scène d'OBS">↻ Actualiser</button>
        <button type="button" class="btn small" id="hs-bg-pick" hidden>Choisir une image…</button>
        <input type="file" id="hs-bg-file" accept="image/*" hidden>
        <button type="button" class="btn small" id="hs-bg-clear" hidden>Retirer l'image</button>
        <label class="hs-check" id="hs-bg-op-label" hidden>Opacité <input type="range" id="hs-bg-op" min="10" max="100" step="5"></label>
      </div>
    </div>
    <div class="hs-stage" id="hs-stage">
      <img class="hs-bg" id="hs-bg" alt="" hidden>
      <iframe id="hs-preview" title="Aperçu de la scène Hark!" tabindex="-1"></iframe>
      <div class="hs-boxes" id="hs-boxes"></div>
    </div>
    <p class="sub hs-help">Glisse pour déplacer, coin en bas à droite pour redimensionner (Maj : garder les proportions). Flèches : 1 px, Maj+flèches : 10 px. Ctrl pendant le geste : aimanter (ou l'inverse si l'aimant est mis). Ctrl+Z / Ctrl+Y : annuler / refaire, Ctrl+D : dupliquer, Suppr : retirer, Échap : désélectionner. Le fond ne sert qu'à placer les overlays : il n'apparaît jamais dans le stream.</p>
  </div>
  <aside class="hs-side">
    <div class="panel-card hs-card">
      <label class="hs-field"><span>Nom</span><input type="text" id="hs-name" maxlength="40" autocomplete="off"></label>
      <label class="hs-field"><span>Format</span><select id="hs-format"></select></label>
      <div class="hs-row"><input type="text" id="hs-url" readonly aria-label="Adresse de la scène"><button type="button" class="btn small" id="hs-copy">Copier</button></div>
      <div class="hs-row"><select id="hs-obs-scene" aria-label="Scène d'OBS"></select><button type="button" class="btn small primary" id="hs-obs-add">Ajouter à OBS</button></div>
      <small class="sub" id="hs-obs-help"></small>
      <div class="hs-row"><button type="button" class="btn small" id="hs-dup">Dupliquer</button><button type="button" class="btn small danger" id="hs-del">Supprimer</button><span class="hark-status" id="hs-status" role="status"></span></div>
    </div>
    <div class="panel-card hs-card">
      <div class="hs-row"><select id="hs-add-src" aria-label="Overlay à ajouter"></select><button type="button" class="btn small" id="hs-add">＋ Ajouter</button></div>
      <ul class="hs-items" id="hs-items" aria-label="Overlays de la scène (le premier est dessus)"></ul>
    </div>
  </aside>
</div>
</section>

<section class="home-pane" data-pane="plugins" hidden>
<div class="tools-bar">
  <input type="search" id="tools-search" placeholder="Chercher un outil" aria-label="Chercher un outil" autocomplete="off">
  <div class="tools-filters" id="tools-filters" role="group" aria-label="Filtrer par rayon"></div>
  <button class="btn primary" id="install-btn">📦 Ajouter un outil (.zip)</button>
  <input type="file" id="zip-input" accept=".zip,application/zip" hidden>
</div>
<div class="tools" id="plugin-list"></div>
<div id="bundled"></div>
<details class="tools-advanced">
  <summary>Options avancées</summary>
  <p class="sub">Un outil copié à la main ? Dépose son dossier dans <code>${escapeHtml(pluginManager.PLUGINS_DIR)}</code>, puis :</p>
  <div class="row"><button class="btn small" id="scan-btn">🔍 Rechercher dans le dossier des outils</button></div>
  <p class="sub">Chaque outil tourne à part, avec ses propres autorisations : en désactiver un libère sa mémoire.</p>
</details>
</section>

<section class="home-pane" data-pane="connexions" hidden>
<p class="pane-help">Ce qui relie Hark! à ton live. Twitch est indispensable, OBS très conseillé, le bot facultatif.</p>
<div class="conn-list" id="connexions-list"><div class="empty">Chargement…</div></div>
</section>

<section class="home-pane" data-pane="obs" id="obs-pane" hidden>
<div class="obs-state" id="obs-state">
  <span class="ico" id="obs-state-icon">🔌</span>
  <div><b id="obs-state-title">Connexion à OBS…</b><p id="obs-state-help"></p></div>
  <button type="button" class="btn small" id="obs-retry" hidden>↻ Réessayer</button>
</div>
<form class="panel-card obs-form" id="obs-form" autocomplete="off">
  <input type="text" name="username" autocomplete="username" value="OBS WebSocket" hidden>
  <label class="check"><input type="checkbox" id="obs-enabled"> Se connecter à OBS (lecture de l'état : live, débit, scène…)</label>
  <label class="check"><input type="checkbox" id="obs-control"> Autoriser les plugins à piloter OBS (changer de scène, afficher / cacher une source, couper un son)</label>
  <p class="sub obs-control-help">Désactivé par défaut. Seuls les plugins qui le demandent (permission « 🎬 Pilote OBS », acceptée sur la page Mes outils) peuvent s'en servir, et jamais pour lancer ou couper le live.</p>
  <div class="row">
    <label class="field">Port du serveur WebSocket<input type="number" id="obs-port" min="1" max="65535" value="4455" style="width:120px"></label>
    <label class="field" style="flex:1;min-width:240px">Mot de passe<input type="password" id="obs-password" maxlength="200" autocomplete="new-password"></label>
  </div>
  <div class="row">
    <label class="check"><input type="checkbox" id="obs-show"> Afficher le mot de passe</label>
    <label class="check"><input type="checkbox" id="obs-clear"> Effacer le mot de passe enregistré</label>
  </div>
  <div class="row"><button class="btn primary" id="obs-save">Enregistrer</button></div>
</form>
<details class="obs-steps" id="obs-steps">
  <summary>📋 Activer le serveur WebSocket dans OBS (2 minutes, une seule fois)</summary>
  <ol>
    <li>Ouvre <b>OBS Studio</b> (version 28 ou plus récente : menu <kbd>Aide → À propos</kbd>).</li>
    <li>Menu <kbd>Outils → Paramètres du serveur WebSocket</kbd>.</li>
    <li>Coche <b>« Activer le serveur WebSocket »</b>. Laisse le port <b>4455</b>, sauf si tu l'as changé.</li>
    <li>Laisse <b>« Activer l'authentification »</b> cochée, clique <b>« Afficher les informations de connexion »</b> et copie le
      <b>mot de passe</b> du serveur.</li>
    <li>Clique <b>Appliquer</b> puis <b>OK</b> dans OBS, colle le mot de passe ci-dessus et clique <b>Enregistrer</b>.</li>
  </ol>
  <h4>Ça ne se connecte toujours pas ?</h4>
  <ul>
    <li><b>OBS injoignable</b> : OBS doit être ouvert sur cet ordinateur, et la case « Activer le serveur WebSocket » cochée.
      Vérifie que le port est le même ici et dans OBS.</li>
    <li><b>Pas de menu « Paramètres du serveur WebSocket »</b> : ton OBS est trop ancien, mets-le à jour depuis obsproject.com.</li>
    <li><b>Mot de passe refusé</b> : un clic sur « Générer un mot de passe » dans OBS remplace l'ancien. Recopie le nouveau.</li>
    <li><b>Pare-feu ou antivirus</b> : la connexion reste sur ton ordinateur (127.0.0.1), mais certains antivirus bloquent les
      programmes qui l'utilisent. Autorise Hark! (deno.exe) si on te le demande.</li>
  </ul>
</details>
</section>

<section class="home-pane" data-pane="bot" id="bot-pane" hidden>
<div class="obs-state" id="bot-state">
  <span class="ico" id="bot-state-icon">🤖</span>
  <div><b id="bot-state-title">Bot du chat…</b><p id="bot-state-help"></p></div>
</div>

<div class="bot-grid">
<div class="panel-card obs-form" id="bot-style">
  <h3 class="bot-h">✍️ Style des messages de Hark!</h3>
  <p class="sub">Pour que tes spectateurs voient tout de suite que c'est Hark! qui répond, et pas toi. Aucun compte à créer.</p>
  <label class="check"><input type="checkbox" id="style-prefix-on"> Préfixe devant chaque message</label>
  <label class="field">Texte du préfixe<input type="text" id="style-prefix" maxlength="40" placeholder="🤖 "></label>
  <label class="check"><input type="checkbox" id="style-action"> Messages en <code>/me</code> (en italique, de la couleur de ton pseudo)</label>
  <label class="field">S'applique
    <select id="style-with-bot">
      <option value="false">seulement quand Hark! écrit avec ton compte</option>
      <option value="true">aussi quand c'est le compte bot qui écrit</option>
    </select>
  </label>
  <div class="chat-preview" aria-label="Aperçu dans le chat">
    <span class="cp-label">Aperçu dans ton chat</span>
    <div class="cp-line"><b id="cp-name">toi</b><span id="cp-sep">: </span><span id="cp-text"></span></div>
  </div>
  <p class="bot-warn" id="style-warn" hidden></p>
  <div class="row"><button type="button" class="btn" id="bot-test">💬 Envoyer un message de test</button></div>
  <p class="sub" id="bot-note"></p>
</div>

<div class="panel-card obs-form" id="bot-card">
  <h3 class="bot-h">🤖 Compte bot (facultatif)</h3>
  <p class="sub">Un second compte Twitch qui écrit à ta place, sous son propre pseudo.</p>
  <label class="check"><input type="checkbox" id="bot-enabled"> Envoyer les messages de Hark! avec le compte bot</label>
  <div class="row" id="bot-actions">
    <a class="btn primary" id="bot-connect" href="/auth/bot">🔑 Connecter un compte bot</a>
    <button type="button" class="btn danger" id="bot-disconnect">Déconnecter le bot</button>
  </div>
</div>
</div>

<details class="obs-steps" id="bot-steps">
  <summary>📋 Créer le compte du bot, étape par étape (5 minutes, une seule fois)</summary>
  <ol>
    <li><b>Ouvre une fenêtre de navigation privée</b> (<kbd>Ctrl + Maj + N</kbd> dans Chrome ou Edge, <kbd>Ctrl + Maj + P</kbd> dans
      Firefox). Tu restes ainsi connecté à ton compte principal dans tes fenêtres normales.</li>
    <li>Dans cette fenêtre, va sur <b>twitch.tv</b> → <b>S'inscrire</b>. Choisis le pseudo du bot : c'est lui qui s'affichera dans
      ton chat (ex. <i>TonPseudoBot</i>). Il est public et ne peut être changé que tous les 60 jours.</li>
    <li><b>Adresse e-mail</b> : il en faut une à laquelle tu as accès, pour le code de confirmation. Astuce Gmail : <code>ton.adresse+bot@gmail.com</code>
      arrive dans ta boîte habituelle, mais Twitch la voit comme une adresse différente.</li>
    <li><b>Confirme l'adresse e-mail</b> avec le code reçu, puis <b>ajoute un numéro de téléphone</b> au bot (Paramètres → Sécurité et
      confidentialité → Téléphone) : <b>obligatoire</b>, sans lui le bot ne peut pas écrire dans le chat, même modérateur.</li>
    <li><b>Active la double authentification</b> du bot (Paramètres → Sécurité et confidentialité). Il sera modérateur de ta chaîne :
      protège-le comme ton propre compte.</li>
    <li>Ici, clique <b>« Connecter un compte bot »</b>, puis <b>« Copier le lien »</b>. Colle-le dans la fenêtre privée (où le bot est connecté)
      et valide le code affiché. Si c'est ton compte principal qui valide, Hark! refuse et te le dit.</li>
    <li>Dans <b>ton</b> chat, avec ton compte principal, tape <kbd>/mod NomDuBot</kbd>. En modérateur, le bot n'est bloqué ni par le mode
      followers, ni par le slow mode, et il peut écrire plus souvent.</li>
    <li>Clique <b>« Envoyer un message de test »</b> : il doit apparaître dans ton chat sous le pseudo du bot. Tu peux fermer la fenêtre privée.</li>
  </ol>
</details>

<details class="obs-steps" id="bot-implications">
  <summary>⚖️ Ce qu'implique un compte bot</summary>
  <ul>
    <li><b>C'est un vrai compte Twitch, public</b> : on peut voir son profil, le suivre ou lui écrire en privé. Il apparaît dans la liste des
      personnes présentes dans ton chat.</li>
    <li><b>Tu en es responsable</b> : les règles de Twitch s'appliquent à lui comme à toi. S'il est banni ou suspendu, Hark! repasse
      automatiquement par ton compte et te prévient ici.</li>
    <li><b>Ce que Hark! peut faire avec</b> : seulement écrire dans le chat (autorisations « user:write:chat » et « chat:edit »). Hark! ne peut
      ni lire ses messages privés, ni changer ses réglages, ni modérer avec lui. Son jeton est gardé sur ton ordinateur (<code>bot.json</code>),
      hors de portée des plugins.</li>
    <li><b>Modérateur</b> : le titre de modérateur lui donne, sur Twitch, les mêmes pouvoirs qu'à tes modérateurs (supprimer des messages,
      bannir…). Hark! ne s'en sert pas, mais quelqu'un qui aurait son mot de passe le pourrait : d'où la double authentification.</li>
    <li><b>Connexion</b> : comme ton compte, elle se renouvelle seule mais expire après 30 jours sans lancer Hark!. Il suffit alors de le reconnecter ici.</li>
    <li><b>Pour l'arrêter</b> : décoche la case (Hark! reprend ton compte, le bot reste connecté) ou « Déconnecter le bot » (le jeton est aussi
      révoqué chez Twitch). Tu peux aussi retirer l'accès depuis le compte du bot : Paramètres → Connexions → Hark.</li>
    <li>Les messages du bot ne déclenchent jamais les commandes : Hark! ne se répond pas à lui-même.</li>
  </ul>
</details>
</section>

<section class="home-pane" data-pane="backup" id="backup-pane" hidden>
<div class="bot-grid">
<div class="panel-card obs-form">
  <h3 class="bot-h">💾 Sauvegarder mes réglages</h3>
  <p class="sub">Un fichier avec les réglages de Hark! et de tous les plugins (commandes, compteurs, alertes, images et sons choisis…).
    Utile avant une mise à jour, pour changer de PC ou revenir en arrière.</p>
  <p class="sub">Pas dedans : tes connexions Twitch (à refaire sur un autre PC), le mot de passe d'OBS, les plugins et thèmes installés à la main.</p>
  <div class="row"><button type="button" class="btn primary" id="backup-save">💾 Télécharger une sauvegarde</button></div>
  <p class="sub" id="backup-note"></p>
</div>
<div class="panel-card obs-form">
  <h3 class="bot-h">📂 Restaurer une sauvegarde</h3>
  <p class="sub">Remplace tes réglages actuels par ceux du fichier. Hark! garde d'abord une copie de tes réglages actuels
    (dossier <code>sauvegardes</code> de tes données), pour pouvoir revenir en arrière.</p>
  <div class="row"><input type="file" id="backup-file" accept=".json,application/json" hidden>
    <button type="button" class="btn" id="backup-restore">📂 Choisir un fichier de sauvegarde…</button></div>
  <p class="sub" id="restore-note"></p>
</div>
</div>
</section>

<section class="home-pane" data-pane="about" id="about-pane" hidden>
<div class="obs-state" id="update-notice" hidden>
  <span class="ico">↩️</span>
  <div><b id="update-notice-title"></b><p id="update-notice-help"></p></div>
  <button type="button" class="btn small" id="update-notice-ok">OK</button>
</div>
<div class="obs-state" id="update-state" hidden>
  <span class="ico">🆕</span>
  <div class="update-body"><b id="update-title"></b><p id="update-help"></p>
    <div class="update-progress" id="update-progress" hidden><div id="update-bar"></div></div>
    <details class="update-notes" id="update-notes" hidden><summary>Nouveautés</summary><div id="update-notes-text"></div></details>
  </div>
  <div class="update-actions">
    <button type="button" class="btn primary small" id="update-install" hidden>⬇️ Mettre à jour</button>
    <a class="btn small" id="update-link" target="_blank" rel="noopener" hidden>Voir la version</a>
  </div>
</div>
<div class="panel-card obs-form" style="max-width:none;margin-bottom:22px">
  <h3 class="bot-h">🆕 Mises à jour</h3>
  <label class="check"><input type="checkbox" id="update-enabled"> Me prévenir quand une nouvelle version de Hark! est publiée</label>
  <p class="sub" id="update-status"></p>
  <details class="obs-steps" style="margin:0">
    <summary>📋 Mettre Hark! à jour à la main (si le bouton « Mettre à jour » n'est pas proposé)</summary>
    <ol>
      <li>Télécharge une <b>sauvegarde</b> sur la page <a href="#backup">Sauvegarde</a> (par précaution).</li>
      <li>Télécharge l'archive de la nouvelle version pour ton système, et décompresse-la.</li>
      <li><b>Ferme OBS</b> (il arrête Hark!).</li>
      <li>Copie le contenu du nouveau dossier <b>par-dessus</b> ton dossier Hark! actuel, en acceptant de remplacer les fichiers.
        Tes réglages et tes connexions ne sont pas dans l'archive : ils sont gardés.</li>
      <li>Rouvre OBS. Si un outil demande une nouvelle autorisation, accepte-la sur la page <b>Mes outils</b>.</li>
    </ol>
  </details>
  <div class="row" id="update-revert-row" hidden>
    <button type="button" class="btn small" id="update-revert">↩️ Revenir à la version précédente</button>
    <span class="sub" id="update-revert-note"></span>
  </div>
</div>
<div class="panel-card obs-form report-card" id="report-card" style="max-width:none;margin-bottom:22px">
  <h3 class="bot-h">🐞 Signaler un problème</h3>
  <p class="sub">Hark! prépare un rapport à joindre à ton signalement : versions, système, outils actifs, derniers plantages
    et fin du journal. Les jetons, clés, mots de passe, adresses e-mail et le nom de ton compte sur l'ordinateur sont masqués.
    Relis-le quand même avant de l'envoyer.</p>
  <label class="report-label" for="report-problem">Ce qui s'est passé (facultatif)</label>
  <textarea id="report-problem" rows="3" maxlength="3000" placeholder="Ex. : en cliquant sur « Désinstaller » pour Objectifs, la page est devenue inaccessible."></textarea>
  <div class="row"><button type="button" class="btn primary" id="report-make">📋 Préparer le rapport</button></div>
  <div id="report-out" hidden>
    <textarea id="report-text" rows="12" readonly spellcheck="false" aria-label="Rapport à joindre au signalement"></textarea>
    <div class="row">
      <button type="button" class="btn small primary" id="report-copy">📋 Copier</button>
      <button type="button" class="btn small" id="report-save">💾 Télécharger (.txt)</button>
      <a class="btn small" id="report-github" target="_blank" rel="noopener" href="https://github.com/Harkhenon/hark/issues/new?template=bug.yml&version=${encodeURIComponent(APP_VERSION)}">↗ Ouvrir un signalement sur GitHub</a>
    </div>
    <p class="sub" id="report-note">Sur GitHub, colle le rapport dans « Journal du serveur ». Un compte GitHub est nécessaire ;
      sinon, envoie le fichier à Harkhenon.</p>
  </div>
</div>
${aboutPane()}
</section>

<section class="home-pane" data-pane="settings" hidden>
<div class="settings-block">
  <h2>🌗 Apparence</h2>
  <div class="segmented" id="mode-switch" role="radiogroup" aria-label="Mode d'affichage">
    <button type="button" role="radio" data-mode="auto">🖥️ Automatique</button>
    <button type="button" role="radio" data-mode="light">☀️ Clair</button>
    <button type="button" role="radio" data-mode="dark">🌙 Sombre</button>
  </div>
  <p class="mode-note" id="mode-note"></p>
</div>
<div class="settings-block">
  <h2>🏠 Accueil</h2>
  <label class="check"><input type="checkbox" id="show-hero"> Afficher le message de bienvenue en haut de l'accueil</label>
</div>
<div class="settings-block">
  <h2>🎨 Thèmes</h2>
  <p class="pane-help">Un thème change l'aspect de l'accueil, du panel et des onglets des plugins. Les overlays affichés dans OBS ne changent jamais.</p>
  <div class="plugins-bar">
    <button class="btn primary" id="theme-install-btn">📦 Installer un thème (.zip)</button>
    <button class="btn" id="theme-scan-btn">🔍 Rechercher dans le dossier themes</button>
    <span class="sub">Ou dépose le dossier d'un thème dans <code>${escapeHtml(themeManager.THEMES_DIR)}</code>.</span>
    <input type="file" id="theme-zip-input" accept=".zip,application/zip" hidden>
  </div>
  <div class="themes" id="themes"></div>
  <div id="themes-bundled"></div>
</div>
</section>

<dialog id="theme-dialog">
  <h3><span id="th-icon"></span><span id="th-title"></span></h3>
  <p id="th-meta"></p>
  <p id="th-desc"></p>
  <b>Ce thème contient :</b>
  <ul class="perms" id="th-contents"></ul>
  <label><input type="checkbox" id="th-activate" checked> L'activer tout de suite</label>
  <div class="notice">Un thème ne peut ni exécuter de code sur ton ordinateur, ni lire ta connexion Twitch ou tes réglages : Hark! nettoie son HTML et isole son script.</div>
  <div class="row"><button class="btn" id="th-cancel">Annuler</button><button class="btn primary" id="th-ok">Installer</button></div>
</dialog>

<dialog id="install-dialog">
  <h3><span id="inst-icon"></span><span id="inst-title"></span></h3>
  <p id="inst-desc"></p>
  <b>Ce plugin pourra :</b>
  <ul class="perms" id="inst-perms"></ul>
  <div class="notice">N'installe que des plugins de confiance. Hark! les isole : ils ne peuvent ni modifier Hark!, ni lire ta connexion Twitch.</div>
  <div class="row"><button class="btn" id="inst-cancel">Annuler</button><button class="btn primary" id="inst-ok">Installer</button></div>
</dialog>

<dialog id="uninstall-dialog">
  <h3><span id="un-icon"></span>Désinstaller <span id="un-name"></span> ?</h3>
  <p>Le plugin est retiré du dossier <code>plugins</code> et son onglet disparaît du panel.</p>
  <label><input type="checkbox" id="un-keep" checked> Garder mes réglages et données (retrouvés si je le réinstalle)</label>
  <div class="row"><button class="btn" id="un-cancel">Annuler</button><button class="btn danger" id="un-ok">Désinstaller</button></div>
</dialog>

${themeManager.slot("home.footer", footerParts, HOME_FOOTER)}
</main>
</div>
<script nonce="${nonce}">
document.querySelectorAll(".copy").forEach(b => b.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "✓ Copié"; b.classList.add("done"); }
  catch { b.textContent = "Sélectionne l'adresse"; }
  setTimeout(() => { b.textContent = "Copier"; b.classList.remove("done"); }, 1600);
}));

// --- Sections du menu latéral : retenues dans l'adresse (#plugins), donc après un rechargement aussi ---
const TABS = {
  dashboard: ["Accueil", "Ton live en un coup d'œil, et ce qu'il reste à préparer"],
  sources: ["Dans OBS", "Ce que tes outils affichent dans OBS, et dans quelles scènes"],
  scene: ["Scène Hark!", "Tous tes overlays dans une seule source d'OBS, placés où tu veux"],
  plugins: ["Mes outils", "Active, règle et ajoute dans OBS tes outils de stream"],
  obs: ["Connexions · OBS", "Live, débit et images perdues sur le tableau de bord, et pilotage par les plugins si tu l'autorises"],
  bot: ["Connexions · Bot du chat", "Les réponses de Hark! dans le chat, avec un autre pseudo que le tien"],
  backup: ["Sauvegarde", "Tes réglages dans un fichier : avant une mise à jour, pour changer de PC ou revenir en arrière"],
  settings: ["Apparence", "Mode clair ou sombre, et thèmes"],
  connexions: ["Connexions", "Twitch, OBS et le bot du chat : leur état et leurs réglages"],
  about: ["À propos", "Ta version de Hark! et ses mises à jour, son auteur et celles et ceux qui le soutiennent"],
};
function showTab(name) {
  if (!TABS[name]) name = "dashboard";
  document.querySelectorAll(".nav-item[data-tab]").forEach((t) => {
    // « Connexions » reste en surbrillance sur ses sous-pages (OBS, bot).
    const on = t.dataset.tab === name || (t.dataset.also || "").split(" ").includes(name);
    t.classList.toggle("active", on);
    if (on) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current");
  });
  // Le rappel « Connecte Twitch » ne double pas la mise en route (accueil) ni la page Connexions.
  const warn = document.getElementById("twitch-warn");
  if (warn) warn.hidden = name === "dashboard" || name === "connexions";
  document.querySelectorAll(".home-pane").forEach((p) => { p.hidden = p.dataset.pane !== name; });
  document.getElementById("page-title").textContent = TABS[name][0];
  document.getElementById("page-sub").textContent = TABS[name][1];
  document.getElementById("refresh").hidden = name !== "dashboard";
  window.dispatchEvent(new Event("hark-tab"));
  // Chaque onglet s'ouvre en haut : sans ça, la page gardait le défilement de l'onglet d'avant, et le navigateur
  // descendait jusqu'à l'élément qui porte le même nom que l'onglet (#plugins, par exemple).
  window.scrollTo(0, 0);
  requestAnimationFrame(() => window.scrollTo(0, 0));
}
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
showTab(location.hash.slice(1));

// --- Plugins ---
let plugins = ${JSON.stringify(pluginList).replace(/</g, "\\u003c")};
const bundled = ${JSON.stringify(pluginManager.bundled()).replace(/</g, "\\u003c")};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Licence d'un plugin ou d'un thème : lien vers son texte si l'auteur en donne un.
const licenseHtml = (x) => !x.license ? "" : " · " + (x.licenseUrl ? '<a href="' + esc(x.licenseUrl) + '" target="_blank" rel="noopener">' + esc(x.license) + "</a>" : esc(x.license));
const STATES = { active: "Actif", starting: "Démarrage…", disabled: "Désactivé", pending: "En attente de ton accord", error: "Arrêté (erreur)", invalid: "Invalide" };
const box = document.getElementById("plugin-list");

// Menu latéral : raccourcis vers les réglages des outils épinglés (ouverts dans le panel).
function renderSide() {
  const side = document.getElementById("side-plugin-tabs");
  if (!window.HarkShell) return; // shell.js pas encore chargé : refait à l'événement « load »
  const pinned = HarkShell.pins.get(plugins);
  const html = plugins.filter((p) => pinned.has(p.id))
    .flatMap((p) => p.panel.map((t) => '<a class="nav-item" href="/panel#' + esc(encodeURIComponent("plugin:" + p.id + ":" + t.id)) + '"><span class="nav-ico">' + esc(p.icon) +
      '</span><span class="nav-text">' + esc(t.label) + '</span></a>')).join("");
  side.innerHTML = html || '<a class="nav-item side-hint" href="#plugins"><span class="nav-ico">📌</span><span class="nav-text">Épingler un outil</span></a>';
}
window.addEventListener("load", renderSide);
window.addEventListener("hark-pins", () => render());

// --- Mes outils : une carte par outil (interrupteur, place dans OBS, action principale), filtres et recherche ---
const CATS = { ecran: "À l'écran", chat: "Chat et bot", interaction: "Interaction", musique: "Musique", dons: "Dons", autre: "Autres" };
const filters = document.getElementById("tools-filters");
const search = document.getElementById("tools-search");
let toolFilter = "all";
let obsInfo = null; // HarkSources.state() : où sont les sources de chaque outil dans OBS
async function loadObsInfo() {
  if (!window.HarkSources) return;
  try { obsInfo = await HarkSources.state(); render(); } catch {}
}
window.addEventListener("load", loadObsInfo);
window.addEventListener("hark-tab", () => { if (!document.querySelector('[data-pane="plugins"]').hidden) loadObsInfo(); });
const needsLook = (p) => ["pending", "error", "invalid"].includes(p.status);

function renderFilters() {
  const cats = new Set(plugins.map((p) => p.category || "autre"));
  const chips = [["all", "Tous"]];
  if (plugins.some(needsLook)) chips.push(["attention", "À vérifier"]);
  for (const c of Object.keys(CATS)) if (cats.has(c)) chips.push([c, CATS[c]]);
  if (!chips.some((c) => c[0] === toolFilter)) toolFilter = "all";
  filters.innerHTML = chips.map(([k, l]) => '<button type="button" class="chip-filter' + (k === toolFilter ? " on" : "") + '" data-filter="' + k +
    '" aria-pressed="' + (k === toolFilter) + '">' + esc(l) + "</button>").join("");
}
filters.addEventListener("click", (e) => {
  const b = e.target.closest("[data-filter]");
  if (!b) return;
  toolFilter = b.dataset.filter;
  render();
});
search.addEventListener("input", () => render());

function obsLine(p, on) {
  if (!p.sources.length) return '<span class="tool-obs none">Rien à afficher dans OBS</span>';
  if (!on) return '<span class="tool-obs none">En pause</span>';
  if (!obsInfo) return '<span class="tool-obs none">…</span>';
  const s = obsInfo.plugins.find((x) => x.id === p.id);
  if (s && s.used.length) {
    const scenes = [...new Set(s.used.flatMap((u) => u.scenes))];
    return '<span class="tool-obs ok">✓ ' + (scenes.length ? "Dans " + esc(scenes.slice(0, 2).join(", ")) + (scenes.length > 2 ? "…" : "") : "Dans OBS") + "</span>";
  }
  return obsInfo.obs.connected ? '<span class="tool-obs todo">Pas encore dans OBS</span>' : '<span class="tool-obs none">Lien prêt pour OBS</span>';
}

function toolCard(p, pinned) {
  const on = p.status === "active" || p.status === "starting";
  const s = obsInfo && obsInfo.plugins.find((x) => x.id === p.id);
  const panelLink = p.panel.length ? "/panel#" + encodeURIComponent("plugin:" + p.id + ":" + p.panel[0].id) : "";
  const settingsBtn = (cls) => panelLink ? '<a class="btn small' + cls + '" href="' + esc(panelLink) + '">⚙️ Régler</a>' : "";
  let main = "";
  if (p.status === "pending") main = '<button class="btn small primary" data-act="review">Examiner et activer</button>';
  else if (p.status === "error") main = '<button class="btn small primary" data-act="enable">↻ Relancer</button>';
  else if (p.status === "disabled") main = '<button class="btn small" data-act="enable">▶ Activer</button>';
  else if (on) {
    const toAdd = p.sources.length && obsInfo && obsInfo.obs.connected && !(s && s.used.length);
    main = toAdd ? '<button class="btn small primary" data-act="obs">＋ Ajouter dans OBS</button>' + settingsBtn("") : settingsBtn("");
  }
  const sw = p.status === "active" || p.status === "starting" || p.status === "disabled"
    ? '<button type="button" class="switch" role="switch" aria-checked="' + on + '" data-act="' + (on ? "disable" : "enable") + '" title="' + (on ? "Mettre en pause" : "Activer") + '" aria-label="' + esc(p.name) + " : " + (on ? "actif" : "en pause") + '"></button>'
    : '<span class="state ' + esc(p.status) + '">' + esc(STATES[p.status] || p.status) + "</span>";
  const pin = on && p.panel.length ? '<button type="button" class="tool-pin' + (pinned ? " on" : "") + '" data-act="pin" aria-pressed="' + pinned + '" title="' +
    (pinned ? "Retirer du menu" : "Épingler dans le menu") + '" aria-label="' + (pinned ? "Retirer " : "Épingler ") + esc(p.name) + (pinned ? " du menu" : " dans le menu") + '">📌</button>' : "";
  const msg = p.status === "pending" ? "Nouvel outil, ou ses autorisations ont changé : vérifie-les avant de l'activer." : p.error ? p.error : "";
  const mem = p.status === "active" && p.hasCode && p.memory ? Math.round(p.memory / 1048576) + " Mo de mémoire" : "";
  return '<div class="tool ' + (on ? "" : "off ") + esc(p.status) + '" data-id="' + esc(p.id) + '">' +
    '<div class="tool-head"><span class="tool-icon">' + esc(p.icon) + '</span><b class="tool-name">' + esc(p.name) + "</b>" + pin + sw + "</div>" +
    '<p class="tool-desc">' + esc(p.description || "") + "</p>" +
    (msg ? '<p class="plugin-msg">' + esc(msg) + "</p>" : "") +
    '<div class="tool-foot">' + obsLine(p, on) + '<span class="tool-actions">' + main + "</span></div>" +
    '<details class="tool-more" data-more="' + esc(p.id) + '"><summary>Détails</summary>' +
    '<p class="meta">v' + esc(p.version) + (p.author ? " · par " + esc(p.author) : "") + licenseHtml(p) + (mem ? " · " + esc(mem) : "") + "</p>" +
    "<b>Autorisations</b>" +
    '<ul class="perms">' + p.permissions.map((x) => '<li class="' + (x.warn ? "warn" : "") + '">' + esc(x.icon) + " " + esc(x.text) + "</li>").join("") + "</ul>" +
    '<div class="row"><button class="btn small danger" data-act="uninstall">🗑 Désinstaller</button></div></details>' +
    "</div>";
}

function render() {
  // Onglet Mes outils : nombre d'outils, et un point orange si l'un attend ton accord ou est en erreur.
  document.getElementById("plugins-count").textContent = plugins.length;
  document.getElementById("plugins-alert").hidden = !plugins.some(needsLook);
  renderSide();
  renderFilters();
  if (!plugins.length) {
    box.innerHTML = '<div class="empty">Aucun outil installé. Ajoute un .zip, ou réinstalle un outil fourni avec Hark! ci-dessous.</div>';
    return;
  }
  // Détails ouverts et focus : gardés d'un rafraîchissement à l'autre (toutes les 10 secondes).
  const open = new Set([...box.querySelectorAll("details.tool-more[open]")].map((d) => d.dataset.more));
  const focused = document.activeElement && box.contains(document.activeElement)
    ? [document.activeElement.closest(".tool")?.dataset.id, document.activeElement.dataset.act] : null;
  const pinned = window.HarkShell ? HarkShell.pins.get(plugins) : new Set();
  const q = search.value.trim().toLowerCase();
  const shown = plugins.filter((p) => (toolFilter === "all" || (toolFilter === "attention" ? needsLook(p) : (p.category || "autre") === toolFilter))
    && (!q || (p.name + " " + (p.description || "")).toLowerCase().includes(q)));
  box.innerHTML = shown.length ? shown.map((p) => toolCard(p, pinned.has(p.id))).join("") : '<div class="empty">Aucun outil ne correspond.</div>';
  for (const id of open) box.querySelector('details[data-more="' + CSS.escape(id) + '"]')?.setAttribute("open", "");
  if (focused && focused[0]) box.querySelector('.tool[data-id="' + CSS.escape(focused[0]) + '"] [data-act="' + CSS.escape(focused[1] || "") + '"]')?.focus();
}
render();

// Plugins officiels désinstallés : réinstallables en un clic (avec la même vérification qu'un .zip).
if (bundled.length) {
  document.getElementById("bundled").innerHTML = '<h2>Fournis avec Hark!, pas installés</h2><div class="tools">' +
    bundled.map((b) => '<div class="tool off"><div class="tool-head"><span class="tool-icon">' + esc(b.icon) + '</span><b class="tool-name">' + esc(b.name) + "</b></div>" +
      '<p class="tool-desc">' + esc(b.description || "") + '</p><div class="tool-foot"><span></span><span class="tool-actions"><button class="btn small" data-bundled="' + esc(b.id) + '">📦 Installer</button></span></div></div>').join("") + "</div>";
  document.getElementById("bundled").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-bundled]");
    if (!btn) return;
    try {
      const r = await action("bundled", { id: btn.dataset.bundled });
      pendingToken = r.token;
      pendingReviewId = null;
      showInstall(r.plugin, "Installer");
    } catch (err) { fail(err); }
  });
}

// Cartes de l'accueil fournies par les plugins (dernier follower…), mises à jour en direct.
function renderCards() {
  const grid = document.getElementById("home-cards");
  grid.querySelectorAll(".pcard").forEach((c) => c.remove());
  const html = plugins.flatMap((p) => p.home).sort((x, y) => y.highlight - x.highlight).map((c) =>
    '<div class="card pcard' + (c.highlight ? " highlight" : "") + '"><div class="big-icon">' + esc(c.icon) + '</div>' +
    '<div class="label">' + esc(c.label) + '</div><div class="value">' + esc(c.value || "—") +
    (c.tag ? '<span class="tag">' + esc(c.tag) + "</span>" : "") + '</div><div class="sub">' + (esc(c.sub) || "&nbsp;") + "</div></div>").join("");
  grid.insertAdjacentHTML("afterbegin", html);
  document.getElementById("home-cards-section").hidden = !html;
}

async function action(name, body, isFile) {
  const res = await fetch("/api/plugins/" + name, {
    method: "POST",
    headers: { "Content-Type": isFile ? "application/octet-stream" : "application/json" },
    body: isFile ? body : JSON.stringify(body || {}),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
const fail = (err) => alert("Hark! : " + err.message);
// Les listes de sources OBS changent : on recharge la page après une action.
const done = () => location.reload();
// Plugin qui vient d'être activé : après le rechargement, l'accueil propose une fois de l'ajouter dans OBS.
const enabled = (id) => () => {
  if (plugins.find((x) => x.id === id)?.sources.length) try { sessionStorage.setItem("hark-offer-obs", id); } catch {}
  done();
};

const instDialog = document.getElementById("install-dialog");
let pendingToken = null, pendingReviewId = null;
function showInstall(p, label) {
  document.getElementById("inst-icon").textContent = p.icon;
  document.getElementById("inst-title").textContent = p.name + " v" + p.version + (p.author ? " · par " + p.author : "");
  document.getElementById("inst-desc").textContent = p.description || "";
  document.getElementById("inst-perms").innerHTML = p.permissions.map((x) => '<li class="' + (x.warn ? "warn" : "") + '">' + esc(x.icon) + " " + esc(x.text) + "</li>").join("");
  document.getElementById("inst-ok").textContent = label;
  instDialog.showModal();
}
document.getElementById("inst-cancel").onclick = () => {
  instDialog.close();
  if (pendingToken) action("cancel", { token: pendingToken }).catch(() => {});
  pendingToken = pendingReviewId = null;
};
document.getElementById("inst-ok").onclick = () => {
  const p = pendingToken ? action("confirm", { token: pendingToken }) : action("enable", { id: pendingReviewId });
  p.then(pendingToken ? done : enabled(pendingReviewId), fail);
};

const zipInput = document.getElementById("zip-input");
document.getElementById("install-btn").onclick = () => zipInput.click();
zipInput.onchange = async () => {
  const file = zipInput.files[0];
  zipInput.value = "";
  if (!file) return;
  try {
    const r = await action("upload", file, true);
    pendingToken = r.token;
    pendingReviewId = null;
    showInstall(r.plugin, r.update ? "Mettre à jour" : "Installer");
  } catch (err) { fail(err); }
};
document.getElementById("scan-btn").onclick = () => action("scan").then(done, fail);

const unDialog = document.getElementById("uninstall-dialog");
let unId = null;
document.getElementById("un-cancel").onclick = () => unDialog.close();
document.getElementById("un-ok").onclick = () => action("uninstall", { id: unId, keepData: document.getElementById("un-keep").checked }).then(done, fail);

box.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const id = btn.closest(".tool").dataset.id;
  const p = plugins.find((x) => x.id === id);
  if (btn.dataset.act === "pin") { HarkShell.pins.toggle(id, plugins); return; }
  if (btn.dataset.act === "obs") { HarkSources.add({ plugin: id, onDone: loadObsInfo }); return; }
  if (btn.dataset.act === "enable") action("enable", { id }).then(enabled(id), fail);
  if (btn.dataset.act === "disable") action("disable", { id }).then(done, fail);
  if (btn.dataset.act === "review") { pendingToken = null; pendingReviewId = id; showInstall(p, "Accepter et activer"); }
  if (btn.dataset.act === "uninstall") {
    unId = id;
    document.getElementById("un-icon").textContent = p.icon;
    document.getElementById("un-name").textContent = p.name;
    document.getElementById("un-keep").checked = true;
    unDialog.showModal();
  }
});

// Mémoire et état en direct.
setInterval(async () => {
  try { plugins = await fetch("/api/plugins", { cache: "no-store" }).then((r) => r.json()); render(); renderCards(); } catch {}
}, 10000);
</script>
<script src="/core/details.js"></script>
<script src="/assets/shell/shell.js"></script>
<script src="/assets/shell/sources.js"></script>
<script src="/assets/shell/test.js"></script>
<script src="/assets/home/obs.js"></script>
<script src="/assets/home/sources.js"></script>
<script src="/assets/home/hark-scene.js"></script>
<script src="/assets/home/bot.js"></script>
<script src="/assets/home/backup.js"></script>
<script src="/assets/home/dashboard.js"></script>
<script src="/assets/home/settings.js"></script>
<script src="/assets/home/start.js"></script>
<script src="/assets/home/report.js"></script>
<script src="/assets/theme/host.js"></script>
</body></html>`;
}

// Volet « À propos » : auteur, liens publics, tipeurs (pseudos séparés par un tiret).
function aboutPane() {
  const { names, updatedAt } = supporters.list();
  const link = (href, label) => `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
  const when = updatedAt ? new Date(updatedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : null;
  return `<div class="about">
  <div class="about-card">
    <h2>Hark! <span class="sub">v${escapeHtml(APP_VERSION)}</span></h2>
    <p>Outil gratuit pour streamer sur Twitch avec OBS, créé par <b>Harkhenon</b>.</p>
    <ul class="about-links">
      <li>🎮 Twitch : ${link("https://twitch.tv/harkhenon", "twitch.tv/harkhenon")}</li>
      <li>💻 Code, suggestions et bugs : ${link("https://github.com/Harkhenon/hark", "github.com/Harkhenon/hark")} (${link("https://github.com/Harkhenon/hark/issues", "signaler un problème")})</li>
      <li>💜 Soutenir le projet : ${link(TIPEEE_PAGE, "tipeee.com/harkhenon")}</li>
    </ul>
    <p class="sub">Licence CC BY-NC-SA 4.0, avec autorisation pour les lives monétisés (fichiers LICENSE et NOTICE).</p>
  </div>
  <div class="about-card">
    <h3>💜 Merci aux tipeurs</h3>
    ${names.length
      ? `<p class="about-tippers">${names.map(escapeHtml).join(" - ")}</p>`
      : `<p class="sub">Pas encore de tipeur : ${link(TIPEEE_PAGE, "sois le premier ou la première")} !</p>`}
    <p class="sub">${when ? "Liste de Tipeee mise à jour le " + when + "." : "Liste lue sur Tipeee au lancement de Hark! (si le site répond)."} Les tipeurs anonymes n'apparaissent pas.</p>
  </div>
</div>`;
}

// Icônes du menu latéral (accueil et panel), dessinées au trait.
const ICONS = Object.fromEntries(Object.entries({
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  sources: '<rect x="2.5" y="6" width="13" height="12" rx="2"/><path d="M15.5 10.5 21 7v10l-5.5-3.5"/>',
  scene: '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><rect x="5.5" y="7.5" width="7" height="5" rx="1"/><rect x="14" y="12" width="5" height="4.5" rx="1"/>',
  plugins: '<path d="M9 3h6v3.5a1.5 1.5 0 0 0 3 0V6h3v6h-1.5a1.5 1.5 0 0 0 0 3H21v6H3v-6h1.5a1.5 1.5 0 0 0 0-3H3V6h6"/>',
  appearance: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.5" r="1.2" fill="currentColor"/>',
  server: '<path d="M12 3 20 6v6c0 4.8-3.4 8-8 9-4.6-1-8-4.2-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  obs: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M12 3v5.5M4.2 16.5l4.8-2.8M19.8 16.5 15 13.7"/>',
  backup: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  test: '<path d="M9 3h6M10 3v6.5L4.8 18.2A1.9 1.9 0 0 0 6.4 21h11.2a1.9 1.9 0 0 0 1.6-2.8L14 9.5V3"/><path d="M7.5 15h9"/>',
  bot: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4.5"/><circle cx="12" cy="3.5" r="1.2" fill="currentColor"/><circle cx="9" cy="13.5" r="1.4" fill="currentColor"/><circle cx="15" cy="13.5" r="1.4" fill="currentColor"/><path d="M2 12.5v3M22 12.5v3"/>',
}).map(([k, v]) => [k, `<svg viewBox="0 0 24 24" aria-hidden="true">${v}</svg>`]));

// Connexion à OBS (obs-websocket) : lecture, et pilotage par les plugins si le streamer l'autorise. Voir core/obs.js.
// Tipeurs (« À propos ») : liste publique de Tipeee relue au lancement, dernière liste connue sinon.
const supporters = createSupporters({ file: path.join(DATA_DIR, "supporters.json"), log });

// Bouton « Redémarrer » de la barre du haut (accueil et panel) : seulement quand un lanceur (script OBS,
// Lancer Hark.bat, lancer-hark.sh) relance Hark! ; sans lanceur, Hark! resterait arrêté. Voir /api/restart.
const restartButton = () => (process.env.HARK_LAUNCHER
  ? `<button type="button" class="btn small icon" id="hark-restart" title="Redémarrer Hark! (les overlays se coupent quelques secondes)" aria-label="Redémarrer Hark!">↻</button>`
  : "");

// Bouton discret de la barre du haut (accueil et panel).
const tipeeeButton = `<a class="tipeee-btn" href="${TIPEEE_PAGE}" target="_blank" rel="noopener" title="Soutenir Harkhenon sur Tipeee">`
  + `<span>Soutenez mon travail</span><img src="/assets/shell/tipeee.svg" alt="Tipeee" width="54" height="20"></a>`;

// Scène d'OBS changée : les plugins qui changent de version selon la scène préviennent leurs pages.
const obs = createObsClient({ file: path.join(DATA_DIR, "obs.json"), log, onScene: (scene) => {
  try { pluginManager.sceneChanged(scene); } catch {} // (pas encore créé au tout début)
}, onConnected: refreshObsAfterUpdate });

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

// Réglages de la connexion à OBS, depuis l'accueil (POST JSON, page du cœur uniquement).
async function obsAction(req, res, action) {
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  try {
    if (action === "reconnect") return sendJson(res, obs.reconnect());
    if (action !== "settings") return send(res, 404, "text/plain", "Action inconnue");
    if (!String(req.headers["content-type"] || "").startsWith("application/json")) return send(res, 415, "text/plain", "JSON attendu");
    const body = JSON.parse((await readBody(req, 2000)) || "{}");
    const partial = {};
    for (const k of ["enabled", "port", "password", "allowControl"]) if (k in body) partial[k] = body[k];
    return sendJson(res, obs.update(partial));
  } catch (err) {
    return send(res, 400, "text/plain", err.message);
  }
}

// --- Sources OBS de Hark! : état des lieux et ajout dans OBS ------------------------------------------

// Adresse d'une source navigateur d'OBS -> { plugin, page, version } si c'est une page de Hark! (null sinon).
// Reconnaît les adresses des plugins (http://<id>.localhost:port/plugins/<id>/…), celles sur localhost,
// les anciennes adresses courtes (/chat, /overlay/alerts…) et les plugins renommés.
function matchHarkUrl(raw, catalog) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "http:" || String(u.port || "80") !== String(PORT)) return null;
  if (!/^(([a-z0-9-]+\.)?localhost|127\.0\.0\.1)$/.test(u.hostname)) return null;
  let pathname = Object.hasOwn(LEGACY_ROUTES, u.pathname) ? LEGACY_ROUTES[u.pathname] : u.pathname;
  let id = pluginIdOfPath(pathname);
  if (!id) return null;
  if (Object.hasOwn(RENAMED_PLUGINS, id)) {
    pathname = `/plugins/${RENAMED_PLUGINS[id]}` + pathname.slice(`/plugins/${id}`.length);
    id = RENAMED_PLUGINS[id];
  }
  const p = catalog.find((x) => x.id === id);
  if (!p) return null;
  const rest = pathname.slice(`/plugins/${id}/`.length);
  // Page déclarée : même fichier, et mêmes paramètres que ceux de la page (ex : goal.html?goal=subs).
  const source = p.sources.find((s) => {
    const [file, query = ""] = s.page.split("?");
    if (file !== rest) return false;
    for (const [k, v] of new URLSearchParams(query)) if (u.searchParams.get(k) !== v) return false;
    return true;
  }) || p.sources.find((s) => s.page.split("?")[0] === rest);
  if (!source) return null;
  const v = u.searchParams.get("v");
  return { plugin: id, page: source.page, version: p.versions.some((x) => x.id === v) ? v : null };
}

// Plugins actifs, leurs sources et versions, et où elles sont posées dans OBS.
async function sourcesState() {
  const plugins = pluginManager.catalog().map((p) => ({ ...p, used: [] }));
  const state = { obs: { connected: false, scenes: [], current: null }, plugins, others: 0 };
  if (!obs.status().connected) return state;
  try {
    const { scenes, current, sources } = await obs.browserSources();
    state.obs = { connected: true, scenes, current };
    for (const s of sources) {
      const m = matchHarkUrl(s.url, plugins);
      if (!m) continue;
      plugins.find((p) => p.id === m.plugin).used.push({ page: m.page, version: m.version, source: s.name, scenes: s.scenes });
    }
  } catch (err) {
    state.obs.error = err.message;
  }
  return state;
}

// POST /api/sources/add { plugin, page, version, scene } : pose la source dans OBS (accueil et panel seulement).
// POST /api/sources/scenes { plugin, follow?, version?, scenes? } : version selon la scène.
async function sourcesAction(req, res, action) {
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  if (action !== "add" && action !== "scenes") return send(res, 404, "text/plain", "Action inconnue");
  if (!String(req.headers["content-type"] || "").startsWith("application/json")) return send(res, 415, "text/plain", "JSON attendu");
  try {
    const body = JSON.parse((await readBody(req, 20000)) || "{}");
    if (action === "scenes") {
      if (!pluginManager.catalog().some((x) => x.id === body.plugin)) throw new Error("Plugin introuvable ou désactivé");
      return sendJson(res, pluginManager.setVersionScenes(body.plugin, { follow: body.follow, version: body.version ?? null, scenes: body.scenes }));
    }
    const p = pluginManager.catalog().find((x) => x.id === body.plugin);
    if (!p) throw new Error("Plugin introuvable ou désactivé");
    const s = p.sources.find((x) => x.page === body.page) || (p.sources.length === 1 ? p.sources[0] : null);
    if (!s) throw new Error("Source introuvable");
    const v = body.version ? p.versions.find((x) => x.id === body.version) : null;
    if (body.version && !v) throw new Error("Version introuvable");
    const url = v ? s.url + (s.url.includes("?") ? "&" : "?") + "v=" + v.id : s.url;
    const name = ["Hark!", p.sources.length > 1 ? s.label : p.name, v ? v.name : null].filter(Boolean).join(" · ");
    const catalog = pluginManager.catalog();
    const sameAs = (other) => {
      const m = matchHarkUrl(other, catalog);
      return !!m && m.plugin === p.id && m.page === s.page && m.version === (v ? v.id : null);
    };
    const r = await obs.addBrowserSource({ scene: body.scene, name, url, width: s.width, height: s.height, sameAs });
    log(`OBS : « ${r.source} » ${r.already ? "déjà dans" : r.created ? "créée dans" : "ajoutée à"} la scène « ${r.scene} ».`);
    return sendJson(res, { ...r, url });
  } catch (err) {
    return send(res, 400, "text/plain", err.message);
  }
}

// Sauvegarde des réglages (accueil seulement). La réponse n'a pas d'en-tête CORS : une autre page ne peut pas la lire.
const APP_VERSION = readJson(path.join(ROOT_DIR, "package.json"), {}).version || "?";
async function backupAction(req, res, action) {
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  try {
    if (action === "save") {
      const body = JSON.stringify(createBackup(DATA_DIR, APP_VERSION));
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      log("Sauvegarde des réglages téléchargée.");
      return res.end(body);
    }
    if (action === "restore") {
      const obj = JSON.parse((await readBuffer(req, 220 * 1024 * 1024)).toString("utf8"));
      // Les plugins gardent leurs données en mémoire : on les arrête pour qu'ils n'écrasent pas les fichiers restaurés.
      // Ils repartent au redémarrage de Hark!.
      checkBackup(obj); // fichier refusé : les plugins continuent de tourner
      pluginManager.stopAll();
      const r = restoreBackup(DATA_DIR, obj, APP_VERSION);
      log(`Sauvegarde restaurée (${r.restored} fichiers). Copie d'avant : ${r.before}. Redémarrage de Hark! nécessaire.`);
      return sendJson(res, r);
    }
    return send(res, 404, "text/plain", "Action inconnue");
  } catch (err) {
    return send(res, 400, "text/plain", err instanceof SyntaxError ? "Ce fichier n'est pas une sauvegarde de Hark!." : err.message);
  }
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
// Mise à jour en un clic (voir core/updater.js).
const updater = createUpdater({
  rootDir: ROOT_DIR,
  checker: updates,
  keys: [...require("./core/update-key"), ...(process.env.HARK_UPDATE_TEST_KEY ? [process.env.HARK_UPDATE_TEST_KEY] : [])],
  log,
  onChange: () => broadcast("update", updateState()),
  beforeInstall: async () => pluginManager.stopAll(),
  // En live ? (la mise à jour coupe les overlays quelques secondes : l'accueil demande confirmation)
  isLive: async () => {
    if (!broadcaster) return false;
    const r = await helix("GET", "/streams?user_id=" + encodeURIComponent(broadcaster.id));
    return Array.isArray(r && r.data) && r.data.length > 0;
  },
});
const updateState = () => ({ ...updates.state(), updater: updater.state() });
// Avis de plantage lu, et texte du signalement. En POST : le journal n'est lisible que par les pages de Hark!
// (les pages des plugins peuvent lire les routes GET du cœur).
async function reportAction(req, res, pathname) {
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  if (pathname === "/api/crash/dismiss") { crashGuard.dismiss(); return sendJson(res, { ok: true }); }
  let body;
  try { body = JSON.parse((await readBody(req, 8000)) || "{}"); } catch { return send(res, 400, "text/plain", "JSON attendu"); }
  const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
  const text = buildReport({
    problem: typeof body.problem === "string" ? body.problem : "",
    version: APP_VERSION, launcher: LAUNCHER, port: PORT,
    obs: obs.snapshot(),
    twitch: { connected: !!(tokens && broadcaster), eventSub: eventSubStatus },
    plugins: pluginManager.list(),
    crashes: crashGuard.details(),
    log: read(LOG_FILE),
    previousLog: read(PREVIOUS_LOG_FILE),
  });
  return sendJson(res, { text });
}

async function updateAction(req, res, action) {
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  if (action === "check") { await updates.check(); return sendJson(res, updateState()); }
  if (action === "install" || action === "revert") {
    let body;
    try { body = JSON.parse((await readBody(req, 200)) || "{}"); } catch { return send(res, 400, "text/plain", "JSON attendu"); }
    try {
      if (action === "install") await updater.install({ confirmLive: body.confirmLive === true });
      else await updater.revert();
      return sendJson(res, updateState());
    } catch (err) {
      return sendJson(res, { ...updateState(), failed: err.message, live: !!err.live }, 409);
    }
  }
  if (action === "dismiss") { updater.dismissNotice(); return sendJson(res, updateState()); }
  if (action === "enabled") {
    let body;
    try { body = JSON.parse((await readBody(req, 200)) || "{}"); } catch { return send(res, 400, "text/plain", "JSON attendu"); }
    updates.setEnabled(body.enabled === true);
    return sendJson(res, updateState());
  }
  return send(res, 404, "text/plain", "Action inconnue");
}

// Mode test : faux événement envoyé aux plugins (fenêtre « Tester » du panel, pages du cœur seulement ;
// body.plugin : à ce plugin seulement). Rien ne part vers Twitch.
async function testEvent(req, res) {
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  if (!String(req.headers["content-type"] || "").startsWith("application/json")) return send(res, 415, "text/plain", "JSON attendu");
  try {
    const body = JSON.parse((await readBody(req, 4000)) || "{}");
    const e = makeTestEvent(String(body.type || ""), body, broadcaster);
    const only = typeof body.plugin === "string" && body.plugin ? body.plugin : null;
    const got = pluginManager.dispatchEvent(body.type, e, only);
    log(`Test : ${TEST_TYPES[body.type]} (${got.length ? got.join(", ") : "aucun plugin"}).`);
    return sendJson(res, { type: body.type, plugins: got });
  } catch (err) {
    return send(res, 400, "text/plain", err.message);
  }
}

// Compte bot du chat : activer / désactiver, déconnecter, message de test (depuis l'accueil seulement).
async function botAction(req, res, action) {
  if (action === "auth-status") return sendJson(res, chatBot.authStatus());
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  try {
    if (action === "disconnect") {
      const login = chatBot.user()?.login;
      if (login) ircSender.forget(login);
      chatBot.disconnect();
      return sendJson(res, botState());
    }
    if (action === "enabled") {
      if (!String(req.headers["content-type"] || "").startsWith("application/json")) return send(res, 415, "text/plain", "JSON attendu");
      const body = JSON.parse((await readBody(req, 500)) || "{}");
      chatBot.setEnabled(body.enabled === true);
      return sendJson(res, botState());
    }
    if (action === "style") {
      if (!String(req.headers["content-type"] || "").startsWith("application/json")) return send(res, 415, "text/plain", "JSON attendu");
      chatBot.setStyle(JSON.parse((await readBody(req, 2000)) || "{}"));
      return sendJson(res, botState());
    }
    if (action === "test") {
      if (!broadcaster) return send(res, 409, "text/plain", "Connecte d'abord ton compte Twitch");
      const r = await sendChat("Test de Hark! : voici à quoi ressemblent mes messages dans ton chat.");
      return sendJson(res, { ...r, bot: botState() });
    }
    return send(res, 404, "text/plain", "Action inconnue");
  } catch (err) {
    return send(res, 400, "text/plain", err.message);
  }
}

// Gabarits du cœur pour les emplacements de l'accueil (un thème peut les remplacer).
const HOME_HERO = `<header class="hero">
  <div>
    {{greeting}}
    {{tagline}}
  </div>
  {{actions}}
</header>`;
const HOME_FOOTER = "<footer>{{credits}}{{theme}}<br>{{port}}</footer>";

// Crédit du thème actif, affiché avec ceux de Hark!.
function themeCredit() {
  const t = themeManager.list().themes.find((x) => x.active);
  if (!t) return "";
  return " · thème « " + escapeHtml(t.name) + " »" + (t.author ? " par " + escapeHtml(t.author) : "") +
    (t.license ? " (" + (t.licenseUrl ? `<a href="${escapeHtml(t.licenseUrl)}" target="_blank" rel="noopener">${escapeHtml(t.license)}</a>` : escapeHtml(t.license)) + ")" : "");
}

// Sécurité : seules les requêtes adressées à « localhost » sont acceptées. Un site web malveillant
// qui ferait pointer son propre nom de domaine vers 127.0.0.1 (« DNS rebinding ») est ainsi refusé.
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);

// Des « origines » séparées pour le navigateur : le cœur sur http://localhost, chaque plugin sur
// http://<id>.localhost (même ordinateur). Le navigateur empêche ainsi la page d'un plugin d'agir
// sur le cœur ou sur un autre plugin (par exemple envoyer un message dans le chat à sa place).
const CORE_ORIGIN = `http://localhost:${PORT}`;
const PLUGIN_HOST_RE = new RegExp(`^([a-z0-9][a-z0-9-]{1,39})\\.localhost:${PORT}$`);
const HARK_ORIGIN_RE = new RegExp(`^http://([a-z0-9][a-z0-9-]{1,39}\\.)?localhost:${PORT}$`);
const pluginIdOfPath = (p) => (/^\/plugins\/([a-z0-9][a-z0-9-]{1,39})(\/|$)/.exec(p) || [])[1] || null;
// Outils communs du cœur pour les pages des plugins : /core/client.js (et son relais /core/events-worker.js), /core/forms.js, /core/forms.css, /core/appearance.js.
const CORE_ASSETS = { "client.js": "application/javascript", "events-worker.js": "application/javascript", "forms.js": "application/javascript", "forms.css": "text/css", "appearance.js": "application/javascript", "details.js": "application/javascript" };
const MAX_PLUGIN_ZIP = 100 * 1024 * 1024;

// Anciennes adresses (sources OBS déjà configurées) -> pages et API des plugins officiels.
const LEGACY_ROUTES = {
  "/chat": "/plugins/chat/chat.html",
  "/overlay/alerts": "/plugins/alertes/alerts.html",
  "/overlay/follower": "/plugins/badges-twitch/follower.html",
  "/overlay/subscriber": "/plugins/badges-twitch/subscriber.html",
  "/api/latest": "/plugins/badges-twitch/api/latest",
  "/api/follower": "/plugins/badges-twitch/api/follower",
  "/api/subscriber": "/plugins/badges-twitch/api/subscriber",
  "/follower.txt": "/plugins/badges-twitch/api/follower.txt",
  "/subscriber.txt": "/plugins/badges-twitch/api/subscriber.txt",
};

// Adresse complète d'une page de plugin (/plugins/<id>/…), sur l'origine de ce plugin.
const pluginUrl = (p) => pluginManager.originOf(pluginIdOfPath(p)) + p;

function redirect(res, location) {
  res.writeHead(302, { Location: location, "Cache-Control": "no-store" });
  res.end();
}

function readBuffer(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error(`Fichier trop volumineux (${Math.round(limit / 1048576)} Mo max)`));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const pluginManager = createPluginManager({
  rootDir: ROOT_DIR,
  dataDir: DATA_DIR,
  outputDir: OUTPUT_DIR,
  port: PORT,
  log,
  readJson,
  writeJson,
  sanitizeSettings,
  helix,
  sendChat,
  obs,
  onQuickChanged: () => broadcast("quick", null),
  onPluginsChanged: () => {
    clearTimeout(pluginsChangedTimer);
    pluginsChangedTimer = setTimeout(() => {
      syncSubscriptions();
      broadcast("plugins", pluginManager.list());
      broadcast("hark-scene", { id: null }); // un outil activé / désactivé : les scènes Hark! se recalculent
    }, 300);
  },
});
let pluginsChangedTimer = null;

// --- Scène Hark! : plusieurs overlays dans une seule source plein écran (core/hark-scenes.js) ---------------------
const harkScenes = createHarkScenes({ dataDir: DATA_DIR, readJson, writeJson });
const sceneUrl = (id) => `${CORE_ORIGIN}/scene/${encodeURIComponent(id)}`;

// Mise en page prête à afficher : adresses des overlays (outils actifs seulement), version et suivi de la scène d'OBS.
function resolveScene(layout, catalog = pluginManager.catalog()) {
  const items = [];
  for (const it of layout.items) {
    const p = catalog.find((x) => x.id === it.plugin);
    const s = p && p.sources.find((x) => x.page === it.page);
    if (!s) { items.push({ ...it, url: null, label: it.plugin, missing: true }); continue; }
    const v = it.version && p.versions.find((x) => x.id === it.version);
    // hark-scene=1 : la page suit la scène d'OBS comme une source seule (versions « selon la scène »), même dans un cadre.
    const url = s.url + (s.url.includes("?") ? "&" : "?") + (v ? "v=" + v.id : "hark-scene=1");
    // Même nom que dans l'éditeur (assets/home/hark-scene.js, labelOf) : icône, outil · overlay, version.
    const label = `${s.icon || p.icon || ""} ${p.sources.length > 1 ? p.name + " · " + s.label : p.name}${v ? " · " + v.name : ""}`.trim();
    items.push({ ...it, version: v ? v.id : null, url, label, missing: false });
  }
  const f = formatOf(layout);
  return { id: layout.id, name: layout.name, format: layout.format, width: f.width, height: f.height, url: sceneUrl(layout.id), items, bg: { ...layout.bg, image: harkScenes.hasImage(layout.id) } };
}

// GET /api/hark-scenes : mises en page et overlays possibles (accueil). GET /api/hark-scenes/<id> : une mise en page
// prête à afficher (page /scene/<id>). POST /api/hark-scenes/save | delete | obs : accueil seulement.
async function harkSceneAction(req, res, rest) {
  if (req.headers.origin && req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Réservé aux pages de Hark!");
  if (req.method === "GET") {
    if (!rest) {
      const catalog = pluginManager.catalog();
      const st = obs.status();
      let scenes = [];
      if (st.connected) try { scenes = (await obs.control("scene", "list")).scenes || []; } catch {}
      return sendJson(res, { layouts: harkScenes.list().map((l) => resolveScene(l, catalog)), formats: SCENE_FORMATS, catalog, obs: { connected: !!st.connected, scenes, current: st.scene || null } });
    }
    // Image de fond de l'aperçu : /api/hark-scenes/<id>/fond
    const m = /^(.+)\/fond$/.exec(rest);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (!harkScenes.hasImage(id)) return send(res, 404, "text/plain", "Pas d'image");
      res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.end(fs.readFileSync(harkScenes.imagePath(id)));
    }
    const l = harkScenes.get(decodeURIComponent(rest));
    return l ? sendJson(res, resolveScene(l)) : send(res, 404, "text/plain", "Mise en page introuvable");
  }
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  if (!String(req.headers["content-type"] || "").startsWith("application/json")) return send(res, 415, "text/plain", "JSON attendu");
  try {
    const body = JSON.parse((await readBody(req, rest === "background" ? 3000000 : 100000)) || "{}");
    // Fond de l'aperçu : image du PC (data URL JPEG, réduite par l'éditeur), ou null pour l'enlever.
    if (rest === "background") {
      const id = String(body.id || "");
      const m = body.image == null ? null : /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image));
      if (body.image != null && !m) throw new Error("Image JPEG attendue.");
      harkScenes.setImage(id, m ? Buffer.from(m[1], "base64") : null);
      return sendJson(res, { ok: true, image: harkScenes.hasImage(id) });
    }
    // Fond de l'aperçu : image de la scène d'OBS choisie (jamais enregistrée).
    if (rest === "capture") {
      if (!obs.status().connected) throw new Error("OBS n'est pas connecté.");
      return sendJson(res, { image: await obs.screenshot(String(body.scene || "")) });
    }
    if (rest === "save") {
      const r = harkScenes.save(body.layout);
      broadcast("hark-scene", { id: r.layout.id });
      return sendJson(res, { layout: resolveScene(r.layout), layouts: r.layouts.map((l) => resolveScene(l)) });
    }
    if (rest === "delete") {
      const r = harkScenes.remove(String(body.id || ""));
      broadcast("hark-scene", { id: String(body.id || "") });
      return sendJson(res, { layouts: r.layouts.map((l) => resolveScene(l)) });
    }
    if (rest === "obs") {
      const l = harkScenes.get(String(body.id || ""));
      if (!l) throw new Error("Mise en page introuvable");
      const url = sceneUrl(l.id);
      const r = await obs.addBrowserSource({ scene: body.scene, name: "Hark! · Scène " + l.name, url, width: formatOf(l).width, height: formatOf(l).height, sameAs: (u) => u === url });
      log(`OBS : scène Hark! « ${l.name} » ${r.already ? "déjà dans" : r.created ? "créée dans" : "ajoutée à"} la scène « ${r.scene} ».`);
      return sendJson(res, { ...r, url });
    }
    return send(res, 404, "text/plain", "Action inconnue");
  } catch (err) {
    return send(res, 400, "text/plain", err.message);
  }
}

// POST /api/restart : redémarrage demandé depuis la barre du haut (accueil, panel). Même chemin que la relance
// après une mise à jour : fichier « redemarrer », puis arrêt ; le lanceur relance Hark!.
async function restartAction(req, res) {
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  if (!LAUNCHER) return send(res, 409, "text/plain", "Hark! a été lancé sans lanceur : il ne pourrait pas redémarrer tout seul. Ferme-le puis relance-le.");
  if (updater.isBusy()) return send(res, 409, "text/plain", "Une mise à jour est en cours : attends qu'elle se termine.");
  fs.writeFileSync(path.join(DIR, "redemarrer"), "");
  log("Redémarrage demandé depuis l'accueil.");
  sendJson(res, { ok: true });
  setTimeout(() => process.exit(0), 600);
}

// Page plein écran d'une mise en page (source navigateur d'OBS, 1920×1080, fond transparent).
function scenePage(id) {
  return (nonce) => `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Scène Hark!</title>
<link rel="stylesheet" href="/assets/scene/scene.css"></head>
<body data-scene="${escapeHtml(id)}"><div id="stage"></div>
<script src="/assets/scene/scene.js"></script></body></html>`;
}

const themeManager = createThemeManager({
  rootDir: ROOT_DIR,
  dataDir: DATA_DIR,
  log,
  readJson,
  writeJson,
  onChanged: (appearance) => broadcast("appearance", appearance),
});

// Actions sur les thèmes et l'apparence depuis l'onglet Réglages (POST, page du cœur uniquement).
async function themeAction(req, res, action) {
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  try {
    if (action === "upload") {
      if (!String(req.headers["content-type"] || "").startsWith("application/octet-stream")) return send(res, 415, "text/plain", "Fichier .zip attendu");
      return sendJson(res, themeManager.prepareInstall(await readBuffer(req, MAX_PLUGIN_ZIP)));
    }
    if (!String(req.headers["content-type"] || "").startsWith("application/json")) return send(res, 415, "text/plain", "JSON attendu");
    const body = JSON.parse((await readBody(req)) || "{}");
    if (action === "bundled") return sendJson(res, themeManager.prepareBundled(body.id));
    switch (action) {
      case "scan": themeManager.scan(); break;
      case "confirm": themeManager.confirmInstall(body.token, body.activate !== false); break;
      case "cancel": themeManager.cancelInstall(body.token); break;
      case "activate": themeManager.activate(body.id ?? null); break;
      case "uninstall": themeManager.uninstall(body.id); break;
      case "mode": themeManager.setMode(body.mode); break;
      default: return send(res, 404, "text/plain", "Action inconnue");
    }
    return sendJson(res, themeManager.list());
  } catch (err) {
    log("Thèmes :", err.message);
    return send(res, 400, "text/plain", err.message);
  }
}

// Fichiers du thème actif, pour toutes les origines (cœur et onglets des plugins) : styles, images, polices,
// réglages d'apparence, et l'iframe isolée de son script de style. Le HTML d'un thème n'est jamais servi ici :
// ses gabarits passent par le nettoyage des emplacements.
function serveTheme(req, res, url) {
  let name;
  try { name = decodeURIComponent(url.pathname.slice(7)); } catch { return send(res, 400, "text/plain", "Adresse invalide"); }
  const headers = (type) => ({
    "Content-Type": type + (/^text\/|javascript|json/.test(type) ? "; charset=utf-8" : ""),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
    // Ouvert seul dans un onglet (un SVG par exemple), un fichier du thème ne peut rien exécuter.
    "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:",
  });
  const reply = (type, body) => { res.writeHead(200, headers(type)); res.end(body); };
  if (name === "@appearance.json") return reply("application/json", JSON.stringify(themeManager.appearance()));
  const sheet = /^@(home|panel|plugins)\.css$/.exec(name);
  if (sheet) return reply("text/css", themeManager.stylesheet(sheet[1]));
  if (name === "@runtime.js") return reply("application/javascript", fs.readFileSync(path.join(ASSETS_DIR, "theme", "runtime.js")));
  if (name === "@sandbox.html") {
    const script = themeManager.activeScript();
    if (!script) return send(res, 404, "text/plain", "Ce thème n'a pas de script");
    const file = script.split("/").map(encodeURIComponent).join("/");
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      // Script de style du thème : origine opaque, aucun réseau, aucune autre ressource que ces deux scripts.
      "Content-Security-Policy": `sandbox allow-scripts; default-src 'none'; script-src ${CORE_ORIGIN}/theme/@runtime.js ${CORE_ORIGIN}/theme/${file}`,
    });
    return res.end(`<!DOCTYPE html><meta charset="utf-8"><script src="${CORE_ORIGIN}/theme/@runtime.js"></script><script src="${CORE_ORIGIN}/theme/${file}"></script>`);
  }
  const f = themeManager.file(name);
  if (!f) return send(res, 404, "text/plain", "Introuvable");
  return reply(f.type, f.data);
}

// Liens « Pilotage » du menu de gauche, les mêmes sur l'accueil et sur le panel (sur le panel, ils mènent à l'accueil).
function pilotageNav(home) {
  const list = pluginManager.list();
  const sources = list.filter((p) => p.status === "active" && p.sources.length).length; // widgets (plugins avec sources)
  const item = (tab, icon, label, extra = "") => `<a class="nav-item" href="${home ? "" : "/"}#${tab}"${home ? ` data-tab="${tab}"` : ""}>`
    + `<span class="nav-ico">${ICONS[icon]}</span><span class="nav-text">${label}</span>${extra}</a>`;
  const dot = (id) => (home ? `<span class="alert-dot" id="${id}" hidden></span>` : "");
  return [
    item("dashboard", "dashboard", "Accueil"),
    item("plugins", "plugins", "Mes outils", dot("plugins-alert") + `<span class="count"${home ? ' id="plugins-count"' : ""}>${list.length}</span>`),
    item("sources", "sources", "Dans OBS", `<span class="count">${sources}</span>`),
    item("scene", "scene", "Scène Hark!"),
  ].join("\n    ");
}

// Liens « Réglages » de Hark! lui-même (connexions, sauvegarde, apparence…), sous les raccourcis des outils.
function reglagesNav(home) {
  const item = (tab, icon, label, extra = "", also = "") => `<a class="nav-item" href="${home ? "" : "/"}#${tab}"${home ? ` data-tab="${tab}"` : ""}${home && also ? ` data-also="${also}"` : ""}>`
    + `<span class="nav-ico">${ICONS[icon]}</span><span class="nav-text">${label}</span>${extra}</a>`;
  const dot = (id) => (home ? `<span class="alert-dot" id="${id}" hidden></span>` : "");
  return [
    item("connexions", "obs", "Connexions", dot("obs-alert") + dot("bot-alert"), "obs bot"),
    item("backup", "backup", "Sauvegarde"),
    item("settings", "appearance", "Apparence"),
    item("about", "about", "À propos", dot("update-alert")),
  ].join("\n    ");
}

// Panel : page statique du cœur, complétée par les réglages d'apparence et les emplacements du thème.
function panelPage() {
  const credits = 'Hark! par Harkhenon · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.fr" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a> · gratuit, même pour vos lives monétisés';
  const look = themeManager.appearance();
  const fills = {
    appearance: escapeHtml(JSON.stringify(look)),
    stamp: String(look.stamp),
    "slot:background": themeManager.slot("background", {}, "").replace(/^<div class="theme-slot"/, '<div class="theme-slot theme-background" aria-hidden="true"'),
    "slot:panel.brand": themeManager.slot("panel.brand", { brand: '<h1 class="brand">Hark<span>!</span> <small>panel</small></h1>' }, "{{brand}}"),
    version: escapeHtml(readJson(path.join(ROOT_DIR, "package.json"), {}).version || "?"),
    port: String(PORT),
    ...Object.fromEntries(Object.entries(ICONS).map(([k, v]) => ["icon:" + k, v])),
    "slot:panel.footer": themeManager.slot("panel.footer", { credits, theme: themeCredit() }, '<p class="credits">{{credits}}{{theme}}</p>'),
    "nav:pilotage": pilotageNav(false),
    "nav:reglages": reglagesNav(false),
    tipeee: tipeeeButton,
    restart: restartButton(),
  };
  return fs.readFileSync(PANEL_FILE, "utf8").replace(/\{\{(appearance|stamp|version|port|tipeee|restart|nav:pilotage|nav:reglages|icon:\w+|slot:[\w.-]+)\}\}/g, (m, key) => fills[key] ?? "");
}

// Actions sur les plugins depuis l'accueil (POST JSON, page du cœur uniquement).
async function pluginAction(req, res, action) {
  if (req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
  if (req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!");
  try {
    if (action === "upload") {
      if (!String(req.headers["content-type"] || "").startsWith("application/octet-stream")) return send(res, 415, "text/plain", "Fichier .zip attendu");
      return sendJson(res, pluginManager.prepareInstall(await readBuffer(req, MAX_PLUGIN_ZIP)));
    }
    if (!String(req.headers["content-type"] || "").startsWith("application/json")) return send(res, 415, "text/plain", "JSON attendu");
    const body = JSON.parse((await readBody(req)) || "{}");
    if (action === "bundled") return sendJson(res, pluginManager.prepareBundled(body.id));
    switch (action) {
      case "scan": pluginManager.scan(); break;
      case "quick": pluginManager.quickAction(body.plugin, String(body.action || "")); break;
      case "confirm": pluginManager.confirmInstall(body.token); break;
      case "cancel": pluginManager.cancelInstall(body.token); break;
      case "enable": pluginManager.enable(body.id); break;
      case "disable": pluginManager.disable(body.id); break;
      case "uninstall": pluginManager.uninstall(body.id, body.keepData !== false); break;
      default: return send(res, 404, "text/plain", "Action inconnue");
    }
    return sendJson(res, pluginManager.list());
  } catch (err) {
    log("Plugins :", err.message);
    return send(res, 400, "text/plain", err.message);
  }
}

const handler = async (req, res) => {
  const host = String(req.headers.host || "").toLowerCase();
  if (!ALLOWED_HOSTS.has(host) && !PLUGIN_HOST_RE.test(host)) {
    return send(res, 403, "text/plain", "Accès refusé : utilise http://localhost:" + PORT);
  }
  const hostName = host.replace(/:\d+$/, "");
  res.harkOrigin = HARK_ORIGIN_RE.test(String(req.headers.origin || "")) ? req.headers.origin : null;
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    // Outils communs pour les pages des plugins (réglages, événements en direct, formulaires).
    if (url.pathname.startsWith("/core/")) {
      const name = url.pathname.slice(6);
      if (!Object.hasOwn(CORE_ASSETS, name)) return send(res, 404, "text/plain", "Introuvable");
      return send(res, 200, CORE_ASSETS[name], fs.readFileSync(path.join(ASSETS_DIR, "core", name), "utf8"));
    }

    // Thème actif : styles, images et polices, aussi pour les onglets des plugins (voir serveTheme).
    if (url.pathname.startsWith("/theme/")) return serveTheme(req, res, url);

    // Origine d'un plugin (http://<id>.localhost) : uniquement ses propres pages, réglages et API.
    const pluginHost = (PLUGIN_HOST_RE.exec(host) || [])[1] || null;
    const pathPlugin = pluginIdOfPath(url.pathname);
    // Plugin renommé : ses anciennes adresses (sources OBS déjà configurées) mènent au nouveau.
    if (pathPlugin && Object.hasOwn(RENAMED_PLUGINS, pathPlugin)) {
      const newId = RENAMED_PLUGINS[pathPlugin];
      return redirect(res, pluginUrl(`/plugins/${newId}` + url.pathname.slice(`/plugins/${pathPlugin}`.length)) + url.search);
    }
    if (pluginHost) {
      if (pathPlugin !== pluginHost) return redirect(res, pathPlugin ? pluginUrl(url.pathname) + url.search : CORE_ORIGIN + req.url);
      // Une modification ne peut venir que des pages de ce plugin (ou d'OBS, sans origine).
      if (req.method !== "GET" && req.method !== "HEAD" && req.headers.origin && req.headers.origin !== pluginManager.originOf(pluginHost)) {
        return send(res, 403, "text/plain", "Action réservée aux pages de ce plugin");
      }
      return await pluginManager.handleHttp(req, res, url, { send, sendJson, readBody, uploadMedia, MEDIA_TYPES });
    }
    if (url.pathname.startsWith("/plugins/")) {
      return pathPlugin ? redirect(res, pluginUrl(url.pathname) + url.search) : send(res, 404, "text/plain", "Introuvable");
    }

    // Pages du cœur : toujours sur http://localhost.
    if (hostName !== "localhost" && (url.pathname === "/" || url.pathname === "/panel")) return redirect(res, CORE_ORIGIN + req.url);
    // Toute modification du cœur venant d'une autre page (un plugin, un site web) est refusée.
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers.origin && req.headers.origin !== CORE_ORIGIN) {
      return send(res, 403, "text/plain", "Action réservée aux pages de Hark!");
    }
    // Anciennes adresses des modules devenus des plugins (sources OBS déjà configurées).
    if (Object.hasOwn(LEGACY_ROUTES, url.pathname)) return redirect(res, pluginUrl(LEGACY_ROUTES[url.pathname]) + url.search);
    // Anciens fichiers du dossier media/ (images et sons des alertes, déplacés dans le plugin Alertes).
    if (url.pathname.startsWith("/media/")) return redirect(res, pluginUrl("/plugins/alertes/media/" + url.pathname.slice(7)));
    if (url.pathname.startsWith("/api/plugins/")) return await pluginAction(req, res, url.pathname.slice(13));
    if (url.pathname === "/api/plugins") return sendJson(res, pluginManager.list());
    if (url.pathname === "/api/themes") return sendJson(res, themeManager.list());
    if (url.pathname === "/api/themes/preview" || url.pathname === "/api/themes/license") {
      const id = url.searchParams.get("id");
      if (url.pathname.endsWith("/license")) {
        const text = themeManager.licenseText(id);
        if (text === null) return send(res, 404, "text/plain", "Ce thème n'a pas de fichier de licence");
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
        return res.end(text);
      }
      const img = themeManager.previewImage(id);
      if (!img) return send(res, 404, "text/plain", "Pas d'aperçu");
      res.writeHead(200, { "Content-Type": img.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
        "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'" });
      return res.end(img.data);
    }
    if (url.pathname.startsWith("/api/themes/")) return await themeAction(req, res, url.pathname.slice(12));
    if (url.pathname.startsWith("/api/obs/")) return await obsAction(req, res, url.pathname.slice(9));
    if (url.pathname.startsWith("/api/bot/")) return await botAction(req, res, url.pathname.slice(9));
    if (url.pathname === "/api/test/types") {
      // ?plugin=<id> : seulement les événements que ce plugin écoute (et qu'il peut recevoir : plugin lancé).
      const id = url.searchParams.get("plugin");
      if (!id) return sendJson(res, TEST_TYPES);
      const p = pluginManager.get(id);
      const events = p && p.child ? p.manifest.permissions.events : [];
      return sendJson(res, Object.fromEntries(Object.entries(TEST_TYPES).filter(([t]) => events.includes(t))));
    }
    if (url.pathname.startsWith("/api/backup/")) return await backupAction(req, res, url.pathname.slice(12));
    if (url.pathname === "/api/sources") {
      // Noms des sources et des scènes d'OBS : pour les pages du cœur seulement (pas pour les pages des plugins).
      if (req.headers.origin && req.headers.origin !== CORE_ORIGIN) return send(res, 403, "text/plain", "Réservé à l'accueil de Hark!");
      return sendJson(res, await sourcesState());
    }
    if (url.pathname.startsWith("/api/sources/")) return await sourcesAction(req, res, url.pathname.slice(13));
    if (url.pathname === "/api/hark-scenes" || url.pathname.startsWith("/api/hark-scenes/")) return await harkSceneAction(req, res, url.pathname.slice(17));
    if (url.pathname.startsWith("/scene/")) {
      const id = decodeURIComponent(url.pathname.slice(7));
      if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) return send(res, 404, "text/plain", "Introuvable");
      return sendPage(res, scenePage(id));
    }
    if (url.pathname === "/api/update") { updates.refreshIfStale(); return sendJson(res, updateState()); }
    if (url.pathname.startsWith("/api/update/")) return await updateAction(req, res, url.pathname.slice(12));
    if (url.pathname === "/api/restart") return await restartAction(req, res);
    if (url.pathname === "/api/crash/dismiss" || url.pathname === "/api/report") return await reportAction(req, res, url.pathname);
    if (url.pathname === "/api/test/event") return await testEvent(req, res);

    // CSS et JS des pages : /assets/<page>/<fichier>.css|.js, uniquement dans les dossiers prévus.
    if (url.pathname.startsWith("/assets/")) {
      const [, , page, name = ""] = url.pathname.split("/");
      const type = ASSET_TYPES[path.extname(name).toLowerCase()];
      const file = path.join(ASSETS_DIR, page || "", path.basename(name));
      if (!ASSET_PAGES.has(page) || !type || !fs.existsSync(file)) return send(res, 404, "text/plain", "Introuvable");
      return send(res, 200, type, fs.readFileSync(file, "utf8"));
    }

    switch (url.pathname) {
      case "/":
        return sendPage(res, homePage);

      case "/api/auth/status":
        return sendJson(res, { status: deviceAuth?.status || "none", error: deviceAuth?.error || null });

      case "/auth": {
        const dest = req.headers["sec-fetch-dest"];
        if (dest && dest !== "document") return send(res, 403, "text/plain", "À ouvrir comme une page");
        if (!CLIENT_ID) {
          return send(res, 500, "text/html", "<p style='font-family:sans-serif'>Aucune application Twitch configurée " +
            "(identifiant manquant dans server.js ou config.json).</p>");
        }
        if (USE_DEVICE_FLOW) {
          try {
            const auth = await startDeviceAuth();
            return sendPage(res, (nonce) => devicePage(auth, nonce));
          } catch (err) {
            log(err.message);
            return send(res, 502, "text/plain", err.message);
          }
        }
        const authUrl = new URL("https://id.twitch.tv/oauth2/authorize");
        const oauthState = crypto.randomBytes(16).toString("hex");
        for (const [k, t] of oauthStates) if (t < Date.now()) oauthStates.delete(k);
        oauthStates.set(oauthState, Date.now() + 10 * 60 * 1000);
        authUrl.search = new URLSearchParams({
          state: oauthState,
          client_id: CLIENT_ID,
          redirect_uri: REDIRECT_URI,
          response_type: "code",
          scope: ALL_SCOPES.join(" "),
          force_verify: "true",
        });
        res.writeHead(302, { Location: authUrl.toString() });
        return res.end();
      }

      // Compte bot du chat : connexion par code, avec le compte du bot (fenêtre privée conseillée).
      case "/auth/bot": {
        const dest = req.headers["sec-fetch-dest"];
        if (dest && dest !== "document") return send(res, 403, "text/plain", "À ouvrir comme une page");
        if (!broadcaster) { res.writeHead(302, { Location: "/" }); return res.end(); }
        try {
          const auth = await chatBot.startAuth(broadcaster.id);
          return sendPage(res, (nonce) => devicePage(auth, nonce, {
            title: "Compte bot du chat",
            intro: `<p>Connecte ici le <b>second compte Twitch</b> qui écrira dans ton chat à la place de <b>${escapeHtml(broadcaster.login)}</b>.</p>
<p class="tip">⚠️ Ton navigateur est sûrement connecté à Twitch avec ton compte principal. <b>Copie le lien</b>, ouvre-le dans une
<b>fenêtre de navigation privée</b> (Ctrl + Maj + N), connecte-toi avec le compte du bot, puis valide ce code :</p>`,
            copyLink: true,
            statusUrl: "/api/bot/auth-status",
            retryUrl: "/auth/bot",
            back: "/#bot",
          }));
        } catch (err) {
          log(err.message);
          return send(res, 502, "text/plain", err.message);
        }
      }

      case "/api/bot":
        return sendJson(res, botState());

      case "/callback": {
        const code = url.searchParams.get("code");
        if (!code) return send(res, 400, "text/plain", "Autorisation refusée : " + (url.searchParams.get("error_description") || "pas de code"));
        const st = url.searchParams.get("state") || "";
        if (!oauthStates.has(st) || oauthStates.get(st) < Date.now()) return send(res, 400, "text/plain", "Connexion expirée ou non demandée par Hark! : recommence depuis l'accueil.");
        oauthStates.delete(st);
        await exchangeCode(code);
        if (ws) { ws.onclose = null; ws.close(); ws = null; }
        await start();
        res.writeHead(302, { Location: "/" });
        return res.end();
      }

      case "/panel":
        return sendPage(res, panelPage);

      case "/api/server":
        return sendJson(res, {
          version: readJson(path.join(ROOT_DIR, "package.json"), {}).version || "?",
          port: PORT,
          dataDir: DATA_DIR,
          pluginsDir: pluginManager.PLUGINS_DIR,
        });

      case "/api/stats":
        if (!sampler.last) takeSample();
        return sendJson(res, {
          ...sampler.last,
          every: STATS_EVERY,
          history: sampler.history,
          twitch: { connected: !!(tokens && broadcaster), login: broadcaster?.login || null, eventSub: eventSubStatus },
          obs: obs.snapshot(),
        });

      case "/api/obs":
        return sendJson(res, obs.snapshot());

      case "/api/status":
        return sendJson(res, {
          connected: !!(tokens && broadcaster),
          login: broadcaster?.login || null,
          eventSub: eventSubStatus,
          missingScopes: tokens ? missingScopes() : [],
          bot: botState(),
          crash: crashGuard.notice(),
        });

      case "/api/events": {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store",
          ...corsHeaders(res),
          Connection: "keep-alive",
        });
        res.write("retry: 3000\n\n");
        eventClients.add(res);
        const ping = setInterval(() => res.write(": ping\n\n"), 25000);
        req.on("close", () => {
          clearInterval(ping);
          eventClients.delete(res);
        });
        return;
      }

      default:
        return send(res, 404, "text/plain", "Introuvable");
    }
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
  try { fs.renameSync(LOG_FILE, PREVIOUS_LOG_FILE); } catch { /* premier lancement */ }
  fs.writeFileSync(LOG_FILE, "");
  crashGuard.start();
  log(`API démarrée sur http://localhost:${PORT}`);
  migrate(DATA_DIR, log); // données d'avant les plugins -> dossiers des plugins (une seule fois)
  pluginManager.scan();
  start();
  obs.connect();
  updater.start();
  supporters.refresh();
});

// Les plugins s'arrêtent avec le serveur (ils le font aussi seuls s'il plante).
process.on("exit", () => { obs.stop(); pluginManager.stopAll(); });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));
