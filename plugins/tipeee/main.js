// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Tipeee » : écoute les tips en direct et les envoie en alertes à l'overlay alerts.html, qui gère la file
// d'attente, l'image, le son et l'animation. Deux services, qui utilisent le même serveur temps réel (socket.io) :
//
// • Tipeee (fr.tipeee.com), d'après le code public de ses widgets (vérifié le 11/12/2026) :
//   - adresse d'un widget : https://fr.tipeee.com/widgets/<jeton>?api_key=<clé API du projet> ;
//   - wss://sso.tipeee.com/socket.io/?EIO=3&transport=websocket&access_token=<clé> (client socket.io 2) ;
//   - pas d'étape « join » : les événements arrivent en 42["new-event", { event: { parameters: { username, amount,
//     message, publicMessage }, donation_type, simulation, private_tips… } }] (montant en euros).
// • TipeeeStream (https://api.tipeeestream.com/api-doc/socketio) :
//   - GET https://api.tipeeestream.com/v2.0/site/socket → { datas: { host } } ;
//   - wss://<host>/socket.io/?EIO=4&transport=websocket&access_token=<clé> ;
//   - puis 42["join-room", { room: <clé>, username }] ; événements 42["new-event", { event: { type, parameters,
//     formattedAmount… } }] (types donation, follow, subscription, hosting).
// Le protocole socket.io (Engine.IO 3 ou 4) est parlé directement en WebSocket : aucun module téléchargé.
//
// La clé API est un secret : elle est rangée dans « cle-api.secret.json » (dossier de données du plugin), que les
// sauvegardes de Hark! ne copient jamais. Elle n'est ni dans les réglages (diffusés aux pages et aux sources OBS),
// ni renvoyée aux pages, ni écrite dans le journal.

const SECRET_FILE = "cle-api.secret.json";
// Dons reçus (hors tests), pour les totaux lus par les autres plugins (Objectifs) : 13 mois, 2000 dons au plus.
const DONATIONS_FILE = "dons.json";
const KEEP_MS = 400 * 24 * 3600 * 1000;
const KEEP_MAX = 2000;
const TYPES = ["donation", "follow", "subscription", "hosting"];
const SERVICES = {
  tipeee: { label: "Tipeee", host: async () => "sso.tipeee.com", eio: [3, 4], join: false },
  tipeeestream: {
    label: "TipeeeStream",
    host: async () => {
      const r = await fetch("https://api.tipeeestream.com/v2.0/site/socket", { headers: { Accept: "application/json" } });
      const j = await r.json();
      return new URL(String(j?.datas?.host || "https://sso-cf.tipeeestream.com")).hostname;
    },
    eio: [4, 3],
    join: true,
  },
};
const SAMPLES = {
  donation: { name: "GentilTipeur", amount: "5,00 €", value: 5, currency: "EUR", periode: "", message: "Merci pour les lives !" },
  follow: { name: "NouveauFollower" },
  subscription: { name: "NouvelAbonne", months: 3 },
  hosting: { name: "StreamerAmi", amount: 42 },
};
const sample = (type) => (SAMPLES[type] ? { type, test: true, ...SAMPLES[type] } : null);

// Montant lisible : « 5,00 € » (à la française).
function money(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "";
  try { return new Intl.NumberFormat("fr-FR", { style: "currency", currency: String(currency || "EUR").toUpperCase() }).format(n); }
  catch { return n.toFixed(2).replace(".", ",") + " " + (currency || "€"); }
}

