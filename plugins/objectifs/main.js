// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Objectifs » : une liste de barres de progression (goals.json), chacune avec sa source :
//  - follows / subs : depuis le début du live (« session ») ou total de la chaîne (relu sur Twitch toutes les 2 minutes) ;
//    les subs peuvent compter en points comme Twitch (niveau 1 = 1, niveau 2 = 2, niveau 3 = 6) ;
//  - bits : depuis le début du live ;
//  - tipeee : dons reçus (plugin Tipeee), depuis le début du live, ce mois-ci, depuis une date ou au total ;
//  - twitch : l'objectif créé sur Twitch (tableau de bord › Objectifs), suivi en direct ;
//  - counter : un compteur du plugin Compteurs (total ou valeur du live) ;
//  - manual : à la main (panel, accueil).
// Paliers : une liste de seuils (avec un texte facultatif) ; à chaque seuil franchi, la barre passe au suivant,
// et « ensuite tous les N » en ajoute sans fin. Seuil franchi : célébration à l'écran et message facultatif dans le chat.
// « !objectif » donne où en sont les objectifs. Les événements de test de l'accueil s'affichent 15 secondes, sans compter.

const SOURCES = ["follows", "subs", "bits", "tipeee", "twitch", "counter", "manual"];
const MODES = { follows: ["session", "total"], subs: ["session", "total"], bits: ["session"], tipeee: ["session", "month", "since", "total"],
  counter: ["value", "session"], twitch: ["live"], manual: ["manual"] };
const TWITCH_TYPES = ["any", "follow", "subscription", "subscription_count", "new_subscription", "new_subscription_count", "new_bit", "new_cheerer"];
const TIER_POINTS = { 1000: 1, 2000: 2, 3000: 6 };
const TEST_MS = 15000;
const POLL_MS = 120000;
const LINK_MS = 2000; // Compteurs et Tipeee relus toutes les 2 secondes (seulement s'ils servent)
const MAX_GOALS = 12;

const int = (v, def, min, max) => {
  const n = Math.round(Number(v));
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : def));
};
const num = (v, def, min, max) => {
  const n = Number(v);
  return Math.min(max, Math.max(min, Number.isFinite(n) ? Math.round(n * 100) / 100 : def));
};
const str = (v, max) => String(v ?? "").trim().slice(0, max);

function sanitizeGoal(g, i) {
  g = g && typeof g === "object" ? g : {};
  const source = SOURCES.includes(g.source) ? g.source : "manual";
  const steps = (Array.isArray(g.steps) ? g.steps : []).slice(0, 20)
    .map((s) => ({ at: num(s?.at, 0, 0, 1e9), text: str(s?.text, 60) })).filter((s) => s.at > 0);
  if (!steps.length) steps.push({ at: num(g.target, 10, 1, 1e9) || 10, text: "" });
  steps.sort((a, b) => a.at - b.at);
  const unique = steps.filter((s, k) => !k || s.at !== steps[k - 1].at);
  return {
    id: String(g.id || "").replace(/[^\w-]/g, "").slice(0, 40) || "g" + Date.now().toString(36) + i,
    label: str(g.label, 60),
    icon: str(g.icon, 8),
    enabled: g.enabled !== false,
    source,
    mode: MODES[source].includes(g.mode) ? g.mode : MODES[source][0],
    since: /^\d{4}-\d{2}-\d{2}$/.test(g.since || "") ? g.since : "",
    counter: str(g.counter, 40),
    subPoints: g.subPoints === true,
    twitchType: TWITCH_TYPES.includes(g.twitchType) ? g.twitchType : "any",
    steps: unique,
    repeat: num(g.repeat, 0, 0, 1e9),
    announce: str(g.announce, 300),
    home: g.home !== false,
  };
}
const sanitizeGoals = (list) => {
  const out = (Array.isArray(list) ? list : []).slice(0, MAX_GOALS).map(sanitizeGoal);
  const seen = new Set();
  return out.filter((g) => !seen.has(g.id) && seen.add(g.id));
};

