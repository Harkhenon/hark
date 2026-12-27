// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Historique des lives (live-history.json) : un relevé Twitch par minute, seulement des chiffres, aucun pseudo.
// - Une erreur de Twitch n'est jamais une fin de live : seule une réponse valide et vide l'est.
// - L'identifiant du live chez Twitch le suit à travers les coupures, les redémarrages de Hark! et minuit.
// - Ce qui n'a pas été vu n'est pas inventé : pic « observé », temps sans relevé compté à part (missed), et fin
//   incertaine signalée (endSeen: false) si Hark! ne tournait plus.
// - Abonnements, bits, raids et chat : comptés au fil des événements de Twitch, null si Hark! ne les reçoit pas (aucun
//   outil actif ne s'en sert). Les viewers du chat sont reconnus en mémoire seulement : après un redémarrage de Hark!
//   en plein live, leur nombre est un minimum (chatPartial).
// - Fichier abîmé : mis de côté sous un autre nom, jamais écrasé.

const fs = require("fs");
const path = require("path");
const { writeJson } = require("./files");

const FILE = "live-history.json";
const VERSION = 1;
const EVERY = 60 * 1000;
const FIRST = 10 * 1000;        // le temps que Twitch se connecte
const GAP = 3 * 60 * 1000;      // au-delà, le temps entre deux relevés n'est pas mesuré
const MAX_LIVES = 2000;         // plus de dix ans à trois lives par semaine
const SHOWN = 100;
const WAITING = 60 * 60 * 1000; // événements reçus avant que Twitch dise le live en cours : gardés une heure au plus
const MAX_WAITING = 20000;
const MAX_CROWD = 50000;

// Compteurs du live, et l'événement de Twitch qui nourrit chacun.
const COUNTS = {
  subs: "channel.subscribe", resubs: "channel.subscription.message", gifts: "channel.subscription.gift",
  bits: "channel.cheer", raids: "channel.raid", messages: "channel.chat.message", chatters: "channel.chat.message",
};
const noCounts = () => Object.fromEntries(Object.keys(COUNTS).map((k) => [k, null]));
const amount = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(1e9, Math.round(Number(v))) : 0);

const time = (iso) => Date.parse(iso);
const isDate = (v) => typeof v === "string" && Number.isFinite(time(v));
const count = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
const text = (v) => (typeof v === "string" ? v.slice(0, 200) : "");

// Un live relu du fichier, ou null s'il n'a pas de sens.
function cleanLive(l) {
  if (!l || typeof l.id !== "string" || !/^[\w-]{1,64}$/.test(l.id) || !isDate(l.startedAt) || !isDate(l.lastSeen)) return null;
  if ([l.measured, l.viewerTime, l.peak].some((v) => count(v) === null)) return null;
  return {
    id: l.id, channel: text(l.channel), startedAt: l.startedAt, lastSeen: l.lastSeen, open: l.open === true, endSeen: l.endSeen === true,
    title: text(l.title), category: text(l.category),
    viewers: count(l.viewers) ?? 0, peak: l.peak, measured: l.measured, viewerTime: l.viewerTime, // millisecondes
    followersStart: count(l.followersStart), followersEnd: count(l.followersEnd),
    counts: Object.fromEntries(Object.keys(COUNTS).map((k) => [k, count(l.counts?.[k])])), chatPartial: l.chatPartial === true,
  };
}

// Contenu du fichier -> { lives, bad } ; bad : quelque chose n'a pas pu être relu.
function parse(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { return { lives: [], bad: true }; }
  if (!data || data.version !== VERSION || !Array.isArray(data.lives)) return { lives: [], bad: true };
  const lives = data.lives.map(cleanLive).filter(Boolean);
  return { lives, bad: lives.length !== data.lives.length };
}
// Du plus ancien au plus récent, un seul par identifiant : celui qui a été suivi le plus longtemps.
function sorted(lives) {
  const byId = new Map();
  for (const l of lives) if (!byId.has(l.id) || time(l.lastSeen) >= time(byId.get(l.id).lastSeen)) byId.set(l.id, l);
  return [...byId.values()].sort((a, b) => time(a.startedAt) - time(b.startedAt)).slice(-MAX_LIVES);
}

