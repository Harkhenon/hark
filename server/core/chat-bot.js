// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Compte bot du chat (facultatif) : un second compte Twitch, connecté par code comme le compte principal,
// avec deux autorisations : écrire dans le chat (« user:write:chat », et « chat:edit » pour les messages /me). Quand il est connecté et activé, les messages que les
// plugins envoient dans le chat (hark.chat.send) partent sous son pseudo au lieu de celui du streamer.
//
// Son jeton est rangé à part (bot.json, dans le dossier de données de Hark!) : aucun plugin n'y a accès.
// Si le bot ne peut pas écrire (jeton révoqué, compte banni…), le message part avec le compte du streamer.
//
// Style des messages (chat-style.json) : un préfixe (« 🤖 ») et/ou des messages /me, pour que les messages de
// Hark! se distinguent de ceux du streamer quand il n'y a pas de bot (ou toujours, au choix).

const fs = require("fs");

const BOT_SCOPES = ["user:write:chat", "chat:edit"];
const STYLE_DEFAULTS = { prefixEnabled: false, prefix: "🤖 ", action: false, withBot: false };

function sanitizeStyle(input, current) {
  const s = { ...current };
  if (!input || typeof input !== "object") return s;
  if ("prefixEnabled" in input) s.prefixEnabled = input.prefixEnabled === true;
  if ("prefix" in input) s.prefix = String(input.prefix ?? "").replace(/[\r\n\u0001]+/g, " ").replace(/^[/.]+/, "").slice(0, 40); // « /… » serait lu comme une commande
  if ("action" in input) s.action = input.action === true;
  if ("withBot" in input) s.withBot = input.withBot === true;
  return s;
}

