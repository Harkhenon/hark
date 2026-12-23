// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Macros » : un déclencheur (raid, abonnement, début du live, scène affichée, bouton de l'accueil…) et des actions
// qui s'enchaînent (message, OBS, son / image / texte, attente, compteur).
// - Une même macro ne tourne jamais deux fois en même temps : les suivantes attendent leur tour (5 au plus).
// - Une scène changée par une macro n'en déclenche pas une autre : pas de boucle.
// - « Revenir après » remet l'état d'avant, sauf si le streamer a changé de scène entre-temps.
// - Événements de test (accueil, répétition générale) : à blanc, le journal dit seulement ce qui aurait été fait.
// - « Essayer » (panneau) : tout se fait, sauf les messages du chat et les compteurs.
// Journal en mémoire seulement : il contient des pseudos.

const TRIGGERS = ["manual", "follow", "sub", "resub", "gift", "bits", "raid", "live-on", "live-off", "scene"];
const STEP_TYPES = ["chat", "obs", "media", "wait", "counter"];
const OBS_ACTIONS = ["scene", "show", "hide", "mute", "unmute"];
const MAX_WAITING = 5;
const clean = (v, max) => String(v ?? "").trim().slice(0, max);
const num = (v, min, max, def = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };

function sanitizeStep(s) {
  s = s && typeof s === "object" ? s : {};
  const type = STEP_TYPES.includes(s.type) ? s.type : "chat";
  switch (type) {
    case "obs": return { type, action: OBS_ACTIONS.includes(s.action) ? s.action : "scene", target: clean(s.target, 200), scene: clean(s.scene, 200), duration: num(s.duration, 0, 3600) };
    case "media": return { type, sound: clean(s.sound, 500), image: clean(s.image, 500), text: clean(s.text, 200), seconds: num(s.seconds, 1, 60, 5) };
    case "wait": return { type, seconds: num(s.seconds, 1, 600, 5) };
    case "counter": return { type, counter: clean(s.counter, 60), delta: num(s.delta, -1000, 1000, 1) || 1 };
    default: return { type, text: clean(s.text, 500) };
  }
}

function sanitize(input) {
  const ids = new Set();
  const list = (Array.isArray(input?.list) ? input.list : []).slice(0, 100).map((m, i) => {
    m = m && typeof m === "object" ? m : {};
    const t = m.trigger && typeof m.trigger === "object" ? m.trigger : {};
    let id = String(m.id || "").replace(/[^\w-]/g, "").slice(0, 40);
    if (!id || ids.has(id)) id = "mc" + Date.now().toString(36) + i;
    ids.add(id);
    return {
      id,
      name: clean(m.name, 40),
      enabled: m.enabled === true,
      trigger: { type: TRIGGERS.includes(t.type) ? t.type : "manual", min: num(t.min, 0, 10000000), max: num(t.max, 0, 10000000), scene: clean(t.scene, 200) },
      onlyLive: m.onlyLive !== false,
      cooldown: num(m.cooldown, 0, 86400),
      home: m.home === true,
      steps: (Array.isArray(m.steps) ? m.steps : []).slice(0, 20).map(sanitizeStep),
    };
  });
  return { list };
}

// Événement Twitch -> déclencheur, nombre comparé au minimum et au maximum, et variables des messages.
const who = (e) => (e.is_anonymous ? "Un anonyme" : e.user_name || "");
const tier = (e) => ({ 1000: "1", 2000: "2", 3000: "3" })[e.tier] || "";
const EVENTS = {
  "channel.follow": (e) => ({ type: "follow", n: null, values: { user: who(e) } }),
  // Un abonnement offert arrive aussi ici, une fois par personne : seul « abonnements offerts » y répond.
  "channel.subscribe": (e) => (e.is_gift ? null : { type: "sub", n: null, values: { user: who(e), palier: tier(e) } }),
  "channel.subscription.message": (e) => ({ type: "resub", n: Number(e.cumulative_months) || 0, values: { user: who(e), palier: tier(e), message: e.message?.text || "" } }),
  "channel.subscription.gift": (e) => ({ type: "gift", n: Number(e.total) || 0, values: { user: who(e), palier: tier(e) } }),
  "channel.cheer": (e) => ({ type: "bits", n: Number(e.bits) || 0, values: { user: who(e), message: e.message || "" } }),
  "channel.raid": (e) => ({ type: "raid", n: Number(e.viewers) || 0, values: { user: e.from_broadcaster_user_name || "" } }),
  "stream.online": () => ({ type: "live-on", n: null, values: {} }),
  "stream.offline": () => ({ type: "live-off", n: null, values: {} }),
};
// Toutes les variables existent toujours : sans valeur, elles s'effacent au lieu de s'afficher telles quelles dans le chat.
const NO_VALUES = { user: "", nombre: "", palier: "", message: "" };
const REASONS = { follow: "nouveau follower", sub: "abonnement", resub: "réabonnement", gift: "abonnements offerts", bits: "bits", raid: "raid", "live-on": "début du live", "live-off": "fin du live", scene: "scène affichée" };