// Restauration d'une sauvegarde : ses lives s'ajoutent à ceux d'aujourd'hui, aucun live récent n'est perdu.
function mergeHistory(currentRaw, incomingRaw) {
  const old = parse(incomingRaw).lives.map((l) => ({ ...l, open: false }));
  return JSON.stringify({ version: VERSION, lives: sorted([...old, ...parse(currentRaw).lives]) }, null, 2);
}

// Historique d'une sauvegarde relu en entier ? Sinon, la restauration le dit.
const isIntact = (raw) => !parse(raw).bad;

// isExcluded(identifiant, pseudo) : bots et pseudos exclus (core/excluded.js), absents des messages et des viewers du chat.
function createLiveHistory({ dataDir, twitch, log, now = () => Date.now(), isExcluded = () => false }) {
  const file = path.join(dataDir, FILE);
  let lives = [], notice = "", readOnly = false, saveError = "", unsaved = false;
  let first = null, timer = null, busy = false, stopped = false;
  let waiting = [], crowd = null; // crowd : viewers du chat du live en cours, en mémoire seulement

  function load() {
    lives = []; notice = ""; readOnly = false; saveError = ""; unsaved = false;
    let raw;
    try { raw = fs.readFileSync(file, "utf8"); } catch (err) {
      if (err.code === "ENOENT") return;
      readOnly = true; // illisible pour l'instant : surtout ne pas l'écraser
      notice = "L'historique des lives n'a pas pu être lu : rien n'est enregistré jusqu'au prochain démarrage de Hark!.";
      return log("Historique des lives illisible :", err.message);
    }
    const r = parse(raw);
    lives = sorted(r.lives);
    if (!r.bad) return;
    const aside = `live-history-abime-${new Date(now()).toISOString().replace(/[:.]/g, "-").slice(0, 19)}.json`;
    try {
      fs.copyFileSync(file, path.join(dataDir, aside));
      notice = `Le fichier de l'historique était abîmé. Il est gardé de côté (${aside}) ; une sauvegarde peut rendre les lives manquants.`;
      log("Historique des lives abîmé, gardé dans", aside);
      save(); // un fichier propre : l'abîmé bloquerait les sauvegardes automatiques
    } catch (err) {
      readOnly = true;
      notice = "Le fichier de l'historique est abîmé et n'a pas pu être mis de côté : rien n'est enregistré.";
      log("Historique des lives abîmé, copie impossible :", err.message);
    }
  }
  load();

  function save() {
    if (readOnly || stopped) return;
    try { writeJson(file, { version: VERSION, lives }); saveError = ""; unsaved = false; } catch (err) {
      if (err.message !== saveError) log("Historique des lives non enregistré :", err.message);
      saveError = err.message;
      unsaved = true; // nouvel essai au prochain relevé, même hors ligne
    }
  }

  const close = (live, at, seen) => { live.open = false; live.endSeen = seen && at - time(live.lastSeen) <= GAP; };

  // Un événement de Twitch (les vrais seulement, jamais ceux de test). Enregistré avec le relevé suivant.
  function add(live, { type, n, who }) {
    const c = live.counts;
    if (type === "channel.chat.message") {
      if (crowd?.live !== live.id) {
        crowd = { live: live.id, ids: new Set(), before: c.chatters || 0 };
        if (crowd.before) live.chatPartial = true;
      }
      if (who && crowd.ids.size < MAX_CROWD) crowd.ids.add(who);
      c.messages = (c.messages || 0) + 1;
      c.chatters = Math.max(crowd.before, crowd.ids.size);
      return;
    }
    const key = Object.keys(COUNTS).find((k) => COUNTS[k] === type);
    c[key] = (c[key] || 0) + n;
  }
  function onEvent(type, e) {
    const channel = twitch.user()?.id;
    if (stopped || !channel || !e || !Object.values(COUNTS).includes(type)) return;
    let n = 1, who = null;
    if (type === "channel.subscribe" && e.is_gift) return; // déjà dans les abonnements offerts
    if (type === "channel.subscription.gift") n = amount(e.total) || 1;
    if (type === "channel.cheer") n = amount(e.bits);
    if (type === "channel.chat.message") {
      who = String(e.chatter_user_id || "");
      if (who === String(channel)) return; // le streamer lui-même
      if (e.source_broadcaster_user_id && String(e.source_broadcaster_user_id) !== String(channel)) return; // chat partagé
      if (isExcluded(e.chatter_user_login, e.chatter_user_name)) return;
    }
    const at = now(), x = { at, channel, type, n, who };
    const live = lives.find((l) => l.open && l.channel === channel && at - time(l.lastSeen) <= GAP);
    if (live) return add(live, x);
    waiting = waiting.filter((w) => at - w.at <= WAITING).slice(1 - MAX_WAITING);
    waiting.push(x);
  }

  // Un relevé réussi. stream : réponse de Twitch, ou null si la chaîne est hors ligne.
  // at : l'heure de cette réponse, pas celle de la fin des autres demandes.
  function record(channel, stream, followers, at) {
    const iso = new Date(at).toISOString();
    const id = stream && String(stream.id);
    let changed = false;
    for (const l of lives) if (l.open && l.id !== id) { close(l, at, l.channel === channel); changed = true; }
    if (!stream) { if (changed) save(); return; }

    const viewers = stream.viewer_count;
    let live = lives.find((l) => l.id === id);
    if (!live) {
      // Horloge du PC en retard sur Twitch : un live ne commence pas dans le futur.
      const start = Math.min(time(stream.started_at), at);
      live = { id, channel, startedAt: new Date(start).toISOString(), lastSeen: new Date(start).toISOString(), open: true, endSeen: false,
        title: "", category: "", viewers, peak: viewers, measured: 0, viewerTime: 0, followersStart: followers, followersEnd: followers, counts: noCounts(), chatPartial: false };
      lives = sorted([...lives, live]);
    }
    const step = at - time(live.lastSeen);
    if (live.open && step > 0 && step <= GAP) { // dit hors ligne entre-temps : ce passage n'est pas mesuré
      live.measured += step;
      live.viewerTime += step * (live.viewers + viewers) / 2;
    }
    Object.assign(live, { open: true, endSeen: false, viewers, peak: Math.max(live.peak, viewers), title: text(stream.title), category: text(stream.game_name) });
    if (step > 0) live.lastSeen = iso;
    live.followersStart ??= followers;
    live.followersEnd = followers ?? live.followersEnd;
    // Zéro seulement pour ce que Hark! reçoit vraiment ; le reste demeure inconnu.
    for (const [k, type] of Object.entries(COUNTS)) if (twitch.receives?.(type)) live.counts[k] ??= 0;
    for (const w of waiting) if (w.channel === channel && w.at >= time(live.startedAt) && at - w.at <= WAITING) add(live, w);
    waiting = [];
    save();
  }

  async function poll() {
    const channel = twitch.user()?.id;
    if (busy || stopped || !channel) return;
    busy = true;
    if (unsaved) save();
    try {
      const r = await twitch.helix("GET", "/streams?user_id=" + encodeURIComponent(channel));
      if (!Array.isArray(r?.data)) return; // réponse inattendue : on ne sait pas
      const at = now(), stream = r.data.length ? r.data[0] : null; // seule une liste vide veut dire hors ligne
      if (r.data.length && (!stream || String(stream.user_id) !== String(channel) || stream.type !== "live" || !/^[\w-]{1,64}$/.test(String(stream.id)) || !isDate(stream.started_at) || count(stream.viewer_count) === null)) return;
      const followers = stream ? await twitch.helix("GET", "/channels/followers?first=1&broadcaster_id=" + encodeURIComponent(channel)).then((f) => count(f?.total), () => null) : null;
      if (stopped || twitch.user()?.id !== channel) return; // compte changé entre-temps
      record(channel, stream, followers, at);
    } catch {} // Twitch ne répond pas : état inconnu, surtout pas une fin de live
    finally { busy = false; }
  }

  const view = (l) => {
    const total = Math.max(0, time(l.lastSeen) - time(l.startedAt));
    return {
      // Live en cours sans relevé récent (Twitch ou Internet en panne) : on ne sait plus s'il continue.
      lastSeen: l.lastSeen, stale: l.open && now() - time(l.lastSeen) > GAP,
      startedAt: l.startedAt, endedAt: l.open ? null : l.lastSeen, open: l.open, endSeen: l.endSeen, title: l.title, category: l.category,
      seconds: Math.round(total / 1000), missed: Math.round(Math.max(0, total - l.measured) / 1000),
      peak: l.peak, average: l.measured ? Math.round(l.viewerTime / l.measured) : null,
      followers: l.followersStart === null || l.followersEnd === null ? null : l.followersEnd - l.followersStart,
      counts: l.counts, chatPartial: l.chatPartial,
    };
  };
  const totals = (list) => ({
    lives: list.length,
    days: new Set(list.map((l) => new Date(l.startedAt).toDateString())).size,
    seconds: list.reduce((n, l) => n + l.seconds, 0),
    peak: list.length ? Math.max(...list.map((l) => l.peak)) : null,
  });

  function state() {
    const channel = twitch.user()?.id;
    const all = lives.filter((l) => !channel || l.channel === channel).map(view).reverse();
    const d = new Date(now()); // semaine (du lundi) et mois du calendrier, à l'heure du PC ; un live compte au jour de son début
    const week = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7), month = new Date(d.getFullYear(), d.getMonth(), 1);
    const since = (from) => all.filter((l) => time(l.startedAt) >= from.getTime());
    const unsavedNotice = unsaved ? "L'historique des lives n'a pas pu être enregistré sur le disque. Hark! réessaie chaque minute." : "";
    return { notice: [notice, unsavedNotice].filter(Boolean).join(" "), count: all.length, lives: all.slice(0, SHOWN), totals: { week: totals(since(week)), month: totals(since(month)), all: totals(all) } };
  }

  return {
    poll, state, onEvent,
    start() {
      if (stopped) { stopped = false; load(); } // reprise après une restauration ratée
      first = setTimeout(poll, FIRST);
      timer = setInterval(poll, EVERY);
      first.unref?.();
      timer.unref?.();
    },
    stop() { if (lives.some((l) => l.open)) save(); stopped = true; clearTimeout(first); clearInterval(timer); },
  };
}