function createChatBot({ file, styleFile, clientId, clientSecret, log, onChange = () => {} }) {
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
  let style = sanitizeStyle(readJson(styleFile, {}), STYLE_DEFAULTS);
  // { access_token, refresh_token, scope, user: { id, login, name }, enabled }
  let bot = readJson(file, null);
  if (bot && (!bot.access_token || !bot.user || !bot.user.id)) bot = null;
  let lastError = null;
  let auth = null; // connexion par code en cours : { userCode, verificationUri, expiresAt, status, error }

  const save = () => {
    if (bot) { fs.writeFileSync(file + ".tmp", JSON.stringify(bot, null, 2)); fs.renameSync(file + ".tmp", file); }
    else fs.rmSync(file, { force: true });
    onChange();
  };

  const state = () => ({
    connected: !!bot,
    enabled: !!(bot && bot.enabled),
    login: bot ? bot.user.login : null,
    name: bot ? bot.user.name : null,
    id: bot ? bot.user.id : null,
    error: lastError,
    auth: auth ? { status: auth.status, error: auth.error } : null,
    // Bot connecté avant l'ajout des messages /me : il lui manque « chat:edit ».
    botCanAction: !!(bot && Array.isArray(bot.scope) && bot.scope.includes("chat:edit")),
    style: { ...style },
  });

  // Un seul rafraîchissement à la fois : Twitch n'accepte chaque refresh_token qu'une fois (application publique).
  let refreshing = null;
  function refresh() {
    if (!refreshing) refreshing = doRefresh().finally(() => { refreshing = null; });
    return refreshing;
  }
  async function doRefresh() {
    if (!bot) throw new Error("Bot du chat non connecté");
    const res = await fetch("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: clientId,
        ...(clientSecret ? { client_secret: clientSecret } : {}),
        refresh_token: bot.refresh_token,
        grant_type: "refresh_token",
      }),
    });
    if (!res.ok) {
      // Panne passagère de Twitch : on garde la connexion du bot.
      if (res.status !== 400 && res.status !== 401) throw new Error(`Twitch ne répond pas au rafraîchissement du bot (${res.status})`);
      const login = bot.user.login;
      bot = null;
      lastError = `La connexion du bot ${login} a expiré : reconnecte-le sur l'accueil (🤖 Bot du chat).`;
      save();
      throw new Error(lastError);
    }
    const t = await res.json();
    Object.assign(bot, { access_token: t.access_token, refresh_token: t.refresh_token, scope: t.scope });
    save();
    log("Bot du chat : jeton rafraîchi.");
  }

  async function helix(method, endpoint, body, token, retried = false) {
    const res = await fetch("https://api.twitch.tv/helix" + endpoint, {
      method,
      headers: { "Client-Id": clientId, Authorization: "Bearer " + (token || bot.access_token), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && !token && !retried) {
      await refresh();
      return helix(method, endpoint, body, null, true);
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`Helix ${method} ${endpoint} -> ${res.status} : ${text}`);
    return text ? JSON.parse(text) : null;
  }

  // Connexion par code : la personne valide le code sur twitch.tv/activate, connectée avec le compte du bot.
  async function startAuth(broadcasterId) {
    if (auth && auth.status === "pending" && Date.now() < auth.expiresAt - 30000) return auth;
    const res = await fetch("https://id.twitch.tv/oauth2/device", {
      method: "POST",
      body: new URLSearchParams({ client_id: clientId, scopes: BOT_SCOPES.join(" ") }),
    });
    if (!res.ok) throw new Error(`Twitch a refusé la demande de code (${res.status}) : ${await res.text()}`);
    const d = await res.json();
    const a = { userCode: d.user_code, verificationUri: d.verification_uri, expiresAt: Date.now() + d.expires_in * 1000, status: "pending", error: null };
    auth = a;
    poll(a, d.device_code, Math.max(1, d.interval || 5), broadcasterId);
    return a;
  }

  async function poll(a, deviceCode, intervalSec, broadcasterId) {
    while (auth === a && a.status === "pending") {
      await new Promise((r) => setTimeout(r, intervalSec * 1000));
      if (Date.now() > a.expiresAt) {
        Object.assign(a, { status: "error", error: "Le code a expiré. Recommence la connexion du bot." });
        return;
      }
      try {
        const res = await fetch("https://id.twitch.tv/oauth2/token", {
          method: "POST",
          body: new URLSearchParams({
            client_id: clientId,
            scopes: BOT_SCOPES.join(" "),
            device_code: deviceCode,
            grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          const users = await helix("GET", "/users", null, body.access_token);
          const u = users && users.data && users.data[0];
          if (!u) throw new Error("compte introuvable");
          if (broadcasterId && u.id === broadcasterId) {
            revoke(body.access_token);
            Object.assign(a, { status: "error", error: `Tu as validé avec ton compte principal (${u.login}). Ouvre le lien dans une fenêtre de navigation privée, connecte-toi avec le compte du bot, puis valide le code.` });
            return;
          }
          if (bot && bot.access_token) revoke(bot.access_token);
          bot = { access_token: body.access_token, refresh_token: body.refresh_token, scope: body.scope, user: { id: u.id, login: u.login, name: u.display_name || u.login }, enabled: true };
          lastError = null;
          a.status = "done";
          save();
          log(`Bot du chat connecté : ${u.login}.`);
          return;
        }
        const reason = String(body.message || "");
        if (reason === "authorization_pending") continue;
        if (reason === "slow_down") { intervalSec += 5; continue; }
        Object.assign(a, { status: "error", error: reason === "authorization_denied" ? "Connexion refusée sur Twitch." : "Erreur Twitch : " + (reason || res.status) });
        return;
      } catch (err) {
        log("Bot du chat, connexion par code :", err.message); // coupure réseau : on réessaie
      }
    }
  }

  function revoke(token) {
    fetch("https://id.twitch.tv/oauth2/revoke", { method: "POST", body: new URLSearchParams({ client_id: clientId, token }) }).catch(() => {});
  }

  return {
    SCOPES: BOT_SCOPES,
    state,
    startAuth,
    authStatus: () => ({ status: auth ? auth.status : "none", error: auth ? auth.error : null }),
    // Prêt à écrire : connecté, activé, et ce n'est pas le compte du streamer.
    active: (broadcasterId) => !!(bot && bot.enabled && bot.user.id !== broadcasterId),
    user: () => (bot ? { ...bot.user } : null),
    setEnabled(on) {
      if (!bot) throw new Error("Aucun bot connecté");
      bot.enabled = !!on;
      save();
      log(`Bot du chat ${bot.enabled ? "activé" : "désactivé"} (${bot.user.login}).`);
      return state();
    },
    disconnect() {
      if (bot) {
        revoke(bot.access_token);
        log(`Bot du chat déconnecté (${bot.user.login}).`);
      }
      bot = null;
      auth = null;
      lastError = null;
      save();
      return state();
    },
    // Envoie un message du bot. Lance une erreur si Twitch refuse la requête (le cœur repasse alors par le streamer).
    async sendMessage(broadcasterId, message, replyTo) {
      const res = await helix("POST", "/chat/messages", {
        broadcaster_id: broadcasterId,
        sender_id: bot.user.id,
        message,
        ...(replyTo ? { reply_parent_message_id: replyTo } : {}),
      });
      lastError = null;
      return res;
    },
    setError(message) { lastError = message; onChange(); },
    style: () => ({ ...style }),
    setStyle(input) {
      style = sanitizeStyle(input, style);
      fs.writeFileSync(styleFile, JSON.stringify(style, null, 2));
      onChange();
      return state();
    },
    // Pour les messages /me (IRC) : jeton du bot, rafraîchi à la demande.
    token: () => (bot ? bot.access_token : null),
    canAction: () => !!(bot && Array.isArray(bot.scope) && bot.scope.includes("chat:edit")),
    refresh: () => (bot ? refresh() : Promise.reject(new Error("Aucun bot connecté"))),
  };
}

module.exports = { createChatBot };
