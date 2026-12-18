// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Adresses de Twitch : connexion du compte du streamer et du compte bot, et réglages des messages du chat.

const { devicePage, escapeHtml } = require("../core/pages");

module.exports = ({ http, home, twitch, chat, log }) => {
  const { send, sendJson, sendPage, readJsonBody, fromHome, isJson } = http;

  // Contrôle d'origine pour les GET d'état : réservés aux pages du cœur.
  const coreOnly = (req, res) => {
    if (req.headers.origin && req.headers.origin !== home) { send(res, 403, "text/plain", "Réservé aux pages de Hark!"); return false; }
    return true;
  };

  async function auth(req, res) {
    const dest = req.headers["sec-fetch-dest"];
    if (dest && dest !== "document") return send(res, 403, "text/plain", "À ouvrir comme une page");
    if (twitch.usesCode) {
      try {
        const auth = await twitch.startDeviceAuth();
        return sendPage(res, (nonce) => devicePage(auth, nonce));
      } catch (err) {
        log(err.message);
        return send(res, 502, "text/plain", err.message);
      }
    }
    res.writeHead(302, { Location: twitch.authorizeUrl() });
    return res.end();
  }

  // Compte bot du chat : connexion par code, avec le compte du bot (fenêtre privée conseillée).
  async function authBot(req, res) {
    const dest = req.headers["sec-fetch-dest"];
    if (dest && dest !== "document") return send(res, 403, "text/plain", "À ouvrir comme une page");
    const user = twitch.user();
    if (!user) { res.writeHead(302, { Location: "/" }); return res.end(); }
    try {
      const auth = await chat.bot.startAuth(user.id);
      return sendPage(res, (nonce) => devicePage(auth, nonce, {
        title: "Compte bot du chat",
        intro: `<p>Connecte ici le <b>second compte Twitch</b> qui écrira dans ton chat à la place de <b>${escapeHtml(user.login)}</b>.</p>
<p class="tip">Ton navigateur est sûrement connecté à Twitch avec ton compte principal. <b>Copie le lien</b>, ouvre-le dans une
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

  async function callback(req, res, url) {
    const code = url.searchParams.get("code");
    if (!code) return send(res, 400, "text/plain", "Autorisation refusée : " + (url.searchParams.get("error_description") || "pas de code"));
    if (!(await twitch.finishLogin(url.searchParams.get("state") || "", code))) {
      return send(res, 400, "text/plain", "Connexion expirée ou non demandée par Hark! : recommence depuis l'accueil.");
    }
    res.writeHead(302, { Location: "/" });
    return res.end();
  }

  // Compte bot du chat : activer / désactiver, déconnecter, message de test (depuis l'accueil seulement).
  async function botAction(req, res, action) {
    if (action === "auth-status") { if (!coreOnly(req, res)) return; return sendJson(res, chat.bot.authStatus()); }
    if (!fromHome(req, res)) return;
    try {
      if (action === "disconnect") {
        chat.disconnectBot();
        return sendJson(res, chat.state());
      }
      if (action === "enabled") {
        if (!isJson(req, res)) return;
        const body = await readJsonBody(req, 500);
        chat.bot.setEnabled(body.enabled === true);
        return sendJson(res, chat.state());
      }
      if (action === "style") {
        if (!isJson(req, res)) return;
        chat.bot.setStyle(await readJsonBody(req, 2000));
        return sendJson(res, chat.state());
      }
      if (action === "test") {
        if (!twitch.user()) return send(res, 409, "text/plain", "Connecte d'abord ton compte Twitch");
        const r = await chat.send("Test de Hark! : voici à quoi ressemblent mes messages dans ton chat.");
        return sendJson(res, { ...r, bot: chat.state() });
      }
      return send(res, 404, "text/plain", "Action inconnue");
    } catch (err) {
      return send(res, 400, "text/plain", err.message);
    }
  }

  return {
    exact: {
      "/auth": auth,
      "/auth/bot": authBot,
      "/callback": callback,
      "/api/auth/status": (req, res) => { if (!coreOnly(req, res)) return; return sendJson(res, twitch.authStatus()); },
      "/api/bot": (req, res) => { if (!coreOnly(req, res)) return; return sendJson(res, chat.state()); },
    },
    under: { "/api/bot/": botAction },
  };
};