// Répétition générale : un faux live d'une heure avec une coupure de deux minutes, dans un dossier provisoire du même disque,
// puis une vraie lecture de Twitch. L'historique du streamer n'est ni lu ni modifié. Renvoie { ok, text }.
async function rehearseHistory({ dataDir, twitch }) {
  let dir = "";
  try {
    dir = fs.mkdtempSync(path.join(dataDir, "repetition-"));
    const start = Date.now() - 2 * 3600000;
    let at = start, live = true;
    const fake = { user: () => ({ id: "1" }), helix: async (_, p) => (p.startsWith("/streams")
      ? { data: live ? [{ id: "1", user_id: "1", type: "live", started_at: new Date(start).toISOString(), viewer_count: 20 }] : [] } : { total: 100 }) };
    const history = createLiveHistory({ dataDir: dir, twitch: fake, log: () => {}, now: () => at });
    for (let i = 1; i <= 61; i++) { at = start + i * 60000; live = i < 61 && i !== 30 && i !== 31; await history.poll(); }
    const kept = parse(fs.readFileSync(path.join(dir, FILE), "utf8"));
    const l = kept.lives[0];
    if (kept.bad || kept.lives.length !== 1 || l.open || !l.endSeen || time(l.lastSeen) - time(l.startedAt) !== 3600000) return { ok: false, text: "Le faux live n'a pas été enregistré correctement : signale-le." };
  } catch (err) {
    return { ok: false, text: "Hark! n'a pas pu écrire dans son dossier de données : " + err.message };
  } finally { if (dir) try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
  const saved = "Faux live d'une heure avec une coupure : enregistré comme un seul live.";
  const id = twitch.user()?.id;
  if (!id) return { ok: false, text: saved + " Mais Twitch n'est pas connecté : tes vrais lives ne seront pas suivis." };
  try {
    const q = encodeURIComponent(id);
    if (!Array.isArray((await twitch.helix("GET", "/streams?user_id=" + q))?.data)) throw new Error("réponse inattendue");
    if (count((await twitch.helix("GET", "/channels/followers?first=1&broadcaster_id=" + q))?.total) === null) throw new Error("followers illisibles");
  } catch { return { ok: false, text: saved + " Mais Twitch ne donne pas les chiffres de ta chaîne pour l'instant." }; }
  return { ok: true, text: saved + " Twitch répond." };
}

module.exports = { createLiveHistory, rehearseHistory, mergeHistory, isIntact, FILE };
