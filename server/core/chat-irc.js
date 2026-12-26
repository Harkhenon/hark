// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Envoi des messages « /me » (texte en italique, de la couleur du pseudo).
// L'API Helix de Twitch (POST /chat/messages) ne sait pas faire de /me : il n'existe que dans le chat IRC de Twitch.
// Ce module ouvre donc, seulement quand il sert, une connexion IRC (WebSocket sécurisé) par compte qui écrit
// (streamer ou bot), envoie le message comme « ACTION », et la ferme après 10 minutes sans message.
// Il faut l'autorisation « chat:edit » sur le compte qui écrit.

const IRC_URL = "wss://irc-ws.chat.twitch.tv:443";
const IDLE_MS = 10 * 60 * 1000;
const NOTICE_WAIT_MS = 700; // Twitch répond très vite par un NOTICE quand il refuse un message

function createIrcSender({ log }) {
  const conns = new Map(); // login -> connexion

  function connect(login, token, channel) {
    const ws = new WebSocket(IRC_URL);
    const c = { ws, login, channel, notices: [], idle: null };
    c.ready = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { reject(new Error("IRC : pas de réponse de Twitch")); try { ws.close(); } catch {} }, 10000);
      ws.onopen = () => {
        ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
        ws.send("PASS oauth:" + token);
        ws.send("NICK " + login);
      };
      ws.onmessage = (e) => {
        for (const line of String(e.data).split("\r\n")) {
          if (!line) continue;
          if (line.startsWith("PING")) { ws.send("PONG :tmi.twitch.tv"); continue; }
          if (/^:tmi\.twitch\.tv 001 /.test(line)) { ws.send("JOIN #" + channel); continue; }
          if (/ (ROOMSTATE|JOIN) #/.test(line)) { clearTimeout(timeout); resolve(); continue; }
          if (/ NOTICE \* :(Login authentication failed|Improperly formatted auth)/.test(line)) {
            clearTimeout(timeout);
            const err = new Error("IRC : connexion refusée par Twitch (jeton expiré ou sans l'autorisation chat:edit)");
            err.auth = true;
            // Jeton refusé : pas forcément celui du message, qui a pu reprendre une connexion déjà en cours. Non énumérable :
            // il ne doit jamais apparaître si l'erreur est affichée.
            Object.defineProperty(err, "token", { value: token });
            reject(err);
            try { ws.close(); } catch {}
            continue;
          }
          const notice = / NOTICE #\S+ :(.*)$/.exec(line);
          if (notice) {
            const id = /(?:^|[;@])msg-id=([^; ]+)/.exec(line);
            c.notices.push({ at: Date.now(), id: id ? id[1] : "", text: notice[1] });
            if (c.notices.length > 20) c.notices.shift();
          }
        }
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        clearTimeout(c.idle);
        if (conns.get(login) === c) conns.delete(login);
        reject(new Error("IRC : connexion fermée"));
      };
      ws.onerror = () => {};
    });
    c.ready.catch(() => { if (conns.get(login) === c) conns.delete(login); });
    return c;
  }

  const clean = (s) => String(s).replace(/[\r\n\u0001]+/g, " ").trim();

  // Envoie « /me texte ». Renvoie { sent, reason }. Lance une erreur si la connexion échoue (err.auth : jeton refusé, dans err.token).
  async function sendAction({ login, token, channel, text, replyTo }) {
    login = String(login).toLowerCase();
    channel = String(channel).toLowerCase();
    let c = conns.get(login);
    if (c && c.channel !== channel) { try { c.ws.close(); } catch {} c = null; }
    if (!c) { c = connect(login, token, channel); conns.set(login, c); }
    await c.ready;
    clearTimeout(c.idle);
    c.idle = setTimeout(() => { try { c.ws.close(); } catch {} }, IDLE_MS);
    const tags = /^[\w-]{1,64}$/.test(replyTo || "") ? `@reply-parent-msg-id=${replyTo} ` : "";
    const start = Date.now();
    c.ws.send(`${tags}PRIVMSG #${channel} :\u0001ACTION ${clean(text).slice(0, 500)}\u0001`);
    await new Promise((r) => setTimeout(r, NOTICE_WAIT_MS));
    const refused = c.notices.find((n) => n.at >= start && /^msg_/.test(n.id));
    return refused ? { sent: false, reason: refused.text || refused.id } : { sent: true, reason: null };
  }

  function closeAll() {
    for (const c of conns.values()) { try { c.ws.close(); } catch {} }
    conns.clear();
  }

  return { sendAction, closeAll, forget(login) { const c = conns.get(String(login).toLowerCase()); if (c) { try { c.ws.close(); } catch {} } } };
}

module.exports = { createIrcSender };
