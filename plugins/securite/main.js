// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Sécurité du chat » :
//  - filtres (filtres.js, listes.js) : mots interdits, propos haineux, menaces, arnaques, liens, infos privées, spam…
//    Chacun a son action : signaler, effacer, avertir, exclure, bannir. Tout est noté dans le journal, et le streamer est prévenu.
//  - fin du live : chat réservé aux followers ou aux abonnés, puis remis comme avant au live suivant.
//  - forteresse : chat verrouillé quelques minutes, à la main ou tout seul pendant une attaque.
//  - attaques : vague de faux follows, ou de comptes tout neufs qui écrivent en même temps.
// Mode essai (au départ) : les filtres signalent, mais ne touchent à rien. Les boutons, eux, agissent toujours.
//
// Confidentialité : le flux des réglages et des événements d'un plugin est lisible par toutes les pages. Les mots interdits,
// les infos privées et le journal n'y passent donc jamais : fichiers à part, et seulement un signal « changed » / « alert ».

const F = require("./filtres.js");
const LISTS = require("./listes.js");

const T = { minute: 60000, second: 1000, lookup: 1500, publish: 200, say: 5000, retry: 60000, followWindow: 30000, youngWindow: 60000, attackGap: 5 * 60000, save: 1000 };
const DAY = 86400000;
const JOURNAL_MAX = 300, KNOWN_MAX = 20000, WORDS_MAX = 500;
const ACTIONS = ["off", "alert", "delete", "warn", "timeout", "ban"];
const FILTERS = { // réglage de l'action : `${clé}Action`
  private: "info privée", hate: "propos haineux", threat: "menace", words: "mot interdit", scam: "arnaque", insult: "insulte", contact: "coordonnées",
  link: "lien", flood: "trop de messages", repeat: "message répété", caps: "majuscules", emotes: "trop d'emotes", zalgo: "texte déformé", young: "compte récent",
};
const SCOPES = { modes: "moderator:manage:chat_settings", messages: "moderator:manage:chat_messages", bans: "moderator:manage:banned_users", warnings: "moderator:manage:warnings" };
const MODE_KEYS = ["follower", "slow", "subs", "emotes", "unique"];

