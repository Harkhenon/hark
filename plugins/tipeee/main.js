// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Tipeee » : écoute les événements de TipeeeStream (dons, et si on le veut follows, abonnements, hosts)
// et les envoie en alertes à l'overlay alerts.html, qui gère la file d'attente, l'image, le son et l'animation.
//
// Connexion : socket.io de TipeeeStream (https://api.tipeeestream.com/api-doc/socketio), parlé directement en
// WebSocket (pas de module téléchargé dans Hark!) :
//   1. GET https://api.tipeeestream.com/v2.0/site/socket → { datas: { host, port } }
//   2. wss://<host>/socket.io/?EIO=4&transport=websocket&access_token=<clé API>
//   3. une fois connecté : 42["join-room", { room: <clé API>, username: <pseudo TipeeeStream> }]
//   4. les événements arrivent en 42["new-event", { event: { type, parameters, formattedAmount… } }]
//
// La clé API est un secret : elle est rangée dans « cle-api.secret.json » (dossier de données du plugin), que les
// sauvegardes de Hark! ne copient jamais. Elle n'est ni dans les réglages (diffusés aux pages et aux sources OBS),
// ni renvoyée aux pages, ni écrite dans le journal.

const API = "https://api.tipeeestream.com";
const SECRET_FILE = "cle-api.secret.json";
const TYPES = ["donation", "follow", "subscription", "hosting"];
const SAMPLES = {
  donation: { name: "GentilDonateur", amount: "5,00 €", value: 5, currency: "EUR", message: "Merci pour les lives !" },
  follow: { name: "NouveauFollower" },
  subscription: { name: "NouvelAbonne", months: 3 },
  hosting: { name: "StreamerAmi", amount: 42 },
};
const sample = (type) => (SAMPLES[type] ? { type, test: true, ...SAMPLES[type] } : null);

// Montant lisible : « 5,00 € » (monnaie de TipeeeStream, à la française).
function money(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "";
  try { return new Intl.NumberFormat("fr-FR", { style: "currency", currency: String(currency || "EUR").toUpperCase() }).format(n); }
  catch { return n.toFixed(2).replace(".", ",") + " " + (currency || "€"); }
}

const clean = (s, max = 500) => String(s ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max);

let stopFn = null;

