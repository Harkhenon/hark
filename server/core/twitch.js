// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Connexion du compte Twitch du streamer : autorisation (par code, ou classique avec une application personnelle),
// jetons et leur rafraîchissement, appels à l'API Helix, événements en temps réel (EventSub).
// Le jeton est gardé dans tokens.json, jamais donné aux plugins ni écrit dans le journal.

const fs = require("fs");
const crypto = require("crypto");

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

// wantedEvents() : types d'événements voulus par les plugins actifs ; eventTypes : leur version et leur condition.
// onConnected({ id, login, scopes }) à chaque connexion, onEvent(type, événement) pour chaque événement reçu.
function createTwitch({ tokensFile, clientId, clientSecret, port, eventTypes, log, readJson, writeJson, wantedEvents, onConnected, onEvent }) {
  const redirectUri = `http://localhost:${port}/callback`;
  let tokens = readJson(tokensFile, null);
  let broadcaster = null; // { id, login }
  let eventSubStatus = "déconnecté";

  function save() {
    if (tokens) writeJson(tokensFile, tokens);
    else fs.rmSync(tokensFile, { force: true });
  }

  const granted = () => (tokens && Array.isArray(tokens.scope) ? tokens.scope : []);
  // Autorisations qui manquent au jeton actuel (compte connecté avant l'ajout d'une fonctionnalité).
  const missingScopes = () => SCOPES.filter((s) => !granted().includes(s));

  // Connexion classique (avec clé secrète) : adresse où envoyer le navigateur, puis retour sur /callback. La valeur
  // « state », à usage unique, prouve que le retour répond à une demande de Hark!.
  const oauthStates = new Map(); // « state » -> expiration

  function authorizeUrl() {
    const url = new URL("https://id.twitch.tv/oauth2/authorize");
    const state = crypto.randomBytes(16).toString("hex");
    for (const [k, t] of oauthStates) if (t < Date.now()) oauthStates.delete(k);
    oauthStates.set(state, Date.now() + 10 * 60 * 1000);
    url.search = new URLSearchParams({
      state,
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: ALL_SCOPES.join(" "),
      force_verify: "true",
    });
    return url.toString();
  }

  // Renvoie false si ce retour n'a pas été demandé, a expiré ou a déjà servi.
  async function finishLogin(state, code) {
    if (!oauthStates.has(state) || oauthStates.get(state) < Date.now()) return false;
    oauthStates.delete(state);
    await exchangeCode(code);
    await restart();
    return true;
  }

  async function exchangeCode(code) {
    const res = await fetch("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    });
    if (!res.ok) throw new Error(`Échange du code refusé (${res.status}) : ${await res.text()}`);
    tokens = await res.json();
    save();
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
        client_id: clientId,
        // Application publique (connexion par code) : pas de clé secrète au rafraîchissement.
        ...(clientSecret ? { client_secret: clientSecret } : {}),
        refresh_token: tokens.refresh_token,
        grant_type: "refresh_token",
      }),
    });
    if (!res.ok) {
      if (res.status !== 400 && res.status !== 401) throw new Error(`Twitch ne répond pas au rafraîchissement du token (${res.status}), nouvel essai plus tard.`);
      tokens = null;
      save();
      throw new Error("Rafraîchissement du token impossible, reconnecte-toi sur http://localhost:" + port);
    }
    tokens = await res.json();
    save();
    log("Token rafraîchi.");
  }

  // Connexion par code (Device Code Flow) : le serveur demande un code à Twitch, l'utilisateur
  // le valide sur twitch.tv/activate, et le serveur interroge Twitch jusqu'à recevoir le token.
  let deviceAuth = null; // { userCode, verificationUri, expiresAt, status: "pending" | "done" | "error", error }

  async function startDeviceAuth() {
    if (deviceAuth?.status === "pending" && Date.now() < deviceAuth.expiresAt - 30000) return deviceAuth;
    const res = await fetch("https://id.twitch.tv/oauth2/device", {
      method: "POST",
      body: new URLSearchParams({ client_id: clientId, scopes: ALL_SCOPES.join(" ") }),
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
            client_id: clientId,
            scopes: ALL_SCOPES.join(" "),
            device_code: deviceCode,
            grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          tokens = body;
          save();
          auth.status = "done";
          log("Compte Twitch connecté (connexion par code).");
          await restart();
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

  // Appel à l'API Helix, avec rafraîchissement automatique du token si expiré.
  async function helix(method, endpoint, body, retried = false) {
    if (!tokens) throw new Error("Non connecté à Twitch");
    const res = await fetch("https://api.twitch.tv/helix" + endpoint, {
      method,
      headers: {
        "Client-Id": clientId,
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

  async function start() {
    if (!tokens) {
      log(`Pas encore connecté. Ouvre http://localhost:${port} pour lier ton compte Twitch.`);
      return;
    }
    try {
      const users = await helix("GET", "/users");
      broadcaster = { id: users.data[0].id, login: users.data[0].login };
      log(`Connecté en tant que ${broadcaster.login} (${broadcaster.id}).`);
      onConnected({ ...broadcaster, scopes: Array.isArray(tokens.scope) ? tokens.scope : [] });
      if (missingScopes().length) {
        log(`Autorisations manquantes (${missingScopes().join(", ")}) : reconnecte ton compte sur http://localhost:${port}`);
      }
      connectEventSub();
    } catch (err) {
      log("Erreur au démarrage :", err.message);
    }
  }

  // Nouveau compte connecté : la session en cours est abandonnée (sans relance automatique), puis tout repart.
  function restart() {
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
    return start();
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
      const wanted = wantedEvents();
      for (const type of wanted) {
        if (subscribedTypes.has(type) || eventSubSession !== session) continue;
        const def = eventTypes[type];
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
        onEvent(msg.payload.subscription.type, msg.payload.event);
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

  return {
    start,
    helix,
    refresh: refreshTokens,
    syncSubscriptions,
    // Avec une clé secrète : connexion classique (redirection vers /callback).
    // Sans : connexion par code à saisir sur twitch.tv/activate (« Device Code Flow »).
    usesCode: !clientSecret,
    startDeviceAuth,
    authStatus: () => ({ status: deviceAuth?.status || "none", error: deviceAuth?.error || null }),
    authorizeUrl,
    finishLogin,
    user: () => broadcaster,
    token: () => tokens?.access_token,
    hasScope: (scope) => granted().includes(scope),
    // missing : vide tant qu'aucun compte n'est connecté.
    state: () => ({ connected: !!(tokens && broadcaster), login: broadcaster?.login || null, eventSub: eventSubStatus, missing: tokens ? missingScopes() : [] }),
  };
}

module.exports = { createTwitch };
