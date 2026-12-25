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
const { readJson, writeJson } = require("./files");
const { createTwitchAuth, single } = require("./twitch-auth");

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
  const oauth = createTwitchAuth({ clientId, clientSecret });
  let style = sanitizeStyle(readJson(styleFile, {}), STYLE_DEFAULTS);
  // { access_token, refresh_token, scope, user: { id, login, name }, enabled }
  let bot = readJson(file, null);
  if (bot && (!bot.access_token || !bot.user || !bot.user.id)) bot = null;
  let lastError = null;

  const save = () => {
    if (bot) writeJson(file, bot);
    else fs.rmSync(file, { force: true });
    onChange();
  };

  const canAction = () => !!(bot && Array.isArray(bot.scope) && bot.scope.includes("chat:edit"));
  const state = () => ({
    connected: !!bot,
    enabled: !!(bot && bot.enabled),
    login: bot ? bot.user.login : null,
    name: bot ? bot.user.name : null,
    id: bot ? bot.user.id : null,
    error: lastError,
    auth: device.status().status === "none" ? null : device.status(),
    // Bot connecté avant l'ajout des messages /me : il lui manque « chat:edit ».
    botCanAction: canAction(),
    style: { ...style },
  });

  const refresh = single(async () => {
    if (!bot) throw new Error("Bot du chat non connecté");
    const t = await oauth.refresh(bot.refresh_token, "du bot"); // panne passagère de Twitch : on garde la connexion du bot
    if (!t) {
      lastError = `La connexion du bot ${bot.user.login} a expiré : reconnecte-le sur l'accueil (Bot du chat).`;
      bot = null;
      save();
      throw new Error(lastError);
    }
    Object.assign(bot, { access_token: t.access_token, refresh_token: t.refresh_token, scope: t.scope });
    save();
    log("Bot du chat : jeton rafraîchi.");
  });

  // Vérification horaire du jeton (demandée par Twitch) : un bot délié depuis Twitch est repéré sans attendre un message.
  oauth.validateEvery({ token: () => bot?.access_token, renew: refresh, label: "Bot du chat", log });

  // Connexion par code : la personne valide le code sur twitch.tv/activate, connectée avec le compte du bot.
  const device = oauth.deviceLogin({
    scopes: BOT_SCOPES, log, logAs: "Bot du chat, connexion par code", expired: "Le code a expiré. Recommence la connexion du bot.",
    async onTokens(t, auth, broadcasterId) {
      const users = await oauth.helix("GET", "/users", null, () => t.access_token);
      const u = users && users.data && users.data[0];
      if (!u) throw new Error("compte introuvable");
      if (broadcasterId && u.id === broadcasterId) {
        oauth.revoke(t.access_token);
        Object.assign(auth, { status: "error", error: `Tu as validé avec ton compte principal (${u.login}). Ouvre le lien dans une fenêtre de navigation privée, connecte-toi avec le compte du bot, puis valide le code.` });
        return;
      }
      if (bot) oauth.revoke(bot.access_token);
      bot = { access_token: t.access_token, refresh_token: t.refresh_token, scope: t.scope, user: { id: u.id, login: u.login, name: u.display_name || u.login }, enabled: true };
      lastError = null;
      auth.status = "done";
      save();
      log(`Bot du chat connecté : ${u.login}.`);
    },
  });

  return {
    state,
    startAuth: device.start, // (identifiant du streamer) : son propre compte est refusé comme bot
    authStatus: device.status,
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
        oauth.revoke(bot.access_token);
        log(`Bot du chat déconnecté (${bot.user.login}).`);
      }
      bot = null;
      device.cancel();
      lastError = null;
      save();
      return state();
    },
    // Envoie un message du bot. Lance une erreur si Twitch refuse la requête (le cœur repasse alors par le streamer).
    async sendMessage(broadcasterId, message, replyTo) {
      const res = await oauth.helix("POST", "/chat/messages", {
        broadcaster_id: broadcasterId,
        sender_id: bot.user.id,
        message,
        ...(replyTo ? { reply_parent_message_id: replyTo } : {}),
      }, () => bot?.access_token, refresh);
      lastError = null;
      return res;
    },
    setError(message) { lastError = message; onChange(); },
    style: () => ({ ...style }),
    setStyle(input) {
      style = sanitizeStyle(input, style);
      writeJson(styleFile, style);
      onChange();
      return state();
    },
    // Pour les messages /me (IRC) : jeton du bot, rafraîchi à la demande.
    token: () => (bot ? bot.access_token : null),
    canAction,
    refresh: () => (bot ? refresh() : Promise.reject(new Error("Aucun bot connecté"))),
  };
}

module.exports = { createChatBot };
