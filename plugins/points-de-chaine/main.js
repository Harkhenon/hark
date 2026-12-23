// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Points de chaîne » : quand un viewer utilise une récompense, ses actions s'enchaînent (message, OBS, son /
// image, attente, compteur, vote, file d'attente, jeu). Les récompenses se créent et se règlent aussi depuis Hark! :
// coût, couleur, délai, limites, activées selon la scène ou le moment du live, en pause sur la scène « Pause ».
// Validation à la main (file « à valider ») ou automatique, remboursement si une action échoue.
// Carte « X a utilisé Y » à l'écran, et statistiques du live.
//
// Twitch ne laisse modifier, valider ou rembourser que les récompenses créées par la même application : celles créées
// depuis Hark! (bouton « Créer sur Twitch »). Il faut aussi l'autorisation « channel:manage:redemptions » (reconnexion).
// Récompense de test (bouton « Essayer », test de l'accueil) : tout se fait, sauf les messages du chat et Twitch.

const OBS_ACTIONS = ["scene", "show", "hide", "toggle", "mute", "unmute", "togglemute"];
const STEP_TYPES = ["chat", "obs", "media", "wait", "counter", "vote", "queue", "game"];
const GAMES = ["roue", "des", "slot", "course", "survie", "roulette", "tirage", "jetons"]; // plugin Jeux des viewers
const MANAGE_SCOPE = "channel:manage:redemptions";
const clean = (v, max) => String(v ?? "").trim().slice(0, max);
const key = (title) => clean(title, 45).toLowerCase();
const num = (v, min, max, def = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const COLOR_RE = /^#[0-9a-f]{6}$/i;

function sanitizeStep(s) {
  s = s && typeof s === "object" ? s : {};
  const type = STEP_TYPES.includes(s.type) ? s.type : "chat";
  switch (type) {
    case "chat": return { type, text: clean(s.text, 500) };
    case "obs": return { type, action: OBS_ACTIONS.includes(s.action) ? s.action : "scene", target: clean(s.target, 200), scene: clean(s.scene, 200), duration: num(s.duration, 0, 3600) };
    case "media": return { type, sound: clean(s.sound, 500), image: clean(s.image, 500), text: clean(s.text, 200), seconds: num(s.seconds, 1, 60, 5) };
    case "wait": return { type, seconds: num(s.seconds, 1, 600, 5) };
    case "counter": return { type, counter: clean(s.counter, 60), delta: num(s.delta, -1000, 1000, 1) || 1 };
    case "vote": return { type, choice: clean(s.choice, 60) };
    case "game": return { type, game: GAMES.includes(s.game) ? s.game : "roue", tokens: num(s.tokens, 1, 1e6, 100) };
    default: return { type };
  }
}

// Ancien format (0.7.8 et avant) : message, action OBS et son / image / texte d'une carte deviennent ses étapes.
function oldSteps(r) {
  const steps = [];
  if (clean(r.chat, 500)) steps.push({ type: "chat", text: r.chat });
  if (OBS_ACTIONS.includes(r.obs?.action) && r.obs.target) steps.push({ type: "obs", ...r.obs });
  if (r.sound || r.image || r.text) steps.push({ type: "media", sound: r.sound, image: r.image, text: r.text, seconds: r.showSeconds });
  return steps;
}

function sanitize(input) {
  const list = (Array.isArray(input?.list) ? input.list : []).slice(0, 100).map((r, i) => {
    r = r && typeof r === "object" ? r : {};
    const tw = r.tw && typeof r.tw === "object" ? r.tw : {};
    return {
      id: String(r.id || "").replace(/[^\w-]/g, "").slice(0, 40) || "rw" + Date.now().toString(36) + i,
      reward: clean(r.reward, 45),
      enabled: r.enabled !== false,
      twitchId: String(r.twitchId || "").replace(/[^\w-]/g, "").slice(0, 60),
      tw: {
        cost: num(tw.cost, 1, 10000000, 500), color: COLOR_RE.test(tw.color) ? tw.color : "#9147ff", prompt: clean(tw.prompt, 200),
        inputRequired: tw.inputRequired === true, cooldown: num(tw.cooldown, 0, 604800), maxPerStream: num(tw.maxPerStream, 0, 100000), maxPerUser: num(tw.maxPerUser, 0, 100000),
      },
      scenes: (Array.isArray(r.scenes) ? r.scenes : []).map((s) => clean(s, 200)).filter(Boolean).slice(0, 50),
      liveMinutes: num(r.liveMinutes, 0, 1440),
      mode: r.mode === "manual" ? "manual" : "auto",
      refund: r.refund === true,
      steps: (Array.isArray(r.steps) ? r.steps : oldSteps(r)).slice(0, 20).map(sanitizeStep),
    };
  });
  return { list };
}

module.exports = {
  sanitize,
  start(hark) {
    const S = () => hark.settings.get();
    let rewards = sanitize(hark.storage.read("rewards.json", { list: [] }));
    let pending = hark.storage.read("pending.json", []);
    const emptyLive = () => ({ startedAt: null, count: 0, points: 0, byReward: {} });
    let stats = { live: emptyLive(), last: null, ...hark.storage.read("stats.json", {}) };
    const save = () => hark.storage.write("rewards.json", rewards);
    const reverts = new Map(); // action OBS en cours de retour arrière -> minuterie
    const canManage = () => (hark.twitch.broadcaster?.scopes || []).includes(MANAGE_SCOPE);
    const unmanaged = new Set(); // récompenses que Twitch refuse de modifier (créées hors de Hark!)

    // --- Messages ------------------------------------------------------------------------------
    const values = (e) => ({
      user: e.user_name || "", reward: e.reward?.title || "", input: e.user_input || "", cost: e.reward?.cost ?? "",
      fois: stats.live.byReward[e.reward?.title || ""]?.count || 0,
    });
    const fill = (text, e) => hark.template.fill(String(text || ""), values(e)).trim();

    // --- Accueil et pages ----------------------------------------------------------------------
    const nf = (n) => new Intl.NumberFormat("fr-FR").format(n);
    function publish() {
      hark.storage.write("pending.json", pending);
      hark.storage.write("stats.json", stats);
      hark.broadcast("state", state());
      const first = pending[0];
      const cards = [];
      if (first) {
        cards.push({ icon: "🎁", label: "Récompenses à valider", value: String(pending.length), highlight: true,
          sub: `${first.user_name} : ${first.title}${first.input ? ` — « ${first.input.slice(0, 60)} »` : ""}`,
          buttons: [{ label: "Valider", title: "Fait les actions et valide la demande", action: "ok:" + first.rid }, { label: "Refuser", title: "Rembourse les points", action: "no:" + first.rid }] });
      }
      if (stats.live.count) {
        const top = Object.entries(stats.live.byReward).sort((a, b) => b[1].count - a[1].count).slice(0, 3);
        cards.push({ icon: "🏆", label: "Points de chaîne ce live", value: String(stats.live.count), sub: nf(stats.live.points) + " points dépensés",
          bars: top.map(([t, x]) => ({ label: t, value: Math.round((100 * x.count) / stats.live.count) })) });
      }
      hark.home.set(cards);
    }
    const state = () => ({ pending, stats, canManage: canManage() });

    // --- Actions --------------------------------------------------------------------------------
    async function runObs(step, id) {
      const o = step;
      if (!o.target) return;
      clearTimeout(reverts.get(id));
      let undo = null;
      if (o.action === "scene") {
        const before = (await hark.obs.status()).scene;
        await hark.obs.setScene(o.target);
        if (before && before !== o.target) undo = () => hark.obs.setScene(before);
      } else if (["show", "hide", "toggle"].includes(o.action)) {
        const res = await hark.obs.setSourceVisible(o.target, o.action === "toggle" ? "toggle" : o.action === "show", o.scene || undefined);
        undo = () => hark.obs.setSourceVisible(o.target, !res.visible, res.scene);
      } else {
        const res = await hark.obs.setMute(o.target, o.action === "togglemute" ? "toggle" : o.action === "mute");
        undo = () => hark.obs.setMute(o.target, !res.muted);
      }
      if (undo && o.duration > 0) {
        reverts.set(id, setTimeout(() => {
          reverts.delete(id);
          undo().catch((err) => hark.log("Retour arrière OBS impossible :", err.message));
        }, o.duration * 1000));
      }
    }
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const needDep = (id) => { if (!hark.dependencies.has(id)) throw new Error(`plugin ${id} absent ou en pause`); };

    // Enchaîne les étapes d'une carte. Renvoie false si l'une a échoué (remboursement possible).
    // Ce que l'overlay est en train de montrer, d'après les envois et leurs durées (il les passe l'un après l'autre) : une
    // page rechargée en plein milieu (changement de scène dans OBS) reprend au bon moment. Un son peut durer plus longtemps
    // que son image : gardé jusqu'à 60 s, comme dans l'overlay.
    const screen = { card: [], play: [] };
    function show(kind, data, ms, max = ms) {
      const now = Date.now();
      const list = screen[kind] = screen[kind].filter((x) => x.until > now).slice(-29);
      const start = Math.max(now, ...list.map((x) => x.start + x.ms));
      const item = { ...data, showId: kind + now.toString(36) + ++shown };
      list.push({ item, start, ms, until: start + max });
      hark.broadcast(kind, item);
    }
    let shown = 0;
    const onScreen = (kind) => screen[kind].filter((x) => x.until > Date.now()).map((x) => ({ ...x.item, from: Math.max(0, Date.now() - x.start) }));

    async function run(r, e) {
      let ok = true;
      const fail = (what, err) => { ok = false; hark.log(`« ${r.reward} » : ${what} impossible :`, err.message); };
      for (const [i, step] of r.steps.entries()) {
        try {
          if (step.type === "chat") {
            const message = fill(step.text, e);
            if (!message) continue;
            if (e._test) hark.log(`Test de « ${r.reward} » : message non envoyé : ${message}`);
            else await hark.chat.send(message.slice(0, 500));
          } else if (step.type === "obs") await runObs(step, r.id + ":" + i);
          else if (step.type === "media") {
            if (step.sound || step.image || step.text) {
              const text = fill(step.text, e);
              const ms = (step.image || text ? (Number(step.seconds) || 5) * 1000 : 0) + 400;
              show("play", { sound: step.sound, image: step.image, text, seconds: step.seconds, volume: S().volume }, ms, step.sound ? Math.max(ms, 60000) : ms);
            }
          } else if (step.type === "wait") await sleep(step.seconds * 1000);
          else if (step.type === "counter") {
            needDep("compteurs");
            if (e._test) hark.log(`Test de « ${r.reward} » : compteur ${step.counter} non modifié (${step.delta > 0 ? "+" : ""}${step.delta}).`);
            else await hark.dependencies.call("compteurs", "/bump", { id: step.counter, delta: step.delta });
          } else if (step.type === "vote") {
            needDep("sondages");
            if (e._test) { hark.log(`Test de « ${r.reward} » : vote non compté.`); continue; }
            const res = await hark.dependencies.call("sondages", "/vote", { user_id: e.user_id, choice: step.choice || e.user_input || "" });
            if (!res?.ok) throw new Error("pas de sondage en cours, ou choix inconnu");
          } else if (step.type === "queue") {
            needDep("file-attente");
            const res = await hark.dependencies.call("file-attente", "/join", { user_id: e.user_id, user_name: e.user_name, input: e.user_input || "", test: !!e._test });
            if (!res?.ok) throw new Error(res?.reason || "inscription refusée");
          } else if (step.type === "game") {
            needDep("jeux");
            const res = await hark.dependencies.call("jeux", "/play", { user_id: e.user_id, user_name: e.user_name, game: step.game, tokens: step.tokens, input: e.user_input || "", test: !!e._test });
            if (!res?.ok) throw new Error(res?.reason || "partie refusée");
          }
        } catch (err) { fail({ chat: "message", obs: "action OBS", media: "son / image", counter: "compteur", vote: "vote", queue: "file d'attente", game: "jeu" }[step.type] || step.type, err); }
      }
      return ok;
    }

    // Valide (points dépensés) ou rembourse une demande sur Twitch. Seulement les récompenses créées par Hark!.
    async function settle(rewardId, redemptionId, status) {
      const b = hark.twitch.broadcaster;
      if (!b || !rewardId || !redemptionId || unmanaged.has(rewardId) || !canManage()) return false;
      try {
        await hark.twitch.helix("PATCH", `/channel_points/custom_rewards/redemptions?broadcaster_id=${b.id}&reward_id=${rewardId}&id=${redemptionId}`, { status });
        return true;
      } catch (err) {
        if (err.status === 403) { unmanaged.add(rewardId); hark.log("Récompense créée hors de Hark! : Twitch refuse de la valider ou de la rembourser."); }
        else hark.log("Validation sur Twitch impossible :", err.message);
        return false;
      }
    }

    // --- Avatars (carte à l'écran) ---------------------------------------------------------------
    const avatars = new Map();
    async function avatar(userId) {
      if (!userId || !/^\d+$/.test(userId)) return "";
      if (avatars.has(userId)) return avatars.get(userId);
      try {
        const u = (await hark.twitch.helix("GET", "/users?id=" + userId)).data?.[0];
        avatars.set(userId, u?.profile_image_url || "");
      } catch { return ""; }
      if (avatars.size > 500) avatars.delete(avatars.keys().next().value);
      return avatars.get(userId);
    }
    async function showCard(r, e) {
      const s = S();
      if (s.cardFor === "aucune" || (s.cardFor === "configurees" && !r)) return;
      show("card", { user: e.user_name || "", avatar: await avatar(e.user_id), reward: e.reward?.title || "", cost: e.reward?.cost ?? 0,
        input: e.user_input || "", text: fill(s.cardText || "", e), color: r?.tw?.color || "" }, Math.max(2, Number(s.cardSeconds) || 6) * 1000 + 850);
    }

    // --- Utilisation d'une récompense -----------------------------------------------------------
    const findCard = (title) => rewards.list.find((x) => x.enabled && key(x.reward) === key(title));
    hark.on("twitch:channel.channel_points_custom_reward_redemption.add", async (e) => {
      if (!S().enabled) return;
      const title = e.reward?.title || "";
      // Test sans récompense configurée sous ce nom : on prend la première active, pour voir quelque chose.
      // Répétition générale : jamais une vraie carte, même si elle porte ce titre (ses actions OBS ou sa file partiraient).
      const r = e._rehearsal ? null : findCard(title) || (e._test && e.reward?.id === "test-reward" ? rewards.list.find((x) => x.enabled) : null);
      if (!e._test) {
        const x = stats.live.byReward[title] || (stats.live.byReward[title] = { count: 0, points: 0 });
        x.count++; x.points += Number(e.reward?.cost) || 0;
        stats.live.count++; stats.live.points += Number(e.reward?.cost) || 0;
        if (Object.keys(stats.live.byReward).length > 200) delete stats.live.byReward[Object.keys(stats.live.byReward)[0]];
      }
      showCard(r, e).catch(() => {});
      if (!r) return e._test ? undefined : publish(); // un test ne change rien : rien à enregistrer
      hark.log(`Récompense « ${r.reward} » par ${e.user_name}${e._test ? " (test)" : ""}`);
      if (r.mode === "manual") {
        pending.push({ rid: String(e.id || "t" + Date.now()), rewardId: e.reward?.id || "", cardId: r.id, user_id: e.user_id || "", user_name: e.user_name || "",
          input: String(e.user_input || "").slice(0, 300), title, cost: e.reward?.cost ?? 0, at: Date.now(), test: !!e._test });
        if (pending.length > 200) pending.shift();
        return publish();
      }
      publish();
      const ok = await run(r, e);
      // Demande laissée « à traiter » sur Twitch : validée, ou remboursée si une action a échoué (option de la carte).
      if (!e._test && r.refund && e.status === "unfulfilled") await settle(e.reward?.id, e.id, ok ? "FULFILLED" : "CANCELED");
    });

    async function decide(rid, accept) {
      const i = pending.findIndex((p) => p.rid === rid);
      if (i < 0) return { status: 404, text: "Demande introuvable (déjà traitée ?)" };
      const [p] = pending.splice(i, 1);
      publish();
      const r = rewards.list.find((x) => x.id === p.cardId);
      const e = { _test: p.test, id: p.rid, user_id: p.user_id, user_name: p.user_name, user_input: p.input, reward: { id: p.rewardId, title: p.title, cost: p.cost } };
      let ok = true;
      if (accept && r) ok = await run(r, e);
      const status = accept && (ok || !r?.refund) ? "FULFILLED" : "CANCELED";
      const done = p.test ? false : await settle(p.rewardId, p.rid, status);
      hark.log(`${p.title} de ${p.user_name} : ${status === "FULFILLED" ? "validée" : "refusée"}${done ? (status === "CANCELED" ? ", points remboursés" : "") : p.test ? " (test)" : ""}.`);
      return { json: { ...state(), settled: done, status } };
    }
    hark.on("home:action", (a) => {
      const [what, rid] = String(a).split(":");
      if (["ok", "no"].includes(what) && rid) decide(rid, what === "ok");
    });

    // --- Récompenses sur Twitch ------------------------------------------------------------------
    const b = () => { const x = hark.twitch.broadcaster; if (!x) throw new Error("Compte Twitch non connecté"); return x; };
    const twBody = (r) => ({
      title: r.reward, cost: r.tw.cost, background_color: r.tw.color, prompt: r.tw.prompt, is_user_input_required: r.tw.inputRequired,
      is_global_cooldown_enabled: r.tw.cooldown > 0, ...(r.tw.cooldown > 0 ? { global_cooldown_seconds: r.tw.cooldown } : {}),
      is_max_per_stream_enabled: r.tw.maxPerStream > 0, ...(r.tw.maxPerStream > 0 ? { max_per_stream: r.tw.maxPerStream } : {}),
      is_max_per_user_per_stream_enabled: r.tw.maxPerUser > 0, ...(r.tw.maxPerUser > 0 ? { max_per_user_per_stream: r.tw.maxPerUser } : {}),
      // À valider ou remboursable : la demande reste « à traiter » sur Twitch jusqu'à ce que Hark! la règle.
      should_redemptions_skip_request_queue: !(r.mode === "manual" || r.refund),
    });
    const twitchError = (err) => (err.status === 403 ? (canManage() ? "Twitch refuse : cette récompense a été créée hors de Hark! (modifie-la sur Twitch)"
      : "Autorisation manquante : reconnecte ton compte Twitch sur l'accueil de Hark!") : /affiliate|partner/i.test(err.message)
      ? "Les points de chaîne demandent d'être affilié ou partenaire Twitch." : err.message);
    const lastState = new Map(); // twitchId -> { enabled, paused } envoyé à Twitch

    async function patchReward(r, fields) {
      const res = await hark.twitch.helix("PATCH", `/channel_points/custom_rewards?broadcaster_id=${b().id}&id=${r.twitchId}`, fields);
      const x = res?.data?.[0];
      if (x) lastState.set(r.twitchId, { enabled: x.is_enabled, paused: x.is_paused });
      return x;
    }

    // --- Récompenses selon la scène et le moment du live -----------------------------------------
    let scene = null, liveStart = null, liveTimer = null, applying = Promise.resolve();
    // Une seule mise à jour à la fois (changements de scène rapprochés) : chacune part de l'état laissé par la précédente.
    const applyAvailability = () => (applying = applying.then(applyNow, applyNow));
    async function applyNow() {
      if (!canManage() || !hark.twitch.broadcaster) return;
      const pauseScene = S().pauseScene;
      for (const r of rewards.list) {
        if (!r.twitchId || unmanaged.has(r.twitchId)) continue;
        const want = {};
        if (r.scenes.length || r.liveMinutes) {
          want.enabled = r.enabled && (!r.scenes.length || r.scenes.includes(scene))
            && (!r.liveMinutes || (liveStart !== null && Date.now() < liveStart + r.liveMinutes * 60000));
        }
        if (pauseScene) want.paused = scene === pauseScene;
        const was = lastState.get(r.twitchId) || {};
        const fields = {};
        if ("enabled" in want && want.enabled !== was.enabled) fields.is_enabled = want.enabled;
        if ("paused" in want && want.paused !== was.paused) fields.is_paused = want.paused;
        if (!Object.keys(fields).length) continue;
        try { await patchReward(r, fields); hark.log(`« ${r.reward} » : ${"is_enabled" in fields ? (fields.is_enabled ? "activée" : "désactivée") : ""}${"is_paused" in fields ? (fields.is_paused ? " en pause" : " reprise") : ""}.`); }
        catch (err) { if (err.status === 403) unmanaged.add(r.twitchId); hark.log(`« ${r.reward} » : changement sur Twitch impossible :`, twitchError(err)); }
      }
    }
    function scheduleLive() {
      clearTimeout(liveTimer);
      if (liveStart === null) return;
      const ends = rewards.list.filter((r) => r.liveMinutes).map((r) => liveStart + r.liveMinutes * 60000).filter((t) => t > Date.now());
      if (ends.length) liveTimer = setTimeout(() => { applyAvailability(); scheduleLive(); }, Math.min(...ends) - Date.now() + 500);
    }
    hark.on("obs:scene", (s) => { scene = s; return applyAvailability(); });
    hark.on("twitch:stream.online", (e) => {
      if (e._test) return;
      liveStart = Date.parse(e.started_at) || Date.now();
      if (stats.live.count) stats.last = stats.live;
      stats.live = { ...emptyLive(), startedAt: new Date(liveStart).toISOString() };
      publish();
      applyAvailability();
      scheduleLive();
    });
    hark.on("twitch:stream.offline", (e) => { if (!e._test) { liveStart = null; clearTimeout(liveTimer); applyAvailability(); } });
    hark.on("connected", () => applyAvailability());
    // Au démarrage : scène affichée et live en cours.
    (async () => {
      try { scene = (await hark.obs.status()).scene || null; } catch {}
      const bc = hark.twitch.broadcaster;
      if (bc) {
        try {
          const st = (await hark.twitch.helix("GET", "/streams?user_id=" + bc.id)).data?.[0];
          if (st) liveStart = Date.parse(st.started_at) || null;
        } catch {}
      }
      await applyAvailability();
      scheduleLive();
      publish();
    })();

    // --- Routes -----------------------------------------------------------------------------------
    hark.http.get("/rewards", () => ({ json: rewards }));
    hark.http.post("/rewards", (req) => { rewards = sanitize(req.json); save(); applyAvailability(); scheduleLive(); return { json: rewards }; });
    hark.http.get("/state", () => ({ json: state() }));
    hark.http.get("/en-cours", () => ({ json: { cards: onScreen("card"), plays: onScreen("play") } })); // overlay rechargé
    hark.http.post("/pending", (req) => {
      const j = req.json || {};
      if (j.action === "clear") { pending = []; publish(); return { json: state() }; }
      return decide(String(j.rid || ""), j.action === "ok");
    });
    hark.http.post("/stats/reset", () => { stats.live = { ...emptyLive(), startedAt: new Date().toISOString() }; publish(); return { json: state() }; });

    // Récompenses de la chaîne, pour la liste du panel ; « manageable » : créée par Hark!, modifiable ici.
    hark.http.get("/twitch-rewards", async () => {
      const bc = hark.twitch.broadcaster;
      if (!bc) return { json: { rewards: [], error: "Compte Twitch non connecté" } };
      try {
        const all = (await hark.twitch.helix("GET", `/channel_points/custom_rewards?broadcaster_id=${bc.id}`)).data || [];
        let mine = new Set();
        if (canManage()) mine = new Set(((await hark.twitch.helix("GET", `/channel_points/custom_rewards?broadcaster_id=${bc.id}&only_manageable_rewards=true`).catch(() => ({}))).data || []).map((x) => x.id));
        for (const x of all) if (mine.has(x.id)) lastState.set(x.id, { enabled: x.is_enabled, paused: x.is_paused });
        return { json: { canManage: canManage(), rewards: all.map((x) => ({ id: x.id, title: x.title, cost: x.cost, enabled: x.is_enabled, paused: x.is_paused, color: x.background_color, manageable: mine.has(x.id) })) } };
      } catch (err) {
        return { json: { rewards: [], canManage: canManage(), error: twitchError(err) } };
      }
    });
    // Crée la récompense sur Twitch, ou enregistre ses réglages (titre, coût, couleur, délai, limites, texte demandé).
    hark.http.post("/twitch/save", async (req) => {
      const r = rewards.list.find((x) => x.id === req.json?.id);
      if (!r) return { status: 404, text: "Carte introuvable (attends l'enregistrement)" };
      if (!r.reward) return { status: 400, text: "Donne d'abord un titre à la récompense" };
      if (!canManage()) return { status: 403, text: "Autorisation manquante : reconnecte ton compte Twitch sur l'accueil de Hark!" };
      try {
        let x;
        if (r.twitchId) x = await patchReward(r, twBody(r));
        else {
          x = (await hark.twitch.helix("POST", `/channel_points/custom_rewards?broadcaster_id=${b().id}`, { ...twBody(r), is_enabled: r.enabled }))?.data?.[0];
          if (x) { r.twitchId = x.id; lastState.set(x.id, { enabled: x.is_enabled, paused: x.is_paused }); save(); }
        }
        hark.log(`« ${r.reward} » enregistrée sur Twitch.`);
        await applyAvailability();
        return { json: { rewards, reward: x ? { id: x.id, title: x.title, cost: x.cost, enabled: x.is_enabled, paused: x.is_paused } : null } };
      } catch (err) {
        if (err.status === 400 && /DUPLICATE|same title/i.test(err.message)) return { status: 409, text: "Une récompense porte déjà ce titre sur ta chaîne" };
        return { status: err.status === 403 ? 403 : 502, text: twitchError(err) };
      }
    });
    // Active / désactive, met en pause / reprend, ou supprime sur Twitch.
    hark.http.post("/twitch/state", async (req) => {
      const j = req.json || {};
      const r = rewards.list.find((x) => x.id === j.id);
      if (!r?.twitchId) return { status: 404, text: "Récompense pas encore créée sur Twitch" };
      try {
        if (j.remove) {
          await hark.twitch.helix("DELETE", `/channel_points/custom_rewards?broadcaster_id=${b().id}&id=${r.twitchId}`);
          lastState.delete(r.twitchId);
          r.twitchId = "";
          save();
          return { json: { rewards } };
        }
        const fields = {};
        if (typeof j.enabled === "boolean") fields.is_enabled = j.enabled;
        if (typeof j.paused === "boolean") fields.is_paused = j.paused;
        const x = await patchReward(r, fields);
        return { json: { rewards, reward: x ? { id: x.id, title: x.title, cost: x.cost, enabled: x.is_enabled, paused: x.is_paused } : null } };
      } catch (err) { return { status: err.status === 403 ? 403 : 502, text: twitchError(err) }; }
    });

    // Noms de scènes, sources et sons d'OBS ; compteurs (plugin Compteurs) : pour les listes du panel.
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
    // Bouton « Essayer » du panel : comme un test de l'accueil (pas de message dans le chat, rien sur Twitch).
    hark.http.post("/try", async (req) => {
      const r = rewards.list.find((x) => x.id === req.json?.id);
      if (!r) return { status: 404, text: "Récompense introuvable (attends l'enregistrement)" };
      const e = { _test: true, user_id: "0", user_name: "Testeur", user_input: "texte du viewer", reward: { title: r.reward, cost: r.tw.cost } };
      showCard(r, e).catch(() => {});
      if (r.mode === "manual") {
        pending.push({ rid: "t" + Date.now(), rewardId: "", cardId: r.id, user_id: "0", user_name: "Testeur", input: e.user_input, title: r.reward, cost: r.tw.cost, at: Date.now(), test: true });
        publish();
        return { json: { ok: true, pending: true } };
      }
      return { json: { ok: await run(r, e) } };
    });

    return { stop: () => { clearTimeout(liveTimer); for (const t of reverts.values()) clearTimeout(t); } };
  },
};