// Paliers : niveau atteint (nombre de seuils franchis) et prochain seuil.
function levels(goal, current) {
  const T = goal.steps.map((s) => s.at);
  const last = T[T.length - 1];
  let level = T.filter((t) => current >= t).length;
  if (goal.repeat > 0 && current >= last) level = T.length + Math.floor((current - last) / goal.repeat);
  const next = level < T.length ? T[level] : goal.repeat > 0 ? last + (level - T.length + 1) * goal.repeat : last;
  const textOf = (k) => (k >= 1 && k <= T.length ? goal.steps[k - 1].text : "");
  return { level, target: next, done: level >= T.length && !goal.repeat, next: level < T.length ? goal.steps[level].text : "", reached: textOf(level) };
}

// Ancien format (réglages followsEnabled…, avant la liste) : quatre objectifs aux mêmes adresses (?goal=follows…).
function migrate(old, state) {
  const o = old && typeof old === "object" ? old : {};
  const def = (k, v) => (o[k] === undefined ? v : o[k]);
  return sanitizeGoals([
    { id: "follows", icon: "💜", source: "follows", label: def("followsLabel", "Objectif followers"), enabled: def("followsEnabled", true), mode: def("followsMode", "session"), target: def("followsTarget", 100) },
    { id: "subs", icon: "⭐", source: "subs", label: def("subsLabel", "Objectif abonnés"), enabled: def("subsEnabled", true), mode: def("subsMode", "session"), target: def("subsTarget", 10) },
    { id: "bits", icon: "💎", source: "bits", label: def("bitsLabel", "Objectif bits"), enabled: def("bitsEnabled", false), target: def("bitsTarget", 1000) },
    o.customCounter
      ? { id: "custom", icon: "🎯", source: "counter", counter: o.customCounter, mode: o.customCounterValue === "session" ? "session" : "value", label: def("customLabel", "Objectif du jour"), enabled: def("customEnabled", false), target: def("customTarget", 10) }
      : { id: "custom", icon: "🎯", source: "manual", label: def("customLabel", "Objectif du jour"), enabled: def("customEnabled", false), target: def("customTarget", 10) },
  ]);
}