function matches(m, ev) {
  const t = m.trigger;
  if (!m.enabled || t.type !== ev.type) return false;
  if (t.type === "scene") return !!t.scene && t.scene === ev.scene;
  if (ev.n == null) return true;
  return ev.n >= t.min && (!t.max || ev.n <= t.max);
}

module.exports = {
  sanitize,
  start(hark) {
    const S = () => hark.settings.get();
    let macros = sanitize(hark.storage.read("macros.json", { list: [] }));
    let live = null;  // null : pas encore connu
    let scene = null; // dernière scène vue
    const journal = [];
    const lastRun = new Map(); // id -> heure du dernier déclenchement
    const chains = new Map();  // id -> { n, last } : macros en cours et en attente
    const runs = new Set();
    let seq = 0;

    const nameOf = (m) => m.name || "Macro sans nom";
    const state = () => ({ live, journal, running: [...runs].filter((r) => r.started).map((r) => r.id), waiting: [...runs].filter((r) => !r.started).length });
    function publish() {
      hark.broadcast("state", state());
      const pinned = macros.list.filter((m) => m.home);
      const active = [...runs].find((r) => r.started);
      if (!S().enabled || (!pinned.length && !active)) return hark.home.set([]);
      const buttons = pinned.slice(0, active ? 3 : 4).map((m) => ({ label: nameOf(m), title: "Lancer cette macro pour de vrai", action: "run:" + m.id }));
      if (active) buttons.unshift({ label: "Tout arrêter", title: "Arrête les macros en cours et en attente", action: "stop" });
      hark.home.set([{ icon: "⚡", label: "Macros", value: active ? "En cours" : "Prêtes", sub: active ? active.name : "Un clic lance la macro", highlight: !!active, buttons }]);
    }
    function note(m, why, status, lines) {
      const entry = { id: ++seq, at: Date.now(), name: nameOf(m), why, status, lines };
      journal.unshift(entry);
      journal.length = Math.min(journal.length, 30);
      return entry;
    }

    // --- OBS --------------------------------------------------------------------------------------
    const reverts = new Map(); // cible -> { timer, before } : état d'avant la première macro
    const expected = new Map(); // scène que le plugin est en train d'afficher -> jusqu'à quand l'ignorer
    async function setScene(name) {
      if ((await hark.obs.status()).scene !== name) expected.set(name, Date.now() + 5000);
      try { await hark.obs.setScene(name); } catch (err) { expected.delete(name); throw err; }
    }
    async function runObs(o) {
      if (!o.target) throw new Error("choisis d'abord la cible");
      let key, before, value, apply, still = async () => true;
      if (o.action === "scene") {
        key = "scene";
        value = o.target;
        before = (await hark.obs.status()).scene;
        apply = setScene;
        still = async () => (await hark.obs.status()).scene === value;
      } else if (o.action === "show" || o.action === "hide") {
        const { scene: sc, sources } = await hark.obs.sources(o.scene || undefined);
        const src = sources.find((x) => x.name === o.target);
        if (!src) throw new Error(`source « ${o.target} » introuvable dans la scène « ${sc} »`);
        key = "source:" + sc + "\n" + o.target;
        value = o.action === "show";
        before = src.visible;
        apply = (v) => hark.obs.setSourceVisible(o.target, v, sc);
      } else {
        const input = (await hark.obs.audioInputs()).inputs.find((x) => x.name === o.target);
        if (!input) throw new Error(`son « ${o.target} » introuvable dans OBS`);
        key = "son:" + o.target;
        value = o.action === "mute";
        before = input.muted;
        apply = (v) => hark.obs.setMute(o.target, v);
      }
      // Un retour était déjà prévu sur la même cible : c'est l'état d'avant la première macro qui compte.
      const old = reverts.get(key);
      if (old) { clearTimeout(old.timer); reverts.delete(key); if (o.duration > 0 && before === old.value) before = old.before; }
      await apply(value);
      if (!(o.duration > 0) || before == null || before === value) return;
      const timer = setTimeout(async () => {
        reverts.delete(key);
        try { if (await still()) await apply(before); } catch (err) { hark.log("Retour arrière OBS impossible :", err.message); }
      }, o.duration * 1000);
      reverts.set(key, { timer, before, value });
    }

    // --- Sons, images et textes -------------------------------------------------------------------
    // Ce que l'overlay montre (il les passe l'un après l'autre) : une page rechargée en plein milieu reprend au bon moment.
    let screen = [];
    function show(data, ms, max) {
      const now = Date.now();
      screen = screen.filter((x) => x.until > now).slice(-29);
      const start = Math.max(now, ...screen.map((x) => x.start + x.ms));
      const item = { ...data, showId: now.toString(36) + "-" + ++seq };
      screen.push({ item, start, ms, until: start + max });
      hark.broadcast("play", item);
    }
    const onScreen = () => screen.filter((x) => x.until > Date.now()).map((x) => ({ ...x.item, from: Math.max(0, Date.now() - x.start) }));

    // --- Actions ----------------------------------------------------------------------------------
    const fill = (text, values) => hark.template.fill(String(text || ""), values).trim().slice(0, 500);
    const OBS_WORDS = { scene: "passer sur la scène", show: "afficher", hide: "cacher", mute: "couper le son de", unmute: "rétablir le son de" };
    function describe(s, values) {
      if (s.type === "chat") return `Message : ${fill(s.text, values) || "(vide)"}`;
      if (s.type === "obs") return `OBS : ${OBS_WORDS[s.action]} « ${s.target || "?"} »${s.duration ? `, retour après ${s.duration} s` : ""}`;
      if (s.type === "media") return `À l'écran : ${[s.sound && "son", s.image && "image", fill(s.text, values)].filter(Boolean).join(", ") || "(vide)"}`;
      if (s.type === "wait") return `Attendre ${s.seconds} s`;
      return `Compteur : ${s.delta > 0 ? "+" : ""}${s.delta}`;
    }
    async function doStep(s, r) {
      if (s.type === "chat") {
        const text = fill(s.text, r.values);
        if (!text) return "rien à écrire";
        if (r.trial) return "essai, pas envoyé";
        const res = await hark.chat.send(text);
        if (res && res.sent === false) throw new Error(res.reason || "message refusé par Twitch");
      } else if (s.type === "obs") await runObs(s);
      else if (s.type === "media") {
        const text = fill(s.text, r.values);
        if (!s.sound && !s.image && !text) return "rien à montrer";
        const ms = (s.image || text ? s.seconds * 1000 : 0) + 400;
        show({ sound: s.sound, image: s.image, text, seconds: s.seconds, volume: S().volume }, ms, s.sound ? Math.max(ms, 60000) : ms);
      } else if (s.type === "wait") {
        await new Promise((ok) => { const t = setTimeout(ok, s.seconds * 1000); r.wake = () => { clearTimeout(t); ok(); }; });
      } else {
        if (!hark.dependencies.has("compteurs")) throw new Error("l'outil Compteurs est absent ou en pause");
        if (!s.counter) throw new Error("choisis d'abord le compteur");
        if (r.trial) return "essai, pas modifié";
        await hark.dependencies.call("compteurs", "/bump", { id: s.counter, delta: s.delta });
      }
      return "";
    }
    async function play(r) {
      if (r.stopped) return;
      r.started = true;
      const entry = note(r.macro, r.why + (r.trial ? " (essai)" : ""), "run", []);
      publish();
      let bad = 0;
      for (const s of r.macro.steps) {
        if (r.stopped) break;
        const line = { text: describe(s, r.values), ok: true };
        try { const more = await doStep(s, r); if (more) line.text += ` (${more})`; }
        catch (err) { bad++; line.ok = false; line.text += ` : ${err.message}`; hark.log(`« ${r.name} » — ${line.text}`); }
        entry.lines.push(line);
      }
      entry.status = r.stopped ? "stop" : bad ? "warn" : "ok";
    }
    // Lance une macro, ou la met à la suite si elle tourne déjà. Copie : la modifier ensuite ne change pas ce qui est lancé.
    function launch(macro, why, values, trial = false) {
      const m = structuredClone(macro);
      const chain = chains.get(m.id) || { n: 0, last: Promise.resolve() };
      if (chain.n > MAX_WAITING) { hark.log(`« ${nameOf(m)} » : déjà ${MAX_WAITING} en attente, ignorée.`); return false; }
      const r = { id: m.id, name: nameOf(m), macro: m, why, values: { ...NO_VALUES, scene: scene || "", ...values }, trial, stopped: false, started: false, wake: null };
      chain.n++;
      chains.set(m.id, chain);
      runs.add(r);
      chain.last = chain.last.then(() => play(r)).catch((err) => hark.log("Macro interrompue :", err.message)).then(() => {
        runs.delete(r);
        if (!--chain.n) chains.delete(m.id);
        publish();
      });
      return true;
    }
    function stopRuns(filter = () => true) {
      for (const r of runs) if (filter(r)) { r.stopped = true; r.wake?.(); }
    }

    // --- Déclencheurs -----------------------------------------------------------------------------
    function fire(ev, { dry = false } = {}) {
      if (!S().enabled) return;
      const liveEvent = ev.type === "live-on" || ev.type === "live-off";
      for (const m of macros.list) {
        if (!matches(m, ev)) continue;
        const values = { ...NO_VALUES, scene: scene || "", ...ev.values, ...(ev.n != null ? { nombre: ev.n } : {}) };
        const why = [REASONS[ev.type], ev.values?.user || ev.scene || ""].filter(Boolean).join(", ");
        if (dry) { note(m, why + " (test)", "dry", m.steps.map((s) => ({ text: describe(s, values), ok: true }))); continue; }
        if (m.onlyLive && !liveEvent && live === false) continue;
        const now = Date.now();
        if (m.cooldown && now - (lastRun.get(m.id) || 0) < m.cooldown * 1000) continue;
        if (launch(m, why, values)) lastRun.set(m.id, now);
      }
      if (dry) publish();
    }
    for (const [type, read] of Object.entries(EVENTS)) {
      hark.on("twitch:" + type, (e) => {
        const ev = read(e || {});
        if (e?._test) return ev && fire(ev, { dry: true });
        if (type === "stream.online") live = true;
        if (type === "stream.offline") {
          live = false;
          // Le live est fini : plus de message ni de changement de scène prévus pour le live.
          stopRuns((r) => r.macro.onlyLive && !["manual", "live-off"].includes(r.macro.trigger.type));
        }
        if (ev) fire(ev);
      });
    }
    hark.on("obs:scene", (name) => {
      const before = scene;
      scene = name || null;
      if (!name) return; // OBS fermé
      const ours = (expected.get(name) || 0) > Date.now();
      expected.delete(name);
      // Première scène vue (Hark! ou OBS vient de démarrer) : personne n'a changé de scène.
      if (!before || before === name || ours) return;
      fire({ type: "scene", scene: name, n: null, values: {} });
    });
    hark.on("home:action", (a) => {
      if (a === "stop") return stopRuns();
      const m = macros.list.find((x) => "run:" + x.id === a && x.home);
      if (m) launch(m, "bouton de l'accueil", {});
    });
    async function readLive() {
      const id = hark.twitch.broadcaster?.id;
      if (!id) return;
      try { const r = await hark.twitch.helix("GET", "/streams?user_id=" + id); live = !!r?.data?.length; publish(); } catch {}
    }
    hark.on("connected", readLive);
    hark.on("settings", () => { if (!S().enabled) stopRuns(); publish(); });

    // --- Routes -----------------------------------------------------------------------------------
    hark.http.get("/macros", () => ({ json: macros }));
    hark.http.post("/macros", (req) => {
      if (!Array.isArray(req.json?.list)) return { status: 400, text: "Liste de macros attendue" };
      macros = sanitize(req.json);
      hark.storage.write("macros.json", macros);
      publish();
      return { json: macros };
    });
    hark.http.get("/state", () => ({ json: state() }));
    hark.http.get("/en-cours", () => ({ json: { plays: onScreen() } })); // overlay rechargé
    hark.http.post("/stop", () => { stopRuns(); return { json: state() }; });
    // « Essayer » : ni message ni compteur. « Lancer » (real) : pour de vrai.
    const SAMPLE = { user: "Testeur", nombre: 42, palier: "1", message: "texte du viewer" };
    hark.http.post("/run", (req) => {
      const m = macros.list.find((x) => x.id === req.json?.id);
      if (!m) return { status: 404, text: "Macro introuvable (attends l'enregistrement)" };
      if (!S().enabled) return { status: 409, text: "Les macros sont coupées dans les réglages" };
      if (!m.steps.length) return { status: 400, text: "Ajoute d'abord une action" };
      const real = req.json.real === true;
      if (!launch(m, "panneau", real ? {} : SAMPLE, !real)) return { status: 409, text: "Trop de lancements en attente" };
      return { json: { ok: true } };
    });
    hark.http.get("/obs", async () => {
      let status;
      try { status = await hark.obs.status(); } catch (err) { return { json: { connected: false, error: err.message } }; }
      if (!status.connected) return { json: status };
      const scenes = (await hark.obs.scenes().catch(() => ({ scenes: [] }))).scenes;
      const sources = new Set();
      await Promise.all(scenes.map((sc) => hark.obs.sources(sc).then((r) => r.sources.forEach((x) => sources.add(x.name))).catch(() => {})));
      const inputs = (await hark.obs.audioInputs().catch(() => ({ inputs: [] }))).inputs.map((i) => i.name);
      return { json: { ...status, scenes, sources: [...sources], inputs } };
    });
    hark.http.get("/counters", async () => {
      if (!hark.dependencies.has("compteurs")) return { json: [] };
      try { return { json: (await hark.dependencies.read("compteurs", "/counters")).map((c) => ({ id: c.id, name: c.name, icon: c.icon || "" })) }; }
      catch { return { json: [] }; }
    });

    hark.obs.status().then((s) => { scene ??= s.scene || null; }).catch(() => {});
    readLive();
    publish();
  },
};
