// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Connexion du compte Twitch du streamer : autorisation (par code, ou classique avec une application personnelle),
// jetons et leur rafraîchissement, appels à l'API Helix, événements en temps réel (EventSub).
// Le jeton est gardé dans tokens.json, jamais donné aux plugins ni écrit dans le journal.

const fs = require("fs");
const crypto = require("crypto");
const { readJson, writeJson } = require("./files");
const { createTwitchAuth, single } = require("./twitch-auth");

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
  "channel:read:goals",         // objectifs créés sur Twitch (plugin Objectifs)
  "channel:manage:redemptions", // créer les récompenses, valider ou rembourser (plugin Points de chaîne)
  "channel:manage:raids",       // lancer ou annuler un raid depuis Hark! (plugin Raids)
  "moderator:manage:chat_settings", // modes du chat (plugins Raids et Sécurité du chat)
  "channel:manage:polls",       // sondages de Twitch (plugin Sondages)
  "channel:manage:predictions", // prédictions de Twitch (plugin Sondages)
  "moderator:manage:chat_messages", // effacer un message ou vider le chat (plugin Sécurité du chat)
  "moderator:manage:banned_users", // exclure, bannir, pardonner (plugin Sécurité du chat)
  "moderator:manage:warnings",  // avertissement officiel de Twitch (plugin Sécurité du chat)
];
const ALL_SCOPES = [...SCOPES, ...OPTIONAL_SCOPES];
const START_RETRY = Number(process.env.HARK_TEST_TWITCH_RETRY) || 10000; // premier nouvel essai du démarrage (tests : plus court)
const START_RETRY_MAX = 5 * 60 * 1000;
const RESYNC_AFTER_REVOCATION = Number(process.env.HARK_TEST_TWITCH_RETRY) || 60000;
const SEEN_MAX = 2000; // identifiants d'événements retenus contre les doublons
// Temps réel coupé : nouvel essai après 5 s, puis de plus en plus espacé (panne de Twitch) jusqu'à 2 min.
const RECONNECT_FIRST = Number(process.env.HARK_TEST_TWITCH_RECONNECT) || 5000;
const RECONNECT_MAX = 2 * 60 * 1000;

// Raison lisible d'un abonnement refusé par Twitch (affichée dans Paramètres → Connexions).
function refusalReason(err) {
  if (err.status === 401 || err.status === 403) return "autorisation manquante, reconnecte ton compte Twitch";
  if (err.status === 429) return "trop d'abonnements en même temps, nouvel essai bientôt";
  if (err.status >= 400 && err.status < 500) return "refusé par Twitch";
  return "Twitch ne répond pas, nouvel essai bientôt";
}
const REVOCATION_REASONS = {
  authorization_revoked: "autorisation retirée, reconnecte ton compte Twitch",
  user_removed: "compte Twitch introuvable",
  version_removed: "plus proposé par Twitch, une mise à jour de Hark! est nécessaire",
};

