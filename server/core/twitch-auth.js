// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Échanges avec Twitch communs au compte du streamer (core/twitch.js) et au compte bot (core/chat-bot.js) : connexion par
// code, jetons, appels à l'API Helix. Aucun jeton n'est gardé ici, ni écrit dans le journal.

// Plusieurs demandes en même temps n'en font qu'une : Twitch n'accepte chaque refresh_token qu'une fois.
function single(fn) {
  let running = null;
  return () => (running ??= fn().finally(() => { running = null; }));
}

const TIMEOUT = Number(process.env.HARK_TEST_TWITCH_TIMEOUT) || 15000; // appel sans réponse abandonné au bout de 15 s (tests : plus court)
const MAX_RATE_WAIT = 10000; // « trop de requêtes » : attente maximale avant le nouvel essai

// fetch avec délai maximum, et une erreur lisible si Twitch ne répond pas.
async function twitchFetch(url, opts) {
  try {
    return await fetch(url, { ...opts, signal: AbortSignal.timeout(TIMEOUT) });
  } catch (err) {
    if (err && (err.name === "TimeoutError" || err.name === "AbortError")) throw new Error(`Twitch ne répond pas (plus de ${TIMEOUT / 1000} s)`);
    throw err;
  }
}

// Attente demandée par Twitch après un « trop de requêtes » (en-tête Ratelimit-Reset, en secondes depuis 1970).
function rateWait(res, now = Date.now()) {
  const reset = Number(res.headers.get("ratelimit-reset")) * 1000;
  return Math.min(MAX_RATE_WAIT, Math.max(1000, Number.isFinite(reset) && reset > 0 ? reset - now : 1000));
}

function createTwitchAuth({ clientId, clientSecret }) {
  // Application publique (connexion par code) : pas de clé secrète.
  const post = (endpoint, params) => twitchFetch("https://id.twitch.tv/oauth2/" + endpoint, {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId, ...params }),
  });

  // Retour de la connexion classique (avec clé secrète) : code contre jetons.
  async function exchange(code, redirectUri) {
    const res = await post("token", { client_secret: clientSecret, code, grant_type: "authorization_code", redirect_uri: redirectUri });
    if (!res.ok) throw new Error(`Échange du code refusé (${res.status}) : ${await res.text()}`);
    return res.json();
  }

  // Nouveaux jetons, ou null si Twitch les refuse (compte à reconnecter). what : pour le message d'une panne passagère.
  async function refresh(refreshToken, what) {
    const res = await post("token", { ...(clientSecret ? { client_secret: clientSecret } : {}), refresh_token: refreshToken, grant_type: "refresh_token" });
    if (res.ok) return res.json();
    if (res.status === 400 || res.status === 401) return null;
    throw new Error(`Twitch ne répond pas au rafraîchissement ${what} (${res.status}), nouvel essai plus tard.`);
  }

  const revoke = (token) => { post("revoke", { token }).catch(() => {}); };

  // Appel à l'API Helix. getToken() : jeton actuel ; renew() : appelé une fois si Twitch le dit expiré, puis nouvel essai.
  // « Trop de requêtes » (429) : un seul nouvel essai, après l'attente demandée par Twitch (10 s au plus).
  async function helix(method, endpoint, body, getToken, renew = null) {
    const call = () => twitchFetch("https://api.twitch.tv/helix" + endpoint, {
      method,
      headers: { "Client-Id": clientId, Authorization: "Bearer " + getToken(), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let res = await call();
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, rateWait(res)));
      res = await call();
    }
    if (res.status === 401 && renew) {
      await renew();
      res = await call();
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`Helix ${method} ${endpoint} -> ${res.status} : ${text}`);
    return text ? JSON.parse(text) : null;
  }

  // Connexion par code (Device Code Flow) : Hark! demande un code à Twitch, l'utilisateur le valide sur
  // twitch.tv/activate, et Hark! interroge Twitch jusqu'à recevoir les jetons.
  // onTokens(jetons, auth, option de start) : met auth.status à « done », ou à « error » avec auth.error.
  function deviceLogin({ scopes, expired, logAs, log, onTokens }) {
    const scope = scopes.join(" ");
    let current = null; // { userCode, verificationUri, expiresAt, status: "pending" | "done" | "error", error }

    async function start(option) {
      if (current?.status === "pending" && Date.now() < current.expiresAt - 30000) return current;
      const res = await post("device", { scopes: scope });
      if (!res.ok) throw new Error(`Twitch a refusé la demande de code (${res.status}) : ${await res.text()}`);
      const d = await res.json();
      const auth = { userCode: d.user_code, verificationUri: d.verification_uri, expiresAt: Date.now() + d.expires_in * 1000, status: "pending", error: null };
      current = auth;
      poll(auth, d.device_code, Math.max(1, d.interval || 5), option);
      return auth;
    }

    async function poll(auth, deviceCode, intervalSec, option) {
      const fail = (error) => Object.assign(auth, { status: "error", error });
      while (current === auth && auth.status === "pending") {
        await new Promise((r) => setTimeout(r, intervalSec * 1000));
        if (Date.now() > auth.expiresAt) return fail(expired);
        try {
          const res = await post("token", { scopes: scope, device_code: deviceCode, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
          const body = await res.json().catch(() => ({}));
          if (res.ok) {
            await onTokens(body, auth, option);
            return;
          }
          const reason = String(body.message || "");
          if (reason === "authorization_pending") continue;
          if (reason === "slow_down") { intervalSec += 5; continue; }
          return fail(reason === "authorization_denied" ? "Connexion refusée sur Twitch." : "Erreur Twitch : " + (reason || res.status));
        } catch (err) {
          log(logAs + " :", err.message); // coupure réseau : on réessaie
        }
      }
    }

    return { start, cancel: () => { current = null; }, status: () => ({ status: current?.status || "none", error: current?.error || null }) };
  }

  return { exchange, refresh, revoke, helix, deviceLogin };
}

module.exports = { createTwitchAuth, single };