module.exports = {
  sanitizeGoals,
  levels,
  start(hark) {
    const S = () => hark.settings.get();
    const stored = hark.storage.read("state.json", {});
    const state = {
      session: { follows: 0, subs: 0, subPoints: 0, bits: 0, ...(stored.session || {}) },
      manual: stored.manual && typeof stored.manual === "object" ? stored.manual : {},
      reached: stored.reached && typeof stored.reached === "object" ? stored.reached : {},
      sessionStart: stored.sessionStart || new Date().toISOString(),
    };
    if (state.session.subPoints === 0 && state.session.subs) state.session.subPoints = state.session.subs;
    let goals = hark.storage.read("goals.json", null);
    if (!Array.isArray(goals)) {
      goals = migrate(hark.storage.read("settings.json", {}), stored);
      if (stored.custom != null && !("custom" in state.manual)) state.manual.custom = Number(stored.custom) || 0;
      hark.storage.write("goals.json", goals);
      hark.log("Objectifs : passage à la liste d'objectifs (" + goals.length + ").");
    } else goals = sanitizeGoals(goals);
    const totals = { follows: null, subs: null, subPoints: null };
    const test = { follows: 0, subs: 0, bits: 0, tipeee: 0, twitch: 0 };
    const testTimers = {};
    const linked = { counters: null, countersOk: true, donations: null, donationsOk: true };
    let twitchGoals = []; // objectifs actifs sur Twitch : [{ id, type, description, current, target }]
    const save = () => hark.storage.write("state.json", state);

    // --- Valeur de chaque objectif ------------------------------------------------------------------
    function sinceDate(g) {
      if (g.mode === "session") return Date.parse(state.sessionStart) || 0;
      if (g.mode === "month") { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
      if (g.mode === "since") return g.since ? Date.parse(g.since + "T00:00:00") || 0 : 0;
      return 0;
    }
    const twitchGoalOf = (g) => twitchGoals.find((t) => g.twitchType === "any" || t.type === g.twitchType) || null;

    // { current, known, missing, label?, target? } : missing = la source manque (plugin en pause…).
    function valueOf(g) {
      switch (g.source) {
        case "follows":
          return g.mode === "total" ? { current: (totals.follows ?? 0) + test.follows, known: totals.follows != null } : { current: state.session.follows + test.follows, known: true };
        case "subs": {
          const pts = g.subPoints;
          if (g.mode === "total") { const t = pts ? totals.subPoints : totals.subs; return { current: (t ?? 0) + test.subs, known: t != null }; }
          return { current: (pts ? state.session.subPoints : state.session.subs) + test.subs, known: true };
        }
        case "bits": return { current: state.session.bits + test.bits, known: true };
        case "manual": return { current: Number(state.manual[g.id]) || 0, known: true };
        case "counter": {
          const c = Array.isArray(linked.counters) ? linked.counters.find((x) => x.id === g.counter) : null;
          if (!c) return { current: 0, known: false, missing: true };
          return { current: Number(g.mode === "session" ? c.session : c.value) || 0, known: true, linkedLabel: c.label };
        }
        case "tipeee": {
          if (!Array.isArray(linked.donations)) return { current: test.tipeee, known: false, missing: !linked.donationsOk };
          const from = sinceDate(g);
          const sum = linked.donations.filter((d) => d.at >= from).reduce((s, d) => s + d.amount, 0);
          return { current: Math.round((sum + test.tipeee) * 100) / 100, known: true };
        }
        case "twitch": {
          const t = twitchGoalOf(g);
          return t ? { current: t.current + test.twitch, known: true, target: t.target, linkedLabel: t.description } : { current: 0, known: false, missing: true };
        }
      }
      return { current: 0, known: false };
    }

    function view(g) {
      const v = valueOf(g);
      const current = Math.max(0, v.current);
      // Objectif Twitch : le seuil vient de Twitch (pas de paliers).
      const lv = v.target ? { level: current >= v.target ? 1 : 0, target: v.target, done: current >= v.target, next: "", reached: "" } : levels(g, current);
      return {
        id: g.id, label: g.label || v.linkedLabel || "Objectif", icon: g.icon, enabled: g.enabled, source: g.source, mode: g.mode,
        current, target: lv.target, done: lv.done, level: lv.level, steps: g.steps.length, next: lv.next, reached: lv.reached,
        known: v.known, missing: !!v.missing, test: testActive(g), money: g.source === "tipeee",
        marks: v.target ? [] : g.steps.map((s) => ({ at: s.at, text: s.text })), // paliers, pour les repères de la barre
        restant: Math.max(0, Math.round((lv.target - current) * 100) / 100), pct: Math.min(100, Math.floor((current / lv.target) * 100)),
      };
    }
    const testActive = (g) => (test[g.source] || 0) !== 0;
    const snapshot = () => ({ goals: goals.map(view), sessionStart: state.sessionStart });

    // --- Publication, paliers franchis ---------------------------------------------------------------
    let publishTimer = null;
    function publish() {
      clearTimeout(publishTimer);
      publishTimer = setTimeout(() => {
        const snap = snapshot();
        checkReached(snap);
        hark.broadcast("goals", snap);
        const on = snap.goals.filter((g) => g.enabled);
        hark.output.write("objectifs.txt", on.map((g) => `${g.label} : ${fmt(g, g.current)} / ${fmt(g, g.target)}`).join("\n"))
          .catch((err) => hark.log("objectifs.txt :", err.message));
        homeCards(snap);
      }, 100);
    }
    const fmt = (g, n) => (g.money ? n.toLocaleString("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €" : n.toLocaleString("fr-FR"));

    const vars = (g) => ({ label: g.label, current: fmt(g, g.current), target: fmt(g, g.target), restant: fmt(g, g.restant),
      pourcent: g.pct, palier: g.next, atteint: g.reached, niveau: g.level });
    const testShown = {}; // palier déjà célébré pendant un test (une seule fois)
    function checkReached(snap) {
      let changed = false;
      for (const g of snap.goals) {
        if (!g.test) delete testShown[g.id];
        if (!g.known) continue;
        const before = state.reached[g.id];
        if (before === undefined || g.level < before) { state.reached[g.id] = g.level; changed = true; continue; }
        if (g.level === before) continue;
        if (g.test) { // test : célébration à l'écran seulement, rien d'enregistré
          if (g.level > before && testShown[g.id] !== g.level) hark.broadcast("reached", { id: g.id, text: g.reached, test: true });
          testShown[g.id] = g.level;
          continue;
        }
        state.reached[g.id] = g.level;
        changed = true;
        if (!g.enabled) continue;
        hark.log(`Objectif « ${g.label} » : palier ${g.level} atteint (${g.current})`);
        hark.broadcast("reached", { id: g.id, text: g.reached });
        const def = goals.find((x) => x.id === g.id);
        if (def?.announce) say(hark.template.fill(def.announce, vars(g)));
      }
      if (changed) save();
    }
    async function say(text) {
      if (!text) return;
      await hark.chat.send(text.slice(0, 500)).catch((err) => hark.log("Message impossible :", err.message));
    }

    // Accueil : une ligne par objectif (4 au plus), avec sa barre ; + / − pour ceux à la main.
    function homeCards(snap) {
      hark.home.set(snap.goals.filter((g) => g.enabled && goals.find((x) => x.id === g.id)?.home).slice(0, 4).map((g) => ({
        icon: g.icon || "🎯", label: g.label, value: `${fmt(g, g.current)} / ${fmt(g, g.target)}`,
        sub: g.missing ? "source indisponible" : g.done ? "atteint 🎉" : "",
        highlight: g.done,
        bars: [{ label: g.next ? "→ " + g.next : g.steps > 1 ? `palier ${Math.min(g.level + 1, g.steps)} / ${g.steps}` : "", value: g.pct }],
        buttons: g.source === "manual" ? [{ label: "−", title: "Retirer 1", action: g.id + ":-" }, { label: "+", title: "Ajouter 1", action: g.id + ":+" }] : [],
      })));
    }

    // --- Événements Twitch ------------------------------------------------------------------------------
    function add(source, n, e, points) {
      if (!n) return;
      if (e && e._test) {
        test[source] += n;
        clearTimeout(testTimers[source]);
        testTimers[source] = setTimeout(() => { test[source] = 0; publish(); }, TEST_MS);
        return publish();
      }
      state.session[source] += n;
      if (source === "subs") state.session.subPoints += points ?? n;
      if (source === "follows" && totals.follows != null) totals.follows += n;
      save();
      publish();
    }
    const pointsOf = (tier) => TIER_POINTS[String(tier)] || 1;
    hark.on("twitch:channel.follow", (e) => add("follows", 1, e));
    hark.on("twitch:channel.subscribe", (e) => {
      if (e.is_gift) return; // les subs offerts arrivent par « gift »
      add("subs", 1, e, pointsOf(e.tier));
      if (!e._test && totals.subs != null) { totals.subs++; totals.subPoints += pointsOf(e.tier); }
    });
    // Un resub ne change pas le total d'abonnés, mais compte comme un sub du live.
    hark.on("twitch:channel.subscription.message", (e) => add("subs", 1, e, pointsOf(e.tier)));
    hark.on("twitch:channel.subscription.gift", (e) => {
      const n = Math.max(1, Number(e.total) || 1);
      add("subs", n, e, n * pointsOf(e.tier));
      if (!e._test && totals.subs != null) { totals.subs += n; totals.subPoints += n * pointsOf(e.tier); }
    });
    hark.on("twitch:channel.cheer", (e) => add("bits", Math.max(0, Number(e.bits) || 0), e));
    hark.on("twitch:stream.online", (e) => { if (!e._test && S().autoReset) resetSession("début du live"); });

    // Objectifs Twitch : relus au démarrage, puis suivis par les événements.
    const fromTwitch = (t) => ({ id: t.id, type: t.type, description: str(t.description, 60), current: Number(t.current_amount) || 0, target: Math.max(1, Number(t.target_amount) || 1) });
    function twitchEvent(e, ended) {
      if (e._test) { test.twitch += 1; clearTimeout(testTimers.twitch); testTimers.twitch = setTimeout(() => { test.twitch = 0; publish(); }, TEST_MS); return publish(); }
      const t = fromTwitch(e);
      twitchGoals = twitchGoals.filter((x) => x.id !== t.id);
      if (!ended) twitchGoals.unshift(t);
      publish();
    }
    hark.on("twitch:channel.goal.begin", (e) => twitchEvent(e));
    hark.on("twitch:channel.goal.progress", (e) => twitchEvent(e));
    hark.on("twitch:channel.goal.end", (e) => twitchEvent(e, true));
    async function readTwitchGoals() {
      const b = hark.twitch.broadcaster;
      if (!b || !goals.some((g) => g.source === "twitch")) return;
      if (b.scopes && !b.scopes.includes("channel:read:goals")) return;
      try {
        twitchGoals = ((await hark.twitch.helix("GET", `/goals?broadcaster_id=${b.id}`)).data || []).map(fromTwitch);
        publish();
      } catch (err) { hark.log("Objectifs Twitch illisibles :", err.message); }
    }

    // --- Totaux de la chaîne ------------------------------------------------------------------------
    async function pollTotals() {
      const b = hark.twitch.broadcaster;
      if (!b) return;
      const want = (src) => goals.some((g) => g.enabled && g.source === src && g.mode === "total");
      try {
        if (want("follows")) {
          totals.follows = (await hark.twitch.helix("GET", `/channels/followers?broadcaster_id=${b.id}&first=1`)).total ?? totals.follows;
        }
        if (want("subs")) {
          // Le total de Twitch compte aussi le streamer lui-même (1 sub, 1 point).
          const r = await hark.twitch.helix("GET", `/subscriptions?broadcaster_id=${b.id}&first=1`);
          if (r.total != null) totals.subs = Math.max(0, r.total - 1);
          if (r.points != null) totals.subPoints = Math.max(0, r.points - 1);
        }
        publish();
      } catch (err) {
        hark.log("Totaux indisponibles :", err.message);
      }
    }
    setInterval(pollTotals, POLL_MS);
    hark.on("connected", () => { pollTotals(); readTwitchGoals(); });

    // --- Compteurs et Tipeee (plugins dont Objectifs se sert) ---------------------------------------
    let linkBusy = false;
    async function readLinked() {
      if (linkBusy) return;
      linkBusy = true;
      try {
        const used = (src) => goals.some((g) => g.enabled && g.source === src);
        const read = async (id, route) => (hark.dependencies.has(id) ? hark.dependencies.read(id, route) : null);
        let changed = false;
        if (used("counter")) {
          const list = await read("compteurs", "/counters").catch(() => null);
          const next = Array.isArray(list) ? list.map((c) => ({ id: c.id, label: c.label, value: c.value, session: c.session })) : null;
          if (JSON.stringify(next) !== JSON.stringify(linked.counters)) { linked.counters = next; changed = true; }
        }
        if (used("tipeee")) {
          const r = await read("tipeee", "/donations").catch(() => null);
          const next = Array.isArray(r?.donations) ? r.donations.map((d) => ({ at: Date.parse(d.at) || 0, amount: Number(d.amount) || 0 })) : null;
          const ok = !!next;
          if (ok !== linked.donationsOk || JSON.stringify(next) !== JSON.stringify(linked.donations)) { linked.donations = next; linked.donationsOk = ok; changed = true; }
        }
        if (changed) publish();
      } finally {
        linkBusy = false;
      }
    }
    setInterval(readLinked, LINK_MS);
    hark.on("dependencies", readLinked);

    function resetSession(why) {
      state.session = { follows: 0, subs: 0, subPoints: 0, bits: 0 };
      state.sessionStart = new Date().toISOString();
      // Les paliers des objectifs du live repartent de zéro (pas d'annonce en double au live suivant).
      for (const g of goals) if (["follows", "subs", "bits", "tipeee"].includes(g.source) && g.mode === "session") delete state.reached[g.id];
      save();
      publish();
      hark.log("Objectifs remis à zéro (" + why + ").");
    }

    // --- Chat : « !objectif » ------------------------------------------------------------------------
    const cooldownUntil = { t: 0 };
    function announceCommands() {
      const s = S();
      const cmd = str(s.command, 30).toLowerCase();
      hark.chat.commands(cmd ? [{ name: cmd.startsWith("!") ? cmd : "!" + cmd, description: "Où en sont les objectifs", permission: "everyone" }] : []);
    }
    hark.on("twitch:channel.chat.message", async (e) => {
      const s = S();
      let cmd = str(s.command, 30).toLowerCase();
      if (!cmd) return;
      if (!cmd.startsWith("!")) cmd = "!" + cmd;
      if (String(e.message?.text || "").trim().toLowerCase().split(/\s+/)[0] !== cmd) return;
      if (e._test) return hark.log(`Test de ${cmd} : rien n'est écrit dans le chat`);
      if (Date.now() < cooldownUntil.t) return;
      cooldownUntil.t = Date.now() + 10000;
      const on = snapshot().goals.filter((g) => g.enabled && g.known);
      if (!on.length) return;
      const tpl = s.commandText || "{label} : {current} / {target}";
      await say(on.map((g) => hark.template.fill(tpl, vars(g))).filter(Boolean).join(" · "));
    });
    hark.on("settings", () => { announceCommands(); publish(); });

    // --- Accueil ------------------------------------------------------------------------------------
    hark.on("home:action", (action) => {
      const [id, op] = String(action).split(":");
      const g = goals.find((x) => x.id === id && x.source === "manual");
      if (!g || (op !== "+" && op !== "-")) return;
      state.manual[id] = Math.max(0, (Number(state.manual[id]) || 0) + (op === "+" ? 1 : -1));
      save();
      publish();
    });

    // --- Pages ---------------------------------------------------------------------------------------
    hark.http.get("/goals", () => ({ json: snapshot() }));
    hark.http.get("/config", () => ({ json: goals }));
    hark.http.post("/config", (req) => {
      goals = sanitizeGoals(req.json);
      hark.storage.write("goals.json", goals);
      // Réglages changés (seuil baissé, autre source…) : on repart du palier actuel, sans célébrer.
      state.reached = {};
      baseline();
      readLinked();
      readTwitchGoals();
      pollTotals();
      publish();
      return { json: goals };
    });
    // Ajustements à la main : { goal, delta } ou { goal, set } ou { reset: true }.
    hark.http.post("/adjust", (req) => {
      const b = req.json || {};
      if (b.reset) { resetSession("à la main"); return { json: snapshot() }; }
      const g = goals.find((x) => x.id === String(b.goal || ""));
      if (!g) return { status: 400, text: "Objectif inconnu" };
      const apply = (v) => Math.max(0, "set" in b ? num(b.set, 0, 0, 1e9) : v + num(b.delta, 0, -1e9, 1e9));
      if (g.source === "manual") state.manual[g.id] = apply(Number(state.manual[g.id]) || 0);
      else if (["follows", "subs", "bits"].includes(g.source) && g.mode === "session") {
        const before = state.session[g.source];
        state.session[g.source] = apply(before);
        if (g.source === "subs") state.session.subPoints = Math.max(0, state.session.subPoints + (state.session.subs - before));
      } else {
        const where = { counter: "change le compteur (chat, accueil, onglet Compteurs)", tipeee: "il suit les dons Tipeee",
          twitch: "il suit l'objectif créé sur Twitch", follows: "en mode « total », le nombre vient de Twitch", subs: "en mode « total », le nombre vient de Twitch" };
        return { status: 409, text: "Cet objectif ne s'ajuste pas à la main : " + (where[g.source] || "") + "." };
      }
      save();
      publish();
      return { json: snapshot() };
    });
    // Listes pour le panel : compteurs (plugin Compteurs) et objectifs créés sur Twitch.
    hark.http.get("/counters", async () => {
      if (!hark.dependencies.has("compteurs")) return { json: [] };
      try {
        const list = await hark.dependencies.read("compteurs", "/counters");
        return { json: (Array.isArray(list) ? list : []).map((c) => ({ id: c.id, label: c.label, icon: c.icon || "", value: c.value, session: c.session })) };
      } catch { return { json: [] }; }
    });
    hark.http.get("/twitch", () => {
      const b = hark.twitch.broadcaster;
      return { json: { goals: twitchGoals, scope: !b ? null : !b.scopes || b.scopes.includes("channel:read:goals") } };
    });

    // Paliers déjà franchis au démarrage : pas de célébration pour eux.
    function baseline() {
      for (const g of snapshot().goals) if (g.known && !g.test && state.reached[g.id] === undefined) state.reached[g.id] = g.level;
      save();
    }
    baseline();
    announceCommands();
    publish();
    pollTotals();
    readLinked();
    readTwitchGoals();
  },
};