// wantedEvents() : types d'événements voulus par les plugins actifs ; eventTypes : leur version et leur condition.
// onConnected({ id, login, scopes }) à chaque connexion, onEvent(type, événement) pour chaque événement reçu.
function createTwitch({ tokensFile, clientId, clientSecret, port, eventTypes, log, wantedEvents, onConnected, onEvent }) {
  const redirectUri = `http://localhost:${port}/callback`;
  const oauth = createTwitchAuth({ clientId, clientSecret });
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
    tokens = await oauth.exchange(code, redirectUri);
    save();
    await restart();
    return true;
  }

  const refreshTokens = single(async () => {
    if (!tokens?.refresh_token) throw new Error("Non connecté à Twitch");
    tokens = await oauth.refresh(tokens.refresh_token, "du token");
    save();
    if (!tokens) throw new Error("Rafraîchissement du token impossible, reconnecte-toi sur http://localhost:" + port);
    log("Token rafraîchi.");
  });

  // Vérification horaire du jeton demandée par Twitch : un compte délié depuis Twitch est repéré même sans activité.
  // Jeton refusé et pas renouvelable : le temps réel s'arrête, l'accueil demande de reconnecter le compte.
  oauth.validateEvery({
    token: () => tokens?.access_token,
    renew: async () => {
      try { await refreshTokens(); } catch (err) { if (!tokens) stopEventSub(); throw err; }
    },
    label: "Twitch", log,
  });

  const device = oauth.deviceLogin({
    scopes: ALL_SCOPES, log, logAs: "Connexion par code", expired: "Le code a expiré. Recommence la connexion.",
    async onTokens(received, auth) {
      tokens = received;
      save();
      auth.status = "done";
      log("Compte Twitch connecté (connexion par code).");
      await restart();
    },
  });

  async function helix(method, endpoint, body) {
    if (!tokens) throw new Error("Non connecté à Twitch");
    return oauth.helix(method, endpoint, body, () => tokens?.access_token, refreshTokens);
  }

  // Démarrage manqué (réseau pas encore prêt quand OBS lance Hark!, panne de Twitch) : nouvel essai de plus en plus
  // espacé, 10 s puis jusqu'à 5 min, tant que le compte reste lié.
  let startTimer = null, startDelay = START_RETRY;

  async function start() {
    clearTimeout(startTimer);
    startTimer = null;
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
      startDelay = START_RETRY;
      if (!ws) connectEventSub();
    } catch (err) {
      if (!tokens) return log("Erreur au démarrage :", err.message); // compte à reconnecter : inutile d'insister
      log(`Erreur au démarrage : ${err.message}. Nouvel essai dans ${Math.round(startDelay / 1000)} s.`);
      startTimer = setTimeout(start, startDelay);
      startTimer.unref?.();
      startDelay = Math.min(START_RETRY_MAX, startDelay * 2);
    }
  }

  // Nouveau compte connecté : la session en cours est abandonnée (sans relance automatique), puis tout repart.
  function restart() {
    stopEventSub();
    startDelay = START_RETRY;
    return start();
  }

  let ws = null;
  let keepaliveTimer = null;
  let eventSubSession = null; // identifiant de la session WebSocket en cours
  const subscribedTypes = new Map(); // type d'événement -> identifiant de l'abonnement Twitch
  // Twitch peut envoyer deux fois le même événement (même message_id) : le second est ignoré (une alerte en double…).
  const seenMessages = new Map(); // message_id -> heure de réception
  function alreadySeen(id) {
    if (!id) return false;
    if (seenMessages.has(id)) return true;
    seenMessages.set(id, Date.now());
    if (seenMessages.size > SEEN_MAX) { // les plus anciens d'abord (ordre d'insertion)
      for (const k of seenMessages.keys()) { seenMessages.delete(k); if (seenMessages.size <= SEEN_MAX / 2) break; }
    }
    return false;
  }
  let resyncTimer = null;
  // Événements voulus que Twitch n'envoie pas : type -> raison (affichés dans Paramètres → Connexions).
  const refused = new Map();
  let reconnectTimer = null, reconnectDelay = RECONNECT_FIRST;
  const scheduleResync = () => {
    clearTimeout(resyncTimer);
    resyncTimer = setTimeout(syncSubscriptions, RESYNC_AFTER_REVOCATION);
    resyncTimer.unref?.();
  };

  // Arrête le temps réel sans nouvel essai (compte délié ou changé).
  function stopEventSub() {
    clearTimeout(reconnectTimer);
    clearTimeout(keepaliveTimer);
    clearTimeout(resyncTimer);
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
    eventSubSession = null;
    subscribedTypes.clear();
    refused.clear();
    eventSubStatus = "déconnecté";
  }

  // Abonne la session EventSub aux événements voulus par les plugins actifs et
  // retire ceux dont plus personne n'a besoin (plugin désactivé). Appels mis en file.
  let syncChain = Promise.resolve();
  function syncSubscriptions() {
    syncChain = syncChain.then(async () => {
      if (!eventSubSession || !broadcaster) return;
      const session = eventSubSession;
      const wanted = wantedEvents();
      for (const type of refused.keys()) if (!wanted.has(type)) refused.delete(type);
      let retry = false;
      for (const type of wanted) {
        if (subscribedTypes.has(type) || eventSubSession !== session) continue;
        const def = eventTypes[type];
        if (def.scope && !granted().includes(def.scope)) { refused.delete(type); continue; } // autorisation facultative pas encore donnée
        try {
          const r = await helix("POST", "/eventsub/subscriptions", {
            type: def.twitch || type,
            version: def.version,
            condition: def.condition ? def.condition(broadcaster.id) : { broadcaster_user_id: broadcaster.id },
            transport: { method: "websocket", session_id: session },
          });
          subscribedTypes.set(type, r?.data?.[0]?.id);
          refused.delete(type);
          log("EventSub abonné à", type);
        } catch (err) {
          log("EventSub échec pour", type, ":", err.message);
          refused.set(type, refusalReason(err));
          if (!(err.status >= 400 && err.status < 500) || err.status === 429) retry = true; // panne passagère
        }
      }
      if (retry && eventSubSession === session) scheduleResync();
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
        reconnectDelay = RECONNECT_FIRST;
      } else if (type === "session_reconnect") {
        connectEventSub(msg.payload.session.reconnect_url, true);
      } else if (type === "notification") {
        if (alreadySeen(msg.metadata.message_id)) return;
        const ev = msg.payload.event;
        let evType = msg.payload.subscription.type;
        // Raid lancé par la chaîne (abonnement « channel.raid.out ») : même type chez Twitch que les raids reçus.
        if (evType === "channel.raid" && broadcaster && ev?.from_broadcaster_user_id === broadcaster.id) evType = "channel.raid.out";
        onEvent(evType, ev);
      } else if (type === "revocation") {
        // Abonnement retiré par Twitch : nouvel essai dans une minute. Si le compte a été délié de Hark!, l'essai le
        // découvre (jeton refusé) et l'accueil demande de reconnecter le compte.
        const sub = msg.payload.subscription;
        log("EventSub : abonnement retiré par Twitch", sub.type, `(${sub.status}), nouvel essai dans 1 min.`);
        const key = [...subscribedTypes].find(([, id]) => id === sub.id)?.[0] || sub.type;
        subscribedTypes.delete(key);
        refused.set(sub.type, REVOCATION_REASONS[sub.status] || "retiré par Twitch, nouvel essai bientôt");
        scheduleResync();
      }
    };

    socket.onclose = () => {
      if (ws !== socket && ws !== null) return; // socket remplacé lors d'un reconnect
      eventSubStatus = "déconnecté";
      clearTimeout(keepaliveTimer);
      ws = null;
      eventSubSession = null;
      subscribedTypes.clear(); // Twitch supprime les abonnements d'une session fermée
      if (!tokens) return log("EventSub déconnecté.");
      log(`EventSub déconnecté, nouvelle tentative dans ${Math.round(reconnectDelay / 1000)} s.`);
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => connectEventSub(), reconnectDelay);
      reconnectTimer.unref?.();
      reconnectDelay = Math.min(RECONNECT_MAX, reconnectDelay * 2);
    };
    socket.onerror = () => {};
  }

  return {
    start,
    helix,
    refresh: refreshTokens,
    syncSubscriptions,
    receives: (type) => subscribedTypes.has(type),
    // Avec une clé secrète : connexion classique (redirection vers /callback).
    // Sans : connexion par code à saisir sur twitch.tv/activate (« Device Code Flow »).
    usesCode: !clientSecret,
    startDeviceAuth: device.start,
    authStatus: device.status,
    authorizeUrl,
    finishLogin,
    user: () => broadcaster,
    token: () => tokens?.access_token,
    hasScope: (scope) => granted().includes(scope),
    // missing : vide tant qu'aucun compte n'est connecté.
    state: () => ({ connected: !!(tokens && broadcaster), login: broadcaster?.login || null, eventSub: eventSubStatus, missing: tokens ? missingScopes() : [],
      refused: tokens ? [...refused].map(([type, reason]) => ({ type, label: eventTypes[type]?.label || type, reason })) : [] }),
  };
}

module.exports = { createTwitch };