const clean = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const int = (v, min, max, def = min) => { const n = Math.round(Number(v)); return v !== "" && v != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const has = (badges, ...ids) => (badges || []).some((b) => ids.includes(b.set_id));
const lines = (v, n, max) => [...new Set((Array.isArray(v) ? v : String(v ?? "").split("\n")).map((x) => clean(x, n)).filter(Boolean))].slice(0, max);

// Modes du chat : forme de Twitch ↔ { follower: minutes | null, slow: secondes | null, subs, emotes, unique }.
const readModes = (c) => ({
  follower: c.follower_mode ? c.follower_mode_duration || 0 : null, slow: c.slow_mode ? c.slow_mode_wait_time || 30 : null,
  subs: !!c.subscriber_mode, emotes: !!c.emote_mode, unique: !!c.unique_chat_mode,
});
function modeBody(modes) {
  const b = {};
  for (const [k, v] of Object.entries(modes)) {
    if (k === "follower") Object.assign(b, v === null ? { follower_mode: false } : { follower_mode: true, follower_mode_duration: v });
    else if (k === "slow") Object.assign(b, v === null ? { slow_mode: false } : { slow_mode: true, slow_mode_wait_time: v });
    else b[{ subs: "subscriber_mode", emotes: "emote_mode", unique: "unique_chat_mode" }[k]] = v;
  }
  return b;
}
// Le plus strict des deux : Hark! n'assouplit jamais un mode déjà choisi.
const stricter = (a, b) => (a == null ? b : b == null ? a : typeof a === "boolean" ? a || b : Math.max(a, b));

let stopAll = null;

function start(hark) {
  const S = () => hark.settings.get();
  let stopped = false;
  const timers = new Map();
  const later = (name, fn, ms) => { clearTimeout(timers.get(name)); timers.set(name, setTimeout(() => { timers.delete(name); fn(); }, Math.max(0, ms))); };
  const cancel = (name) => { clearTimeout(timers.get(name)); timers.delete(name); };

  let lists = { words: [], allowed: [], domains: ["twitch.tv", "youtube.com", "youtu.be"], trusted: [], ...hark.storage.read("listes.json", {}) };
  let secrets = hark.storage.read("prive.secret.json", {})?.words || [];
  let journal = hark.storage.read("journal.json", []) || [];
  const known = hark.storage.read("connus.json", {}) || {}; // { id: heure du premier message }
  // live : en direct ? · closing : fermeture prévue · layers, base, applied : voir « Modes du chat »
  const m = { live: null, offAt: 0, closing: false, layers: {}, base: null, applied: {}, ...hark.storage.read("modes.json", {}) };
  let matchers;
  function build() {
    matchers = { private: F.matcher(secrets), words: F.matcher(lists.words, lists.allowed) };
    for (const k of Object.keys(LISTS)) matchers[k] = F.matcher(LISTS[k], lists.allowed);
  }
  build();

  const me = () => hark.twitch.broadcaster;
  const can = (what) => !!me()?.scopes?.includes(SCOPES[what]);
  const q = (extra = "") => `broadcaster_id=${me().id}&moderator_id=${me().id}${extra}`;
  const fill = (key, vars) => hark.template.fill(String(S()[key] ?? ""), vars).trim();
  let lastSay = 0;
  function say(text, { throttle = false } = {}) {
    if (!text || stopped || (throttle && Date.now() - lastSay < T.say)) return;
    if (throttle) lastSay = Date.now();
    Promise.resolve(hark.chat.send(text.slice(0, 500))).catch((err) => hark.log("Message impossible :", err.message));
  }

  // --- Journal et alertes ---------------------------------------------------------------------------------
  function saveJournal() {
    if (!timers.has("journal")) later("journal", () => hark.storage.write("journal.json", journal), T.save);
    publish();
  }
  function note(entry, level = "info") {
    const e = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), at: Date.now(), seen: level === "info", level, ...entry };
    journal = [e, ...journal].slice(0, JOURNAL_MAX);
    saveJournal();
    if (level !== "info") hark.broadcast("alert", { level }); // le contenu se lit par /state, pas dans le flux
    return e;
  }
  const why = (err) => (err.status === 401 || err.status === 403 ? "Twitch refuse : reconnecte ton compte (accueil), ou cette personne est modératrice" : err.message);

  // --- Sanctions ------------------------------------------------------------------------------------------
  const punish = {
    async delete(e) {
      if (!e.messageId) throw new Error("Ce message n'a pas d'identifiant"); // sans identifiant, Twitch viderait tout le chat
      if (!can("messages")) throw new Error("reconnecte ton compte Twitch pour effacer des messages");
      try { await hark.twitch.helix("DELETE", `/moderation/chat?${q(`&message_id=${encodeURIComponent(e.messageId)}`)}`); }
      catch (err) { if (err.status !== 404) throw err; } // déjà effacé
    },
    async warn(e) {
      await punish.delete(e);
      if (!can("warnings")) throw new Error("message effacé, mais reconnecte ton compte Twitch pour avertir");
      await hark.twitch.helix("POST", `/moderation/warnings?${q()}`, { data: { user_id: e.userId, reason: `${e.label} (Hark!)` } });
    },
    async ban(e, minutes) { // Twitch efface aussi les messages de la personne
      if (!can("bans")) { await punish.delete(e); throw new Error("message effacé, mais reconnecte ton compte Twitch pour exclure ou bannir"); }
      const data = { user_id: e.userId, reason: `${e.label} (Hark!)` };
      if (minutes) data.duration = minutes * 60;
      await hark.twitch.helix("POST", `/moderation/bans?${q()}`, { data });
    },
    async pardon(e) {
      if (!can("bans")) throw new Error("reconnecte ton compte Twitch pour lever une sanction");
      try { await hark.twitch.helix("DELETE", `/moderation/bans?${q(`&user_id=${encodeURIComponent(e.userId)}`)}`); }
      catch (err) { if (err.status !== 400) throw err; } // l'exclusion était déjà finie
    },
  };
  const timeoutMinutes = () => int(S().timeoutMinutes, 1, 20160, 10);
  const strikes = new Map(); // id → heures des messages retirés
  function strike(id) {
    const since = Date.now() - 30 * T.minute, list = (strikes.get(id) || []).filter((t) => t > since);
    list.push(Date.now());
    strikes.delete(id);
    strikes.set(id, list);
    if (strikes.size > 3000) strikes.delete(strikes.keys().next().value);
    return list.length;
  }
  const DONE = { alert: "signalé", delete: "effacé", warn: "effacé, averti", timeout: "exclu", ban: "banni" };
  const sanctioned = (e) => /^(exclu|banni)/.test(e.status);

  async function sanction(u, filter, found, message) {
    const s = S(), trial = s.trial !== false;
    let action = s[filter + "Action"], escalated = false;
    if (ACTIONS.indexOf(action) < 1) return;
    const max = int(s.strikes, 0, 20);
    if (!u.test && ["delete", "warn", "timeout"].includes(action) && strike(u.id) >= max && max && action !== "timeout") { action = "timeout"; escalated = true; }
    const label = FILTERS[filter];
    // Une info privée ne doit réapparaître nulle part, pas même ici.
    const hidden = filter === "private" || filter === "contact";
    const e = note({
      kind: "message", filter, label, user: u.name, login: u.login, userId: u.id, messageId: message.id, action, escalated, test: u.test,
      text: hidden ? "(texte masqué : il contient une info privée)" : clean(message.text, 300), found: hidden ? "" : found,
      status: u.test ? "test" : trial ? "essai" : "en cours",
    }, ["hate", "threat", "private", "contact"].includes(filter) || ["timeout", "ban"].includes(action) ? "high" : "low");
    if (u.test || trial) return;
    try {
      if (action === "timeout" || action === "ban") await punish.ban(e, action === "ban" ? 0 : timeoutMinutes());
      else if (action !== "alert") await punish[action](e);
      e.status = DONE[action] + (action === "timeout" ? ` ${timeoutMinutes()} min` : "");
      if (action === "delete" || action === "warn") say(fill("msgRemoved", { user: u.name, raison: label }), { throttle: true });
    } catch (err) {
      e.status = "échec";
      e.error = why(err);
      hark.log(`Modération impossible (${label}) :`, e.error);
    }
    saveJournal();
  }

  // --- Lecture d'un message -------------------------------------------------------------------------------
  const on = (f) => ACTIONS.indexOf(S()[f + "Action"]) > 0;
  // Filtres qui ne dépendent que du message : { filter, found } ou null. skip : dispensé des filtres légers (VIP, abonnés).
  function read(text, fragments, { skip = false, permitted = false } = {}) {
    const s = S();
    for (const f of ["private", "hate", "threat", "words", "scam", "insult"]) {
      const found = on(f) && matchers[f].find(text);
      if (found) return { filter: f, found };
    }
    if (on("contact") && F.contact(text)) return { filter: "contact", found: "" };
    if (skip) return null;
    if (on("link") && !permitted) {
      const bad = F.links(text).find((h) => !F.allowedHost(h, lists.domains));
      if (bad) return { filter: "link", found: bad };
    }
    const x = F.shape(text, fragments);
    if (on("caps") && x.caps >= int(s.capsPercent, 50, 100, 80)) return { filter: "caps", found: x.caps + " %" };
    if (on("emotes") && x.emotes > int(s.emotesMax, 1, 100, 15)) return { filter: "emotes", found: String(x.emotes) };
    if (on("zalgo") && x.zalgo) return { filter: "zalgo", found: "" };
    return null;
  }
  const recent = new Map(); // id → [{ at, text }] de la dernière minute
  function rhythm(u, text) {
    const s = S(), now = Date.now(), norm = F.normalize(text).replace(/[^a-z0-9]+/g, " ").trim() || text;
    const list = [...(recent.get(u.id) || []).filter((x) => now - x.at < 60 * T.second), { at: now, text: norm }].slice(-40);
    recent.delete(u.id);
    recent.set(u.id, list);
    if (recent.size > 3000) recent.delete(recent.keys().next().value);
    const fast = list.filter((x) => now - x.at < 10 * T.second).length, same = list.filter((x) => x.text === norm).length;
    if (on("flood") && fast > int(s.floodMax, 2, 39, 7)) return { filter: "flood", found: `${fast} en 10 s` };
    if (on("repeat") && !text.startsWith("!") && same >= int(s.repeatMax, 2, 20, 4)) return { filter: "repeat", found: `${same} fois` };
    return null;
  }

  const names = new Map(), permits = new Map(); // pseudo → id ; id → fin du droit de poster un lien
  hark.on("twitch:channel.chat.message", (e) => {
    const text = String(e.message?.text || "").replace(/^\u0001ACTION |\u0001$/g, "").trim(), id = String(e.chatter_user_id || "");
    const login = String(e.chatter_user_login || e.chatter_user_name || "").toLowerCase();
    const u = { id, login, name: String(e.chatter_user_name || login || "?"), test: !!e._test };
    // Chat partagé : chaque chaîne modère ses propres viewers.
    if (e.source_broadcaster_user_id && e.source_broadcaster_user_id !== e.broadcaster_user_id) return;
    if (!u.test) {
      names.delete(login);
      names.set(login, id);
      if (names.size > 5000) names.delete(names.keys().next().value);
      if (id === me()?.id || has(e.badges, "broadcaster", "moderator", "lead_moderator")) return command(text);
    }
    if (lists.trusted.some((x) => x.replace(/^@/, "").toLowerCase() === login)) return;
    const s = S(), skip = (s.exemptVip && has(e.badges, "vip")) || (s.exemptSubs && has(e.badges, "subscriber", "founder"));
    const pace = u.test ? null : rhythm(u, text);
    const hit = read(text, e.message?.fragments, { skip, permitted: (permits.get(id) || 0) > Date.now() }) || (skip ? null : pace);
    const message = { id: String(e.message_id || ""), text };
    if (hit) sanction(u, hit.filter, hit.found, message);
    if (!u.test && id && !known[id]) newcomer(u, message, !!hit);
  });

  // --- Nouveaux venus : âge du compte, et vagues de comptes tout neufs --------------------------------------
  let waiting = [], young = [];
  function newcomer(u, message, caught) {
    known[u.id] = Date.now();
    const ids = Object.keys(known);
    if (ids.length > KNOWN_MAX) for (const k of ids.sort((a, b) => known[a] - known[b]).slice(0, 2000)) delete known[k];
    if (!timers.has("known")) later("known", () => hark.storage.write("connus.json", known), T.save * 5);
    if (!on("young") && !int(S().attackCount, 0, 100)) return;
    waiting.push({ u, message, caught });
    if (!timers.has("lookup")) later("lookup", lookup, T.lookup);
  }
  async function lookup() {
    const batch = waiting.splice(0, 100);
    if (waiting.length) later("lookup", lookup, T.lookup);
    let users;
    try { users = (await hark.twitch.helix("GET", "/users?" + batch.map((x) => "id=" + encodeURIComponent(x.u.id)).join("&")))?.data || []; }
    catch (err) { return hark.log("Âge des comptes non vérifié :", err.message); }
    if (stopped) return;
    const days = int(S().youngDays, 1, 365, 7), now = Date.now();
    young = young.filter((at) => now - at < T.youngWindow);
    for (const x of batch) {
      const created = Date.parse(users.find((y) => y.id === x.u.id)?.created_at);
      if (!(now - created < days * DAY)) continue;
      young.push(now);
      const age = Math.floor((now - created) / DAY);
      if (!x.caught && on("young")) sanction(x.u, "young", age ? `créé il y a ${age} j` : "créé aujourd'hui", x.message);
    }
    const max = int(S().attackCount, 0, 100, 5);
    if (max && young.length >= max) { attack(`${young.length} nouveaux comptes de moins de ${days} jours écrivent en même temps`); young = []; }
  }

  let follows = [];
  hark.on("twitch:channel.follow", (e) => {
    const max = int(S().followBurst, 0, 1000, 20), now = Date.now();
    if (e._test || !max) return;
    follows = [...follows.filter((t) => now - t < T.followWindow), now];
    if (follows.length >= max) { attack(`${follows.length} follows en moins de ${Math.round(T.followWindow / 1000)} s`); follows = []; }
  });
  let lastAttack = 0;
  function attack(reason) {
    if (Date.now() - lastAttack < T.attackGap) return;
    lastAttack = Date.now();
    const auto = S().attackFort && S().trial === false;
    note({ kind: "attack", label: "attaque possible", text: reason, status: auto ? "forteresse activée" : S().attackFort ? "essai" : "signalé" }, "high");
    if (auto) fortress("attaque détectée");
  }

  // --- Modes du chat --------------------------------------------------------------------------------------
  // layers : ce que Hark! impose en ce moment (closed : fin du live ; fort : forteresse).
  // base : les modes d'avant, à remettre. applied : ce que Hark! a réglé en dernier.
  const saveModes = () => hark.storage.write("modes.json", m);
  function wanted() {
    const s = S(), w = {};
    const add = (k, v) => { w[k] = stricter(w[k], v); };
    if (m.layers.closed) {
      if (s.closeMode === "subs") add("subs", true);
      else if (s.closeMode === "emotes") add("emotes", true);
      else add("follower", int(s.closeFollowMinutes, 0, 129600));
    }
    if (m.layers.fort) {
      add("follower", int(s.fortFollowMinutes, 0, 129600, 10));
      if (int(s.fortSlow, 0, 120)) add("slow", int(s.fortSlow, 3, 120));
      if (s.fortUnique) add("unique", true);
      if (s.fortSubs) add("subs", true);
    }
    return w;
  }
  let chain = Promise.resolve();
  const sync = () => (chain = chain.then(syncModes).catch((err) => {
    m.error = why(err);
    hark.log("Modes du chat non changés :", m.error);
    publish();
    if (!stopped && err.status !== 401 && err.status !== 403) later("modes", sync, T.retry); // panne passagère
  }));
  async function syncModes() {
    if (stopped) return;
    const w = wanted(), keys = Object.keys(w);
    if (!keys.length && !Object.keys(m.applied).length) { delete m.error; return; }
    if (!me()) throw new Error("compte Twitch non connecté");
    if (!can("modes")) throw Object.assign(new Error("autorisation manquante"), { status: 403 });
    const data = (await hark.twitch.helix("GET", `/chat/settings?${q()}`))?.data?.[0];
    if (!data) throw new Error("Twitch n'a pas donné les modes du chat");
    const cur = readModes(data), change = {}, applied = {};
    m.base ||= {};
    // Changé à la main depuis : c'est ce choix qui compte, et qui sera gardé.
    for (const k of MODE_KEYS) if (!(k in m.applied) || m.applied[k] !== cur[k]) m.base[k] = cur[k];
    for (const k of MODE_KEYS) {
      const target = k in w ? stricter(m.base[k], w[k]) : k in m.applied ? m.base[k] : cur[k];
      if (target !== cur[k]) change[k] = target;
      if (k in w) applied[k] = target;
    }
    if (Object.keys(change).length) await hark.twitch.helix("PATCH", `/chat/settings?${q()}`, modeBody(change));
    m.applied = applied;
    if (!keys.length) m.base = null;
    delete m.error;
    saveModes();
    publish();
  }

  function close(manual) {
    cancel("close");
    m.closing = false;
    if (m.layers.closed) return;
    m.layers.closed = { at: Date.now() };
    saveModes();
    note({ kind: "mode", label: "chat fermé", text: manual ? "à la main" : "fin du live", status: { subs: "abonnés seulement", emotes: "emotes seulement" }[S().closeMode] || "followers seulement" });
    say(fill("msgClosed", {}));
    return sync();
  }
  function reopen(manual) {
    cancel("close");
    m.closing = false;
    if (!m.layers.closed) return saveModes();
    delete m.layers.closed;
    saveModes();
    note({ kind: "mode", label: "chat rouvert", text: manual ? "à la main" : "début du live", status: "modes d'avant remis" });
    return sync();
  }
  function fortress(reason, minutes = int(S().fortMinutes, 1, 1440, 10)) {
    const fresh = !m.layers.fort;
    m.layers.fort = { until: Date.now() + minutes * T.minute };
    saveModes();
    later("fort", () => peace("fin du délai"), minutes * T.minute);
    if (fresh) { note({ kind: "mode", label: "forteresse", text: reason, status: `${minutes} min` }); say(fill("msgFort", { minutes })); }
    publish();
    return sync();
  }
  function peace(reason) {
    cancel("fort");
    if (!m.layers.fort) return;
    delete m.layers.fort;
    saveModes();
    note({ kind: "mode", label: "fin de la forteresse", text: reason, status: "modes d'avant remis" });
    return sync();
  }

  const liveNow = async () => !!(await hark.twitch.helix("GET", `/streams?user_id=${me().id}`))?.data?.length;
  hark.on("twitch:stream.offline", (e) => {
    if (e._test) return hark.log("Test de fin du live : les modes du chat ne sont pas changés.");
    m.live = false;
    m.offAt = Date.now();
    scheduleClose();
  });
  // Un délai : une coupure de connexion de quelques secondes ne doit pas fermer le chat.
  function scheduleClose() {
    m.closing = S().closeMode !== "none";
    saveModes();
    if (m.closing) later("close", async () => {
      // Fin vue à la reconnexion de Hark!, pas annoncée par Twitch : on vérifie une dernière fois.
      if (Date.now() - m.offAt > 5 * 60000 && await liveNow().catch(() => false)) return goneLive();
      if (m.live === false && S().closeMode !== "none") close();
    }, int(S().closeDelay, 0, 3600, 60) * T.second);
    publish();
  }
  let onAt = 0;
  hark.on("twitch:stream.online", (e) => { if (!e._test) { onAt = Date.now(); goneLive(); } });
  function goneLive() {
    m.live = true;
    m.offAt = 0;
    cancel("close");
    m.closing = false;
    saveModes();
    if (S().openRestore) reopen();
    publish();
  }
  // Hark! fermé pendant la fin ou le début du live : rattrapé à la connexion.
  async function check() {
    if (!me()) return;
    try {
      const live = await liveNow(), before = m.live;
      // La liste des lives de Twitch a quelques minutes de retard sur ses événements : ceux-ci l'emportent.
      if (!live && Date.now() - onAt < 5 * 60000) return;
      if (live && before !== true && Date.now() - m.offAt > 5 * 60000) goneLive();
      else if (!live) { m.live = false; saveModes(); if ((before === true || m.closing) && !timers.has("close")) scheduleClose(); }
      else if (m.closing && !timers.has("close")) scheduleClose();
    } catch (err) { hark.log("État du live non vérifié :", err.message); }
    finally { sync(); publish(); }
  }
  hark.on("connected", check);

  // --- Commandes des modérateurs --------------------------------------------------------------------------
  function command(text) {
    if (!text.startsWith("!")) return;
    const s = S(), [cmd, arg = ""] = text.split(/\s+/), is = (k) => s[k] && cmd.toLowerCase() === String(s[k]).trim().toLowerCase();
    if (is("permitCommand")) {
      const login = arg.replace(/^@/, "").toLowerCase(), who = names.get(login);
      if (!who) return;
      permits.set(who, Date.now() + T.minute);
      if (permits.size > 500) permits.delete(permits.keys().next().value);
      say(`@${login} tu peux poster un lien pendant 1 minute.`);
    } else if (is("fortCommand")) fortress("demandée dans le chat", int(arg, 1, 1440, int(s.fortMinutes, 1, 1440, 10)));
    else if (is("peaceCommand")) peace("demandée dans le chat");
  }
  function announce() {
    const s = S(), add = (name, description) => (name ? [{ name, description, permission: "moderator" }] : []);
    hark.chat.commands([...add(s.permitCommand, "Laisser quelqu'un poster un lien pendant 1 minute"), ...add(s.fortCommand, "Verrouiller le chat (forteresse)"), ...add(s.peaceCommand, "Lever la forteresse")]);
  }

  // --- Actions du streamer (panel, dock, accueil) : elles agissent même en mode essai -------------------------
  async function decide(entry, what) {
    const e = journal.find((x) => x.id === entry);
    if (!e) throw new Error("Cette ligne n'est plus dans le journal");
    if (what !== "seen") {
      if (e.test || !e.userId) throw new Error("Il n'y a personne à modérer sur cette ligne");
      try {
        if (what === "delete") { await punish.delete(e); e.status = "effacé"; }
        else if (what === "timeout") { await punish.ban(e, timeoutMinutes()); e.status = `exclu ${timeoutMinutes()} min`; }
        else if (what === "ban") { await punish.ban(e, 0); e.status = "banni"; }
        else if (what === "pardon" || what === "trust") {
          if (sanctioned(e)) await punish.pardon(e);
          strikes.delete(e.userId);
          if (what === "trust") { lists.trusted = lines([...lists.trusted, e.login], 60, 500); hark.storage.write("listes.json", lists); }
          e.status = what === "trust" ? "de confiance" : "pardonné";
        } else throw new Error("Action inconnue");
      } catch (err) { throw new Error(why(err)); }
      delete e.error;
    }
    e.seen = true;
    saveJournal();
  }
  async function clearChat() {
    if (!can("messages")) throw new Error("Reconnecte ton compte Twitch pour vider le chat");
    try { await hark.twitch.helix("DELETE", `/moderation/chat?${q()}`); } catch (err) { throw new Error(why(err)); }
    note({ kind: "mode", label: "chat vidé", text: "à la main", status: "fait" });
  }
  async function act(what) {
    if (what === "fort") await fortress("demandée par le streamer");
    else if (what === "peace") await peace("demandée par le streamer");
    else if (what === "close") await close(true);
    else if (what === "reopen") await reopen(true);
    else if (what === "clear") await clearChat();
    else if (what === "seen") { for (const e of journal) e.seen = true; saveJournal(); }
    else if (what === "erase") { journal = []; saveJournal(); }
    else throw new Error("Action inconnue");
  }

  // --- État, accueil --------------------------------------------------------------------------------------
  function state() {
    const day = journal.filter((e) => Date.now() - e.at < DAY && e.kind === "message" && !e.test), filters = {};
    for (const e of day) filters[e.label] = (filters[e.label] || 0) + 1;
    return {
      connected: !!me(), missing: Object.keys(SCOPES).filter((k) => !can(k)), trial: S().trial !== false, live: m.live,
      closed: !!m.layers.closed, closing: timers.has("close"), fort: m.layers.fort || null, modeError: m.error || null,
      timeout: timeoutMinutes(), unseen: journal.filter((e) => !e.seen).length, journal,
      day: { total: day.length, people: new Set(day.map((e) => e.userId)).size, filters: Object.entries(filters).sort((a, b) => b[1] - a[1]) },
    };
  }
  function publish() { if (!stopped && !timers.has("publish")) later("publish", () => { hark.broadcast("changed", {}); home(); }, T.publish); }
  let notice = "";
  function home() {
    const s = state(), b = (label, title, action) => ({ label, title, action }), n = s.day.total;
    const e = journal.find((x) => !x.seen && Date.now() - x.at < 3600000);
    const cards = [{
      icon: "🛡️", label: "Sécurité du chat", highlight: !!s.fort,
      value: s.fort ? "Forteresse" : s.closed ? "Chat fermé" : s.trial ? "Mode essai" : "Chat surveillé",
      sub: clean(notice || s.modeError || (s.fort ? `jusqu'à ${new Date(s.fort.until).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : s.trial ? "Les filtres signalent, sans toucher au chat" : n ? `${n} message${n > 1 ? "s" : ""} signalé${n > 1 ? "s" : ""} en 24 h` : "Rien à signaler"), 80),
      buttons: [s.fort ? b("Lever", "Remettre les modes d'avant", "peace") : b("Forteresse", "Verrouiller le chat quelques minutes", "fort"), ...(s.closed ? [b("Rouvrir", "Remettre les modes d'avant", "reopen")] : [])],
    }];
    if (e) cards.push({
      icon: e.kind === "attack" ? "🚨" : "⚠️", label: clean(`Alerte : ${e.label}`, 40), value: clean(e.user || "Attaque possible", 60), sub: clean(`${e.status} · ${e.text}`, 80), highlight: true,
      ...(s.unseen > 1 ? { tag: `${s.unseen} à voir` } : {}),
      buttons: [b("Vu", "Ranger cette alerte", "seen:" + e.id), ...(!e.userId || e.test ? [] : [sanctioned(e) ? b("Pardonner", "Lever la sanction", "pardon:" + e.id) : b("Exclure", `Exclure ${timeoutMinutes()} minutes`, "timeout:" + e.id)])],
    });
    hark.home.set(cards);
  }
  hark.on("home:action", async (action) => {
    notice = "";
    const [what, entry] = String(action).split(":");
    try { if (entry) await decide(entry, what); else await act(what); } catch (err) { notice = err.message; }
    publish();
  });

  // --- Panel ---------------------------------------------------------------------------------------------
  const getLists = () => ({ ...lists, secrets: secrets.length, provided: Object.fromEntries(Object.entries(LISTS).map(([k, v]) => [k, v.length])) });
  const route = (fn) => async (req) => { try { return { json: await fn(req.json || {}) }; } catch (err) { return { status: 400, text: err.message }; } };
  hark.http.get("/state", () => ({ json: state() }));
  hark.http.get("/lists", () => ({ json: getLists() }));
  hark.http.post("/lists", route((b) => {
    if ("words" in b) lists.words = lines(b.words, 100, WORDS_MAX);
    if ("allowed" in b) lists.allowed = lines(b.allowed, 100, WORDS_MAX);
    if ("domains" in b) lists.domains = lines(b.domains, 100, 200);
    if ("trusted" in b) lists.trusted = lines(b.trusted, 60, 500);
    hark.storage.write("listes.json", lists);
    build();
    return getLists();
  }));
  // Infos privées : on peut en ajouter ou tout effacer, jamais les relire (le panel peut être à l'écran pendant un live).
  hark.http.post("/secrets", route((b) => {
    secrets = b.clear ? [] : lines([...secrets, ...lines(b.add, 100, 100)], 100, 200);
    hark.storage.write("prive.secret.json", { words: secrets });
    build();
    return getLists();
  }));
  hark.http.post("/action", route(async (b) => { await act(String(b.action || "")); return state(); }));
  hark.http.post("/journal", route(async (b) => { await decide(String(b.id || ""), String(b.what || "")); return state(); }));
  hark.http.post("/try", route((b) => {
    const hit = read(clean(b.text, 500), null);
    return hit ? { hit: true, label: FILTERS[hit.filter], found: hit.filter === "private" ? "" : hit.found, action: S()[hit.filter + "Action"] } : { hit: false };
  }));

  hark.on("settings", () => { announce(); if (S().closeMode === "none") { cancel("close"); m.closing = false; } sync(); publish(); });
  announce();
  if (m.layers.fort) {
    const left = m.layers.fort.until - Date.now();
    if (left <= 0) peace("fin du délai"); else later("fort", () => peace("fin du délai"), left);
  }
  check();
  publish();

  stopAll = () => {
    stopped = true;
    const pending = new Set(timers.keys());
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    if (pending.has("journal")) hark.storage.write("journal.json", journal);
    if (pending.has("known")) hark.storage.write("connus.json", known);
  };
  return { stop: stopAll };
}

module.exports = { T, FILTERS, start, stop: () => stopAll?.() };
