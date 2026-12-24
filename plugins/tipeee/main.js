// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Tipeee » : écoute les tips en direct et les envoie en alertes à l'overlay alerts.html, qui gère l'image, le son,
// la voix et l'animation. La file d'attente est ici (queue.js), commune avec le plugin Alertes s'il est actif. Deux services, qui utilisent le même serveur temps réel (socket.io) :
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

const createQueue = require("./queue.js");

const SECRET_FILE = "cle-api.secret.json";
// Dons reçus (hors tests), pour les totaux lus par les autres plugins (Objectifs) : 13 mois, 2000 dons au plus.
const DONATIONS_FILE = "dons.json";
const SESSION_FILE = "live.json"; // { startedAt, streamAt, endedAt } : début du live en cours (ou du dernier)
const SINCE_FILE = "depuis.json"; // { date: "2026-01-31" }
const SAME_LIVE_MS = 15 * 60000; // coupure plus courte : c'est le même live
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
const TIERS = ["tier1", "tier2", "tier3"];

// Mots à ne pas lire ni montrer : un par ligne ou séparés par des virgules ; « mot* » = tout ce qui commence par « mot ».
const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}*]+/gu, " ").trim();
function hasBlocked(text, list) {
  const t = " " + plain(text).replace(/\*/g, "") + " ";
  return String(list || "").split(/[,\n]/).map(plain).filter((w) => w.replace(/\*/g, ""))
    .some((w) => t.includes(" " + (w.endsWith("*") ? w.slice(0, -1) : w + " ").replace(/\*/g, "")));
}
const num = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ",")); // « 25 » ou « 12,50 »
const round = (n) => Math.round(n * 100) / 100;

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
    const S = () => hark.settings.get() || {};
    let live = hark.storage.read(SESSION_FILE, {}) || {};
    let since = hark.storage.read(SINCE_FILE, {})?.date || "";

    // --- File, voix et texte des alertes --------------------------------------------------------------
    const ignored = (a) => a.type === "donation" && Number(a.value) < Number(S().minAmount || 0);
    // Palier d'un don : le plus haut dont le minimum est atteint (même calcul dans alerts.js).
    const tierOf = (a) => a.tier || TIERS.filter((t) => S()[t + "Enabled"] && a.value >= Number(S()[t + "Min"])).sort((x, y) => S()[y + "Min"] - S()[x + "Min"])[0] || "";
    const queue = createQueue({
      play: (alert, playId) => hark.broadcast("alert", { ...alert, playId }),
      stop: () => hark.broadcast("skip", {}),
      length: (a) => {
        const s = S();
        if (!s[a.type + "Enabled"] || ignored(a)) return 0;
        const shown = Math.max(1, Number(a.type === "donation" && s[tierOf(a) + "Duration"]) || Number(s.duration) || 7) * 1000;
        return Math.max(shown, a.speak ? 1000 + a.speak.max : 0) + 1250; // + animation de sortie
      },
      changed: (q) => { hark.broadcast("file", q); card(); },
      turn: {
        on: () => S().sharedQueue !== false && !!hark.dependencies?.has("alertes"),
        ask: async (b) => (await hark.dependencies.call("alertes", "/turn", b)).state,
        done: (id) => hark.dependencies.call("alertes", "/turn", { id, done: true }),
      },
    });

    // Message et pseudo filtrés, puis texte à lire : à faire au moment d'envoyer, avec les réglages actuels.
    function dress(alert) {
      const s = S(), a = { ...alert };
      const badName = hasBlocked(a.name, s.blockedWords), badText = hasBlocked(a.message, s.blockedWords);
      const read = a.type === "donation" && s.ttsEnabled && a.message && !badName && !badText && (a.test || a.value >= Number(s.ttsMin || 0));
      if (read) {
        const message = a.message.replace(/(https?:\/\/|www\.)\S+/gi, "lien").replace(/(.)\1{4,}/gu, "$1$1$1");
        const max = Math.max(20, Number(s.ttsMax) || 200);
        const text = hark.template.fill(s.ttsText || "{message}", { name: a.name, amount: a.amount, periode: a.periode, message: message.length > max ? message.slice(0, max).replace(/\s+\S*$/, "") : message }).trim().slice(0, 600);
        const rate = Math.min(2, Math.max(0.5, Number(s.ttsRate) || 1));
        // max : temps laissé à la voix (large : une voix dit environ 14 signes par seconde).
        if (text) a.speak = { text, voice: s.ttsVoice || "", rate, volume: s.ttsVolume ?? 80, max: Math.round(2000 + (text.length * 110) / rate) };
      }
      if (s.blockedHide !== false) { if (badText) a.message = ""; if (badName) a.name = "Anonyme"; }
      return a;
    }

    // --- Totaux ---------------------------------------------------------------------------------------
    const sumFrom = (from) => round(donations.reduce((t, d) => (Date.parse(d.at) >= from ? t + d.amount : t), 0));
    function totals() {
      const d = new Date();
      return {
        live: live.startedAt ? sumFrom(Date.parse(live.startedAt)) : 0,
        month: sumFrom(new Date(d.getFullYear(), d.getMonth(), 1).getTime()),
        since: since ? sumFrom(Date.parse(since + "T00:00:00")) : 0,
        total: sumFrom(0),
      };
    }
    const biggest = () => donations.reduce((b, d) => (!b || d.amount > b.amount ? d : b), null);
    const words = (d) => (d ? `${d.name} (${money(d.amount, d.currency)})` : "");
    function vars() {
      const t = totals();
      return { live: num(t.live), mois: num(t.month), depuis: num(t.since), total: num(t.total), dernier: words(donations.at(-1)), record: words(biggest()) };
    }

    // --- Début du live ------------------------------------------------------------------------------------
    function online(at) {
      const t = Date.parse(at) || Date.now();
      if (live.startedAt && !live.endedAt && live.streamAt === at) return;
      const same = live.startedAt && live.endedAt && t - Date.parse(live.endedAt) < SAME_LIVE_MS;
      live = { startedAt: same ? live.startedAt : new Date(t).toISOString(), streamAt: at, endedAt: null };
      hark.storage.write(SESSION_FILE, live);
      hark.broadcast("dons", {});
    }
    hark.on("twitch:stream.online", (e) => { if (!e._test) online(e.started_at || new Date().toISOString()); });
    hark.on("twitch:stream.offline", (e) => {
      if (e._test || !live.startedAt) return;
      live.endedAt = new Date().toISOString();
      hark.storage.write(SESSION_FILE, live);
    });
    // Hark! démarré pendant le live : le début est lu sur Twitch.
    async function checkLive() {
      const b = hark.twitch?.broadcaster;
      if (!b) return;
      try { const s = (await hark.twitch.helix("GET", "/streams?user_id=" + b.id)).data?.[0]; if (s) online(s.started_at); } catch (err) { hark.log("Début du live :", err.message); }
    }
    hark.on("connected", checkLive);
    checkLive();

    // --- Accueil ---------------------------------------------------------------------------------------------
    const CARD_STATES = { idle: "À connecter", connecting: "Connexion…", connected: "Connecté", refused: "Clé refusée", error: "Injoignable" };
    function card() {
      if (stopped) return;
      if (!hasKey()) return hark.home.set([]);
      const q = queue.state(), l = donations.at(-1), bad = status.state === "refused" || status.state === "error";
      const when = l ? new Date(l.at) : null;
      const time = when && (Date.now() - when < 18 * 3600000 ? when.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : when.toLocaleDateString("fr-FR", { day: "numeric", month: "long" }));
      hark.home.set([{
        icon: "💸", label: "Tipeee", value: q.paused && !bad ? "En pause" : CARD_STATES[status.state], highlight: bad || q.paused,
        sub: [q.waiting ? `${q.waiting} en attente` : "", l ? `Dernier : ${l.name}, ${money(l.amount, l.currency)} (${time})` : "Aucun don reçu"].filter(Boolean).join(" · ").slice(0, 80),
        buttons: [
          q.paused ? { label: "Reprendre", title: "Les alertes en attente passent l'une après l'autre", action: "resume" } : { label: "Pause", title: "Les alertes Tipeee attendent, aucune n'est perdue", action: "pause" },
          ...(q.playing ? [{ label: "Passer", title: "Retirer de l'écran l'alerte en cours", action: "skip" }] : []),
          ...(q.waiting ? [{ label: "Vider", title: "Oublier les alertes Tipeee en attente", action: "clear" }] : []),
        ],
      }]);
    }
    hark.on("home:action", (action) => queue.act(action));

    function thank(alert) {
      const s = S();
      if (!s.chatEnabled || !s.chatText || alert.test || alert.type !== "donation" || alert.value < Number(s.chatMin || 0)) return;
      const bad = (t) => hasBlocked(t, s.blockedWords);
      const v = vars();
      const text = hark.template.fill(s.chatText, { name: bad(alert.name) ? "Anonyme" : alert.name, amount: alert.amount, periode: alert.periode, message: bad(alert.message) ? "" : alert.message, live: v.live, mois: v.mois, depuis: v.depuis, total: v.total }).trim().slice(0, 500);
      if (text) Promise.resolve(hark.chat.send(text)).catch((err) => hark.log("Remerciement impossible :", err.message));
    }

    function record(alert) {
      if (alert.test || alert.type !== "donation" || !(alert.value > 0)) return;
      const now = Date.now();
      donations.push({
        id: now.toString(36) + Math.random().toString(36).slice(2, 6), at: new Date(now).toISOString(), name: alert.name, amount: round(alert.value), currency: alert.currency || "EUR",
        ...(alert.message ? { message: alert.message } : {}), ...(alert.periode ? { periode: alert.periode } : {}),
      });
      donations = donations.filter((d) => now - (Date.parse(d.at) || 0) < KEEP_MS).slice(-KEEP_MAX);
      hark.storage.write(DONATIONS_FILE, donations);
      hark.broadcast("dons", {}); // (le panel relit /historique)
      card();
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
      card();
    }

    function send(alert) {
      hark.log("Alerte :", alert.type, alert.name, alert.amount ?? "");
      queue.add(dress(alert));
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
      status.last = { type, name, amount: alert.amount ?? "", at: new Date().toISOString(), test: !!alert.test };
      record(alert);
      send(alert);
      thank(alert);
      hark.broadcast("status", { state: status.state });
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
      let joined = false, heard = Date.now();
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
        status.heardAt = new Date(heard = Date.now()).toISOString();
        if (s[0] === "0") { // ouverture Engine.IO
          let info = {};
          try { info = JSON.parse(s.slice(1)); } catch {}
          if (eio === 4) socket.send("40"); // socket.io v3+ : on demande la connexion à « / »
          // Engine.IO 3 : c'est le client qui envoie les pings. Plus rien reçu pendant 3 tours : connexion morte (PC sorti
          // de veille, box redémarrée…), on recommence.
          const every = Math.max(5000, Number(info.pingInterval) || 25000);
          clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (Date.now() - heard > every * 3) { disconnect(); return retry("connexion perdue, nouvel essai…"); }
            if (eio === 3) { try { socket.send("2"); } catch {} }
          }, every);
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
    // { donations: [{ at, name, amount, currency }], total, last, biggest, totals: { live, month, since, total }, vars }
    hark.http.get("/donations", () => {
      const short = (d) => (d ? { at: d.at, name: d.name, amount: d.amount, currency: d.currency } : null);
      const t = totals();
      return { json: { donations: donations.map(short), total: t.total, last: short(donations.at(-1)), biggest: short(biggest()), totals: t, vars: vars() } };
    }, { shared: true });
    // Historique du panel : les 200 derniers dons, avec leur message public.
    const history = () => ({ donations: donations.slice(-200).reverse(), count: donations.length, totals: totals(), since, liveAt: live.startedAt || null, last: words(donations.at(-1)), biggest: words(biggest()) });
    hark.http.get("/historique", () => ({ json: history() }));
    hark.http.post("/depuis", ({ json }) => {
      const date = String(json?.date || "");
      if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) return { status: 400, text: "Date illisible." };
      since = date;
      hark.storage.write(SINCE_FILE, { date });
      return { json: history() };
    });
    // Rejouer l'alerte d'un don : à l'écran seulement (ni compté une 2e fois, ni remercié dans le chat).
    hark.http.post("/rejouer", ({ json }) => {
      const d = donations.find((x) => (x.id || x.at) === json?.id);
      if (!d) return { status: 404, text: "Ce don n'est plus dans l'historique." };
      send({ type: "donation", name: d.name, value: d.amount, currency: d.currency, amount: money(d.amount, d.currency), periode: d.periode || "", message: d.message || "" });
      return { json: queue.state() };
    });
    hark.http.get("/file", () => ({ json: queue.state() }));
    hark.http.get("/en-cours", () => ({ json: queue.now() })); // overlay rechargé pendant une alerte
    hark.http.post("/file", ({ json }) => (queue.act(json?.action) ? { json: queue.state() } : { status: 400, text: "Action inconnue" }));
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

    // Exemple d'un type d'alerte, ou d'un palier (montant = son minimum).
    function sample(type) {
      if (TIERS.includes(type)) {
        const value = Math.max(1, Number(S()[type + "Min"]) || 0);
        return { type: "donation", test: true, ...SAMPLES.donation, value, amount: money(value, "EUR"), tier: type };
      }
      return Object.hasOwn(SAMPLES, type || "") ? { type, test: true, ...SAMPLES[type] } : null;
    }
    hark.http.get("/sample", (req) => { const a = sample(req.query.type); return { json: a && dress(a) }; });
    hark.http.post("/test", (req) => {
      const alert = sample(req.json?.type);
      if (!alert) return { status: 400, text: "Type d'alerte inconnu" };
      send(alert);
      return { json: alert };
    });

    connect();

    stopFn = () => { stopped = true; queue.close(); disconnect(); };
  },
  stop() {
    if (stopFn) stopFn();
  },
};
