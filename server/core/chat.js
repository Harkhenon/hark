// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Messages que Hark! écrit dans le chat (réponses des plugins, hark.chat.send) : avec le compte bot s'il est connecté et
// activé (core/chat-bot.js), sinon avec celui du streamer, dans le style choisi (préfixe, /me par core/chat-irc.js).

const path = require("path");
const { createChatBot } = require("./chat-bot");
const { createIrcSender } = require("./chat-irc");
const { outdated } = require("./twitch-auth");

function createChat({ dataDir, clientId, clientSecret, twitch, log, onChange }) {
  const bot = createChatBot({
    file: path.join(dataDir, "bot.json"),
    styleFile: path.join(dataDir, "chat-style.json"),
    clientId,
    clientSecret,
    log,
    onChange: () => onChange(state()),
  });
  const ircSender = createIrcSender({ log });
  const sentMessages = new Map(); // id des messages envoyés par Hark! -> horodatage
  // Messages /me envoyés par IRC : Twitch ne renvoie pas leur identifiant, on les reconnaît à leur auteur et leur texte.
  const sentActions = []; // { userId, text, at }

  function state() {
    return { ...bot.state(), streamerCanAction: twitch.hasScope("chat:edit"), streamer: twitch.user()?.login || null };
  }

  // Envoi d'un message dans le chat (plugins avec l'autorisation « chat »). Avec le compte bot s'il est
  // connecté et activé, sinon (ou s'il ne peut pas écrire) avec le compte du streamer.
  async function send(message, replyTo) {
    const broadcaster = twitch.user();
    if (!broadcaster) throw new Error("Compte Twitch non connecté");
    if (!String(message || "").trim()) throw new Error("Message vide");
    if (bot.active(broadcaster.id)) {
      const account = bot.user();
      try {
        const r = await sendAs({ bot: true, id: account.id, login: account.login }, message, replyTo);
        if (r.sent) return { ...r, sender: account.login };
        // Refusé par la chaîne (mode followers, slow mode… quand le bot n'est pas modérateur) : on passe par le streamer.
        const why = r.reason || "raison inconnue";
        log(`Bot du chat : message refusé (${why}), envoyé avec ton compte.`);
        bot.setError(`Twitch a refusé un message du bot (« ${why} ») : il a été envoyé avec ton compte. Nomme le bot modérateur (/mod ${account.login}) pour éviter ça.`);
      } catch (err) {
        log("Bot du chat : envoi impossible, message envoyé avec ton compte :", err.message);
        bot.setError("Le dernier message n'a pas pu partir avec le bot (" + err.message.slice(0, 160) + ") : il a été envoyé avec ton compte.");
      }
    }
    const r = await sendAs({ bot: false, id: broadcaster.id, login: broadcaster.login }, message, replyTo);
    if (!r.sent) log(`Message de ${broadcaster.login} refusé par Twitch :`, r.reason || "raison inconnue");
    return { ...r, sender: broadcaster.login };
  }

  // Envoie avec un compte donné, en appliquant le style choisi (préfixe, /me). Le /me passe par IRC ; s'il
  // échoue (connexion, autorisation chat:edit absente), le message part normalement, préfixe compris.
  async function sendAs(account, message, replyTo) {
    const broadcaster = twitch.user();
    const st = bot.style();
    const apply = !account.bot || st.withBot;
    const text = ((apply && st.prefixEnabled ? st.prefix : "") + message).slice(0, 500);
    if (apply && st.action && (account.bot ? bot.canAction() : twitch.hasScope("chat:edit"))) {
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
      ? await bot.sendMessage(broadcaster.id, text, replyTo)
      : await twitch.helix("POST", "/chat/messages", {
        broadcaster_id: broadcaster.id,
        sender_id: broadcaster.id,
        message: text,
        ...(replyTo ? { reply_parent_message_id: replyTo } : {}),
      });
    const result = res?.data?.[0];
    for (const [id, t] of sentMessages) if (Date.now() - t > 60000) sentMessages.delete(id);
    if (result?.message_id) sentMessages.set(result.message_id, Date.now());
    return { sent: !!result?.is_sent, id: result?.message_id || null, reason: result?.drop_reason?.message || null };
  }

  async function ircAction(account, text, replyTo, retried = false) {
    const current = () => (account.bot ? bot.token() : twitch.token());
    try {
      return await ircSender.sendAction({ login: account.login, token: current(), channel: twitch.user().login, text, replyTo });
    } catch (err) {
      if (!err.auth || retried) throw err;
      // Jeton expiré : on le rafraîchit et on réessaie une fois. La connexion refusée s'est déjà retirée toute seule ; une
      // autre a pu être ouverte entre-temps avec le bon jeton, on n'y touche pas.
      if (outdated(err.token, current())) await (account.bot ? bot : twitch).refresh();
      return ircAction(account, text, replyTo, true);
    }
  }

  // Message du chat reçu de Twitch : écrit par Hark! lui-même ? (un plugin ne doit jamais se répondre à lui-même)
  function isOwn(e) {
    if (sentMessages.has(e.message_id)) return true;
    while (sentActions.length && Date.now() - sentActions[0].at > 60000) sentActions.shift();
    const text = String(e.message?.text || "").replace(/^\u0001ACTION |\u0001$/g, "").trim();
    const i = sentActions.findIndex((a) => a.userId === e.chatter_user_id && a.text === text);
    if (i < 0) return false;
    sentActions.splice(i, 1);
    return true;
  }

  function disconnectBot() {
    const login = bot.user()?.login;
    if (login) ircSender.forget(login);
    bot.disconnect();
  }

  return { bot, state, send, isOwn, disconnectBot };
}

module.exports = { createChat };