module.exports = {
  start(hark) {
    let secret = hark.storage.read(SECRET_FILE, {}) || {};
    let ws = null;
    let timer = null;
    let pingTimer = null;
    let retryDelay = 5000;
    let stopped = false;
    let attempt = 0; // pour alterner entre les deux versions du protocole si l'une est refusée
    const status = { state: "idle", detail: "", since: null, last: null };
    const seen = []; // identifiants des derniers événements (pas d'alerte en double après une reconnexion)

    const hasKey = () => typeof secret.apiKey === "string" && secret.apiKey.length > 0;
    const hint = () => (hasKey() ? "••••" + secret.apiKey.slice(-4) : "");

    function setStatus(state, detail = "") {
      if (status.state !== state || status.detail !== detail) {
        status.state = state;
        status.detail = detail;
        status.since = new Date().toISOString();
        if (state === "connected") hark.log("Connecté à TipeeeStream.");
        else if (state === "error" || state === "refused") hark.log("TipeeeStream :", detail);
        // Le flux des pages est lisible par tous les sites : seulement l'état, le panel relit le reste (/etat).
        hark.broadcast("status", { state });
        card();
      }
    }
    const publicStatus = () => ({ ...status, configured: hasKey(), hint: hint(), username: secret.username || "" });

    function card() {
      const labels = { connected: "connecté", connecting: "connexion…", refused: "clé refusée", error: "injoignable", idle: "clé API à saisir" };
      hark.home.set([{
        icon: "💸", label: "TipeeeStream", value: labels[status.state] || status.state,
        sub: status.last ? `dernier : ${status.last.name}${status.last.amount ? " · " + status.last.amount : ""}` : "dons en alertes",
      }]);
    }

    function send(alert) {
      hark.log("Alerte :", alert.type, alert.name, alert.amount ?? "");
      hark.broadcast("alert", alert);
    }

    // Événement reçu de TipeeeStream → alerte.
    function onEvent(data) {
      const ev = data && typeof data === "object" ? data.event || data : null;
      if (!ev || !TYPES.includes(ev.type)) return;
      if (ev.id != null) {
        if (seen.includes(ev.id)) return;
        seen.push(ev.id);
        if (seen.length > 200) seen.shift();
      }
      const p = ev.parameters && typeof ev.parameters === "object" ? ev.parameters : {};
      const name = clean(p.username || ev.user?.username || "Anonyme", 60) || "Anonyme";
      const alert = { type: ev.type, name };
      if (ev.type === "donation") {
        alert.value = Number(p.amount) || 0;
        alert.currency = clean(p.currency, 5);
        alert.amount = clean(ev.formattedAmount, 30) || money(p.amount, p.currency);
        alert.message = clean(p.message || p.formattedMessage);
      } else if (ev.type === "subscription") {
        alert.months = Number(p.resub) || 0;
        alert.message = clean(p.message);
      } else if (ev.type === "hosting") {
        alert.amount = Number(p.viewers) || 0;
      }
      status.last = { type: alert.type, name: alert.name, amount: alert.amount ?? "", at: new Date().toISOString() };
      card();
      send(alert);
    }

    function clearTimers() {
      clearTimeout(timer);
      clearInterval(pingTimer);
      timer = pingTimer = null;
    }

    function disconnect() {
      clearTimers();
      if (ws) {
        const old = ws;
        ws = null;
        try { old.close(); } catch {}
      }
    }

    function retry(reason) {
      if (stopped || !hasKey()) return;
      clearTimers();
      timer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(120000, retryDelay * 2);
      if (reason) setStatus(status.state === "refused" ? "refused" : "error", reason);
    }

    async function connect() {
      disconnect();
      if (stopped) return;
      if (!hasKey()) return setStatus("idle", "");
      setStatus("connecting", "");
      let base;
      try {
        const r = await fetch(API + "/v2.0/site/socket", { headers: { Accept: "application/json" } });
        const j = await r.json();
        const host = String(j?.datas?.host || "https://sso-cf.tipeeestream.com");
        const u = new URL(host);
        base = "wss://" + u.hostname; // toujours en HTTPS (port 443) : seul port autorisé aux plugins
      } catch (err) {
        return retry("adresse du serveur introuvable (" + err.message + ")");
      }
      const eio = attempt % 2 === 0 ? 4 : 3; // socket.io récent, sinon l'ancien protocole
      const url = `${base}/socket.io/?EIO=${eio}&transport=websocket&access_token=${encodeURIComponent(secret.apiKey)}`;
      let socket;
      // (message d'erreur jamais repris : il pourrait contenir l'adresse, donc la clé)
      try { socket = new WebSocket(url); } catch { attempt++; return retry("connexion impossible"); }
      ws = socket;
      let joined = false;
      const join = () => {
        if (joined) return;
        joined = true;
        socket.send("42" + JSON.stringify(["join-room", { room: secret.apiKey, username: secret.username || "" }]));
        retryDelay = 5000;
        setStatus("connected", "");
      };
      socket.onmessage = (m) => {
        if (ws !== socket) return;
        const s = typeof m.data === "string" ? m.data : "";
        if (s[0] === "0") { // ouverture Engine.IO
          let info = {};
          try { info = JSON.parse(s.slice(1)); } catch {}
          if (eio === 4) socket.send("40"); // socket.io v3+ : on demande la connexion à « / »
          else {
            // Ancien protocole : c'est le client qui envoie les pings.
            const every = Math.max(5000, Number(info.pingInterval) || 25000);
            pingTimer = setInterval(() => { try { socket.send("2"); } catch {} }, every);
          }
          return;
        }
        if (s === "2") { try { socket.send("3"); } catch {} return; } // ping du serveur
        if (s === "3") return;
        if (s.startsWith("40")) return join();
        if (s.startsWith("44")) { // connexion refusée par socket.io (clé invalide…)
          let msg = "connexion refusée";
          try { msg = JSON.parse(s.slice(2))?.message || msg; } catch {}
          setStatus("refused", "clé API refusée par TipeeeStream (" + clean(msg, 120) + ")");
          return;
        }
        if (s.startsWith("42")) {
          let packet = null;
          try { packet = JSON.parse(s.slice(2)); } catch { return; }
          if (!Array.isArray(packet)) return;
          if (!joined) join();
          if (packet[0] === "new-event") onEvent(packet[1]);
        }
      };
      socket.onerror = () => {};
      socket.onclose = (e) => {
        if (ws !== socket) return;
        ws = null;
        clearInterval(pingTimer);
        if (!joined) attempt++; // l'autre version du protocole la prochaine fois
        const forbidden = e && (e.code === 1008 || /forbidden|unauthori/i.test(String(e.reason || "")));
        if (forbidden) status.state = "refused";
        retry(forbidden ? "clé API refusée par TipeeeStream" : joined ? "connexion perdue, nouvel essai…" : "TipeeeStream injoignable, nouvel essai…");
      };
    }

    // Clé acceptée par TipeeeStream ? (route des événements, documentée avec apiKey). null si on ne sait pas.
    async function checkKey(key) {
      try {
        const r = await fetch(API + "/v1.0/events.json?limit=1&apiKey=" + encodeURIComponent(key), { headers: { Accept: "application/json" } });
        if (r.status === 401 || r.status === 403) return false;
        return r.ok ? true : null;
      } catch { return null; }
    }

    // Pseudo TipeeeStream retrouvé avec la clé (facultatif : on peut aussi le taper).
    async function lookupUsername(key) {
      try {
        const r = await fetch(API + "/v1.0/me.json?apiKey=" + encodeURIComponent(key), { headers: { Accept: "application/json" } });
        if (!r.ok) return {};
        const j = await r.json();
        const u = j?.username || j?.user?.username || j?.datas?.username;
        return typeof u === "string" ? { username: clean(u, 60) } : {};
      } catch { return {}; }
    }

    // --- Routes du panel ----------------------------------------------------------------------
    hark.http.get("/etat", () => ({ json: publicStatus() }));
    hark.http.post("/cle", async ({ json }) => {
      const body = json && typeof json === "object" ? json : {};
      if (body.clear === true) {
        secret = {};
        hark.storage.write(SECRET_FILE, secret);
        disconnect();
        setStatus("idle", "");
        hark.log("Clé API TipeeeStream effacée.");
        return { json: publicStatus() };
      }
      const key = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
      const username = typeof body.username === "string" ? clean(body.username, 60) : undefined;
      if (key && !/^[A-Za-z0-9_\-]{8,200}$/.test(key)) return { status: 400, text: "Cette clé ne ressemble pas à une clé API TipeeeStream." };
      if (!key && !hasKey()) return { status: 400, text: "Colle d'abord ta clé API." };
      const next = { apiKey: key || secret.apiKey, username: username !== undefined ? username : secret.username || "" };
      if (key) {
        if (await checkKey(key) === false) return { status: 400, text: "TipeeeStream refuse cette clé : vérifie-la sur ta page « Clé API »." };
        if (!next.username) {
          const found = await lookupUsername(key);
          if (found.username) next.username = found.username;
        }
      }
      secret = next;
      hark.storage.write(SECRET_FILE, secret);
      hark.log("Clé API TipeeeStream enregistrée.");
      retryDelay = 5000;
      attempt = 0;
      connect();
      return { json: publicStatus() };
    });
    hark.http.post("/reconnecter", () => { retryDelay = 5000; connect(); return { json: publicStatus() }; });

    hark.http.get("/sample", (req) => ({ json: sample(req.query.type) }));
    hark.http.post("/test", (req) => {
      const alert = sample(req.json?.type);
      if (!alert) return { status: 400, text: "Type d'alerte inconnu" };
      send(alert);
      return { json: alert };
    });

    card();
    connect();

    stopFn = () => { stopped = true; disconnect(); };
  },
  stop() {
    if (stopFn) stopFn();
  },
};