const clean = (s, max = 500) => String(s ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const KEY_RE = /^[A-Za-z0-9_\-]{8,200}$/;

// Ce que l'utilisateur a collé : l'adresse d'un widget Tipeee (on en tire la clé) ou la clé elle-même.
function parseInput(text) {
  const s = String(text || "").trim();
  if (/^https?:\/\//i.test(s)) {
    let u;
    try { u = new URL(s); } catch { return { error: "Adresse illisible." }; }
    if (!/(^|\.)tipeee\.com$/i.test(u.hostname)) return { error: "Ce n'est pas une adresse de widget Tipeee (fr.tipeee.com/widgets/…)." };
    const key = u.searchParams.get("api_key") || "";
    if (!KEY_RE.test(key)) return { error: "Cette adresse ne contient pas de clé : copie-la avec le bouton « Copier » de ton widget Tipeee." };
    const m = /\/widgets\/([A-Za-z0-9_\-]{4,200})/.exec(u.pathname);
    return { service: "tipeee", apiKey: key, widget: m ? m[1] : "" };
  }
  if (!KEY_RE.test(s)) return { error: "Colle l'adresse de ton widget Tipeee (bouton « Copier »), ou une clé API." };
  return { apiKey: s };
}

let stopFn = null;

module.exports = {
  start(hark) {
    let secret = hark.storage.read(SECRET_FILE, {}) || {};
    let ws = null;
    let timer = null;
    let pingTimer = null;
    let retryDelay = 5000;
    let stopped = false;
    let attempt = 0; // pour alterner entre les deux versions du protocole si l'une échoue
    const status = { state: "idle", detail: "", since: null, last: null };
    const seen = []; // identifiants des derniers événements (pas d'alerte en double après une reconnexion)
    let donations = hark.storage.read(DONATIONS_FILE, []);
    if (!Array.isArray(donations)) donations = [];
    function record(alert) {
      if (alert.test || alert.type !== "donation" || !(alert.value > 0)) return;
      const now = Date.now();
      donations.push({ at: new Date(now).toISOString(), name: alert.name, amount: Math.round(alert.value * 100) / 100, currency: alert.currency || "EUR" });
      donations = donations.filter((d) => now - (Date.parse(d.at) || 0) < KEEP_MS).slice(-KEEP_MAX);
      hark.storage.write(DONATIONS_FILE, donations);
    }

    const service = () => SERVICES[secret.service] || SERVICES.tipeee;
    const hasKey = () => typeof secret.apiKey === "string" && secret.apiKey.length > 0;
    const hint = () => (hasKey() ? "••••" + secret.apiKey.slice(-4) : "");
    const publicStatus = () => ({
      ...status, configured: hasKey(), hint: hint(), username: secret.username || "",
      service: SERVICES[secret.service] ? secret.service : "tipeee", serviceLabel: service().label,
    });

    function setStatus(state, detail = "") {
      if (status.state === state && status.detail === detail) return;
      status.state = state;
      status.detail = detail;
      status.since = new Date().toISOString();
      if (state === "connected") hark.log("Connecté à " + service().label + ".");
      else if (state === "error" || state === "refused") hark.log(service().label + " :", detail);
      // Le flux des pages est lisible par tous les sites : seulement l'état, le panel relit le reste (/etat).
      hark.broadcast("status", { state });
    }

    function send(alert) {
      hark.log("Alerte :", alert.type, alert.name, alert.amount ?? "");
      hark.broadcast("alert", alert);
    }

    // Événement reçu → alerte.
    function onEvent(data) {
      const ev = data && typeof data === "object" ? data.event || data : null;
      if (!ev || typeof ev !== "object") return;
      const type = secret.service === "tipeeestream" ? ev.type : "donation"; // Tipeee : uniquement des tips
      if (!TYPES.includes(type)) return;
      if (ev.private_tips) return; // tip privé : jamais à l'écran (comme les widgets de Tipeee)
      const id = ev.id ?? ev.ref;
      if (id != null && !ev.simulation) { // (les « Relancer l'animation » peuvent réutiliser le même identifiant)
        if (seen.includes(id)) return;
        seen.push(id);
        if (seen.length > 200) seen.shift();
      }
      const p = ev.parameters && typeof ev.parameters === "object" ? ev.parameters : {};
      const name = clean(p.username || ev.user?.username || "Anonyme", 60) || "Anonyme";
      const alert = { type, name };
      if (ev.simulation) alert.test = true; // « Relancer l'animation » du tableau de bord Tipeee
      if (type === "donation") {
        alert.value = Number(p.amount) || 0;
        alert.currency = clean(p.currency || "EUR", 5);
        alert.amount = secret.service === "tipeeestream" ? clean(ev.formattedAmount, 30) || money(p.amount, p.currency) : money(p.amount, "EUR");
        alert.periode = ev.donation_type === "PER_MONTH" ? " par mois" : ev.donation_type === "PER_CONTENT" ? " par contenu" : "";
        // Tipeee : le message n'est montré que si le tipeur l'a rendu public.
        const isPublic = secret.service === "tipeeestream" || p.publicMessage === true || p.publicMessage === 1 || p.publicMessage === "1";
        alert.message = isPublic ? clean(p.message || p.formattedMessage) : "";
      } else if (type === "subscription") {
        alert.months = Number(p.resub) || 0;
        alert.message = clean(p.message);
      } else if (type === "hosting") {
        alert.amount = Number(p.viewers) || 0;
      }
      status.last = { type, name, amount: alert.amount ?? "", at: new Date().toISOString() };
      record(alert);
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

    function retry(reason, state = "error") {
      if (stopped || !hasKey()) return;
      clearTimers();
      timer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(120000, retryDelay * 2);
      if (reason) setStatus(state, reason);
    }

    // Clé acceptée par le serveur temps réel ? (poignée de main Engine.IO en HTTPS : « Forbidden » si refusée).
    // true / false, ou null si on ne sait pas (réseau).
    async function checkKey(host, key) {
      try {
        const r = await fetch(`https://${host}/socket.io/?EIO=3&transport=polling&access_token=${encodeURIComponent(key)}`);
        const t = await r.text();
        if (/"code"\s*:\s*4|forbidden|unauthori/i.test(t.slice(0, 200))) return false;
        return r.ok ? true : null;
      } catch { return null; }
    }

    async function connect() {
      disconnect();
      if (stopped) return;
      if (!hasKey()) return setStatus("idle", "");
      setStatus("connecting", "");
      const svc = service();
      let host;
      try { host = await svc.host(); } catch { return retry("adresse du serveur introuvable, nouvel essai…"); }
      if (stopped || !hasKey()) return;
      const ok = await checkKey(host, secret.apiKey);
      if (ok === false) return retry(`clé refusée par ${svc.label} : recopie l'adresse du widget`, "refused");
      const eio = svc.eio[attempt % svc.eio.length];
      const url = `wss://${host}/socket.io/?EIO=${eio}&transport=websocket&access_token=${encodeURIComponent(secret.apiKey)}`;
      let socket;
      // (message d'erreur jamais repris : il pourrait contenir l'adresse, donc la clé)
      try { socket = new WebSocket(url); } catch { attempt++; return retry("connexion impossible, nouvel essai…"); }
      ws = socket;
      let joined = false;
      const ready = () => {
        if (joined) return;
        joined = true;
        if (svc.join) socket.send("42" + JSON.stringify(["join-room", { room: secret.apiKey, username: secret.username || "" }]));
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
            // Engine.IO 3 : c'est le client qui envoie les pings.
            const every = Math.max(5000, Number(info.pingInterval) || 25000);
            pingTimer = setInterval(() => { try { socket.send("2"); } catch {} }, every);
          }
          return;
        }
        if (s === "2") { try { socket.send("3"); } catch {} return; } // ping du serveur (Engine.IO 4)
        if (s === "3") return;
        if (s.startsWith("40")) return ready();
        if (s.startsWith("44")) { // connexion refusée par socket.io
          let msg = "connexion refusée";
          try { msg = JSON.parse(s.slice(2))?.message || msg; } catch {}
          setStatus("refused", `clé refusée par ${svc.label} (${clean(msg, 120)})`);
          return;
        }
        if (s.startsWith("42")) {
          let packet = null;
          try { packet = JSON.parse(s.slice(2)); } catch { return; }
          if (!Array.isArray(packet)) return;
          if (!joined) ready();
          if (packet[0] === "new-event") onEvent(packet[1]);
        }
      };
      socket.onerror = () => {};
      socket.onclose = () => {
        if (ws !== socket) return;
        ws = null;
        clearInterval(pingTimer);
        if (!joined) attempt++; // l'autre version du protocole la prochaine fois
        retry(joined ? "connexion perdue, nouvel essai…" : `${svc.label} injoignable, nouvel essai…`);
      };
    }

    // Nom du projet Tipeee (depuis le widget) ou pseudo TipeeeStream : pour l'affichage, et le « join » de TipeeeStream.
    async function lookupName(next) {
      try {
        const url = next.service === "tipeeestream"
          ? "https://api.tipeeestream.com/v1.0/me.json?apiKey=" + encodeURIComponent(next.apiKey)
          : next.widget ? "https://api.tipeee.com/v2.0/widgets/" + encodeURIComponent(next.widget) : "";
        if (!url) return "";
        const r = await fetch(url, { headers: { Accept: "application/json" } });
        if (!r.ok) return "";
        const j = await r.json();
        const u = j?.username || j?.user?.username || j?.project?.slug || j?.project?.name || j?.datas?.username;
        return typeof u === "string" ? clean(u, 60) : "";
      } catch { return ""; }
    }

    // --- Routes du panel ----------------------------------------------------------------------
    hark.http.get("/etat", () => ({ json: publicStatus() }));
    // Dons reçus (sans les tests) : lisible par les plugins qui dépendent de Tipeee (Objectifs).
    // { donations: [{ at, name, amount, currency }], total, last, biggest }
    hark.http.get("/donations", () => {
      const total = Math.round(donations.reduce((s, d) => s + d.amount, 0) * 100) / 100;
      const biggest = donations.reduce((b, d) => (!b || d.amount > b.amount ? d : b), null);
      return { json: { donations, total, last: donations[donations.length - 1] || null, biggest } };
    }, { shared: true });
    hark.http.post("/cle", async ({ json }) => {
      const body = json && typeof json === "object" ? json : {};
      if (body.clear === true) {
        secret = {};
        hark.storage.write(SECRET_FILE, secret);
        disconnect();
        setStatus("idle", "");
        hark.log("Clé API effacée.");
        return { json: publicStatus() };
      }
      const input = typeof body.input === "string" ? body.input.trim() : typeof body.apiKey === "string" ? body.apiKey.trim() : "";
      const username = typeof body.username === "string" ? clean(body.username, 60) : undefined;
      const wanted = SERVICES[body.service] ? body.service : undefined;
      if (!input && !hasKey()) return { status: 400, text: "Colle d'abord l'adresse de ton widget Tipeee." };
      let next = { ...secret };
      if (input) {
        const parsed = parseInput(input);
        if (parsed.error) return { status: 400, text: parsed.error };
        next = { service: parsed.service || wanted || "tipeee", apiKey: parsed.apiKey, widget: parsed.widget || "", username: "" };
      } else if (wanted) next.service = wanted;
      if (username !== undefined && username) next.username = username;
      const svc = SERVICES[next.service] || SERVICES.tipeee;
      if (input) {
        let host = null;
        try { host = await svc.host(); } catch {}
        if (host && await checkKey(host, next.apiKey) === false) {
          return { status: 400, text: `${svc.label} refuse cette clé : recopie l'adresse avec le bouton « Copier » de ton widget.` };
        }
        if (!next.username) next.username = await lookupName(next);
      }
      secret = next;
      hark.storage.write(SECRET_FILE, secret);
      hark.log(`Clé API ${svc.label} enregistrée.`);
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

    connect();

    stopFn = () => { stopped = true; disconnect(); };
  },
  stop() {
    if (stopFn) stopFn();
  },
};
