// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Objectifs » : barres de progression pour les followers, les abonnés, les bits et un objectif libre.
//  - mode « session » : ce qui arrive depuis le début du live (remis à zéro au lancement du live, ou à la main) ;
//  - mode « total » (followers, abonnés) : le total de la chaîne, relu sur Twitch toutes les 2 minutes.
// Les bits comptent toujours sur la session ; l'objectif libre avance à la main depuis le panel, ou suit un compteur
// du plugin Compteurs (son total ou sa valeur du live), relu toutes les 2 secondes.
// Les événements de test de l'accueil s'affichent 15 secondes, sans être enregistrés.

const GOALS = ["follows", "subs", "bits", "custom"];
const TEST_MS = 15000;
const POLL_MS = 120000;
const COUNTER_MS = 2000;

module.exports = {
  start(hark) {
    const S = () => hark.settings.get();
    const stored = hark.storage.read("state.json", {});
    const state = {
      session: { follows: 0, subs: 0, bits: 0, ...(stored.session || {}) },
      custom: Number(stored.custom) || 0,
      sessionStart: stored.sessionStart || new Date().toISOString(),
    };
    const totals = { follows: null, subs: null };
    const test = { follows: 0, subs: 0, bits: 0, custom: 0 };
    const testTimers = {};
    const save = () => hark.storage.write("state.json", state);

    // Objectif libre relié à un compteur : sa valeur vient de Compteurs (null tant qu'elle n'est pas lue).
    const linked = () => !!S().customCounter;
    let counter = { value: null, label: "", missing: false };
    const modeOf = (g) => (g === "follows" || g === "subs" ? S()[g + "Mode"] : g === "custom" ? (linked() ? "compteur" : "manuel") : "session");

    function current(g) {
      const base = g === "custom" ? (linked() ? counter.value ?? 0 : state.custom)
        : modeOf(g) === "total" ? (totals[g] ?? 0)
          : state.session[g];
      return Math.max(0, base + test[g]);
    }

    function snapshot() {
      const s = S();
      return {
        goals: GOALS.map((g) => ({
          id: g,
          enabled: !!s[g + "Enabled"],
          label: s[g + "Label"],
          target: Math.max(1, Number(s[g + "Target"]) || 1),
          current: current(g),
          mode: modeOf(g),
          test: test[g] !== 0,
          totalKnown: modeOf(g) !== "total" || totals[g] != null,
          ...(g === "custom" && linked() ? { counter: { id: S().customCounter, label: counter.label, missing: counter.missing, known: counter.value != null } } : {}),
        })),
        sessionStart: state.sessionStart,
      };
    }

    let publishTimer = null;
    function publish() {
      clearTimeout(publishTimer);
      publishTimer = setTimeout(() => {
        const snap = snapshot();
        hark.broadcast("goals", snap);
        const on = snap.goals.filter((g) => g.enabled);
        hark.output.write("objectifs.txt", on.map((g) => `${g.label} : ${g.current} / ${g.target}`).join("\n"))
          .catch((err) => hark.log("objectifs.txt :", err.message));
      }, 100);
    }

    function add(g, n, e) {
      if (!n) return;
      if (e && e._test) {
        test[g] += n;
        clearTimeout(testTimers[g]);
        testTimers[g] = setTimeout(() => { test[g] = 0; publish(); }, TEST_MS);
        return publish();
      }
      state.session[g] += n;
      if (g !== "bits" && totals[g] != null) totals[g] += n;
      save();
      publish();
    }

    function resetSession(why) {
      state.session = { follows: 0, subs: 0, bits: 0 };
      state.sessionStart = new Date().toISOString();
      save();
      publish();
      hark.log("Objectifs remis à zéro (" + why + ").");
    }

    // --- Totaux de la chaîne ---------------------------------------------------------------
    async function pollTotals() {
      const b = hark.twitch.broadcaster;
      if (!b) return;
      const s = S();
      try {
        if (s.followsEnabled && s.followsMode === "total") {
          totals.follows = (await hark.twitch.helix("GET", `/channels/followers?broadcaster_id=${b.id}&first=1`)).total ?? totals.follows;
        }
        if (s.subsEnabled && s.subsMode === "total") {
          // Le total de Twitch compte aussi le streamer lui-même.
          const t = (await hark.twitch.helix("GET", `/subscriptions?broadcaster_id=${b.id}&first=1`)).total;
          if (t != null) totals.subs = Math.max(0, t - 1);
        }
        publish();
      } catch (err) {
        hark.log("Totaux indisponibles :", err.message);
      }
    }
    setInterval(pollTotals, POLL_MS);
    hark.on("connected", pollTotals);

    // --- Compteur suivi par l'objectif libre ----------------------------------------------------------
    let counterBusy = false;
    async function readCounter() {
      const s = S();
      if (!s.customCounter || !s.customEnabled || counterBusy) return;
      counterBusy = true;
      try {
        const list = hark.dependencies.has("compteurs") ? await hark.dependencies.read("compteurs", "/counters") : null;
        const c = Array.isArray(list) ? list.find((x) => x.id === s.customCounter) : null;
        const next = c ? { value: Math.max(0, Number(s.customCounterValue === "session" ? c.session : c.value) || 0), label: c.label, missing: false }
          : { value: counter.value, label: counter.label, missing: true };
        if (next.value !== counter.value || next.missing !== counter.missing || next.label !== counter.label) { counter = next; publish(); }
      } catch (err) {
        if (!counter.missing) { counter = { ...counter, missing: true }; publish(); hark.log("Compteur illisible :", err.message); }
      } finally {
        counterBusy = false;
      }
    }
    setInterval(readCounter, COUNTER_MS);
    hark.on("dependencies", readCounter);

    // --- Événements Twitch --------------------------------------------------------------------
    hark.on("twitch:channel.follow", (e) => add("follows", 1, e));
    hark.on("twitch:channel.subscribe", (e) => { if (!e.is_gift) add("subs", 1, e); }); // les subs offerts arrivent par « gift »
    hark.on("twitch:channel.subscription.message", (e) => {
      // Un resub ne change pas le total d'abonnés, mais compte comme un sub du live.
      if (e._test) return add("subs", 1, e);
      state.session.subs++;
      save();
      publish();
    });
    hark.on("twitch:channel.subscription.gift", (e) => add("subs", Math.max(1, Number(e.total) || 1), e));
    hark.on("twitch:channel.cheer", (e) => add("bits", Math.max(0, Number(e.bits) || 0), e));
    hark.on("twitch:stream.online", (e) => { if (!e._test && S().autoReset) resetSession("début du live"); });
    hark.on("settings", () => { counter = { value: null, label: "", missing: false }; pollTotals(); readCounter(); publish(); });

    // --- Pages ----------------------------------------------------------------------------------
    hark.http.get("/goals", () => ({ json: snapshot() }));
    // Compteurs proposés dans le panel (vide si le plugin Compteurs manque ou est en pause).
    hark.http.get("/counters", async () => {
      if (!hark.dependencies.has("compteurs")) return { json: [] };
      try {
        const list = await hark.dependencies.read("compteurs", "/counters");
        return { json: (Array.isArray(list) ? list : []).map((c) => ({ id: c.id, label: c.label, icon: c.icon || "", value: c.value, session: c.session })) };
      } catch { return { json: [] }; }
    });
    // Ajustements à la main depuis le panel : { goal, delta } ou { goal, set } ou { reset: true }.
    hark.http.post("/adjust", (req) => {
      const b = req.json || {};
      if (b.reset) { resetSession("à la main"); return { json: snapshot() }; }
      const g = String(b.goal || "");
      if (!GOALS.includes(g)) return { status: 400, text: "Objectif inconnu" };
      if (g === "custom" && linked()) {
        return { status: 409, text: "Cet objectif suit un compteur : change le compteur (chat, accueil, onglet Compteurs)." };
      } else if (g === "custom") {
        state.custom = "set" in b ? Math.max(0, Math.round(Number(b.set) || 0)) : Math.max(0, state.custom + Math.round(Number(b.delta) || 0));
      } else if (modeOf(g) === "total") {
        return { status: 409, text: "En mode « total », le nombre vient de Twitch : passe en mode « session » pour l'ajuster." };
      } else {
        state.session[g] = "set" in b ? Math.max(0, Math.round(Number(b.set) || 0)) : Math.max(0, state.session[g] + Math.round(Number(b.delta) || 0));
      }
      save();
      publish();
      return { json: snapshot() };
    });

    publish();
    pollTotals();
    readCounter();
  },
};
