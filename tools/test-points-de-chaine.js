// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Points de chaîne (avec un faux « hark » et un faux Twitch : rien n'est envoyé à la vraie chaîne) :
// reprise des anciennes cartes, chaîne d'actions, actions des autres plugins, validation à la main, remboursement,
// création et réglage des récompenses, disponibilité selon la scène et le live, statistiques, carte à l'écran.
//   node tools/test-points-de-chaine.js

const plugin = require("../plugins/points-de-chaine/main.js");
const manifest = require("../plugins/points-de-chaine/plugin.json");
const template = require("../server/assets/core/template.js");
const { check, finish, wait } = require("./test-lib");

const stops = [];
const REDEEM = "channel.channel_points_custom_reward_redemption.add";
function fakeHark({ settings = {}, files: init = {}, deps = {}, scopes = ["channel:manage:redemptions"], obsDown = false, scene = "Jeu", live = null, foreign = [] } = {}) {
  const files = structuredClone(init), routes = {}, handlers = {}, said = [], sent = [], helix = [], obs = [], logs = [], calls = [], home = [];
  const S = { ...manifest.settings, ...settings };
  // Faux Twitch : récompenses de la chaîne (celles de « foreign » sont créées hors de Hark! : non modifiables).
  const tw = new Map(foreign.map((f) => [f.id, { ...f, is_enabled: true, is_paused: false, mine: false }]));
  let next = 1;
  const hark = {
    settings: { get: () => S, set: async (p) => Object.assign(S, p) },
    storage: { read: (f, def) => (f in files ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    twitch: {
      broadcaster: { id: "100", login: "moi", scopes },
      helix: async (m, url, body) => {
        helix.push([m, url, body]);
        const q = new URLSearchParams(url.split("?")[1] || "");
        const path = url.split("?")[0];
        const deny = () => { throw Object.assign(new Error("Helix -> 403"), { status: 403 }); };
        const view = (x) => ({ id: x.id, title: x.title, cost: x.cost, is_enabled: x.is_enabled, is_paused: x.is_paused, background_color: x.background_color });
        if (path === "/users") return { data: [{ id: q.get("id"), profile_image_url: "https://img/" + q.get("id") }] };
        if (path === "/streams") return { data: live ? [{ started_at: live }] : [] };
        if (path === "/channel_points/custom_rewards") {
          if (m === "GET") return { data: [...tw.values()].filter((x) => !q.get("only_manageable_rewards") || x.mine).map(view) };
          if (m === "POST") {
            if ([...tw.values()].some((x) => x.title.toLowerCase() === body.title.toLowerCase())) throw Object.assign(new Error("Helix -> 400 : CREATE_CUSTOM_REWARD_DUPLICATE_REWARD"), { status: 400 });
            const x = { id: "tw" + next++, mine: true, is_paused: false, ...body };
            tw.set(x.id, x);
            return { data: [view(x)] };
          }
          const x = tw.get(q.get("id"));
          if (!x) throw Object.assign(new Error("Helix -> 404"), { status: 404 });
          if (!x.mine) deny();
          if (m === "PATCH") { Object.assign(x, body); return { data: [view(x)] }; }
          if (m === "DELETE") { tw.delete(x.id); return null; }
        }
        if (path === "/channel_points/custom_rewards/redemptions") {
          if (!tw.get(q.get("reward_id"))?.mine) deny();
          return { data: [{ id: q.get("id"), status: body.status }] };
        }
        throw new Error("route inattendue " + url);
      },
    },
    chat: { send: async (t) => { said.push(t); } },
    dependencies: {
      has: (id) => id in deps,
      read: async (id, route) => deps[id][route],
      call: async (id, route, body) => { calls.push([id, route, body]); return deps[id][route](body); },
    },
    obs: {
      status: async () => (obsDown ? { connected: false } : { connected: true, control: true, scene }),
      setScene: async (n) => { if (obsDown) throw new Error("OBS n'est pas connecté"); obs.push("scene:" + n); return { scene: n }; },
      setSourceVisible: async (n, v) => { if (obsDown) throw new Error("OBS n'est pas connecté"); obs.push("source:" + n + "=" + v); return { visible: v === "toggle" ? true : v, scene: "Jeu" }; },
      setMute: async (n, v) => { obs.push("mute:" + n + "=" + v); return { muted: !!v }; },
      scenes: async () => ({ scenes: ["Jeu", "Pause"] }),
      sources: async () => ({ sources: [] }),
      audioInputs: async () => ({ inputs: [] }),
    },
    template,
    home: { set: (c) => home.push(c) },
    broadcast: (ev, d) => sent.push([ev, d]),
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
    on: (ev, fn) => { handlers[ev] = fn; },
    log: (...a) => logs.push(a.join(" ")),
  };
  const started = plugin.start(hark);
  if (started?.stop) stops.push(started.stop);
  const emit = (ev, e) => handlers["twitch:" + ev](e);
  const get = async (r) => (await routes["GET " + r]({ query: {} })).json;
  const post = async (r, json) => routes["POST " + r]({ json });
  const redeem = (title, extra = {}) => emit(REDEEM, { id: "r" + Math.random().toString(36).slice(2, 8), user_id: "42", user_name: "Mira", user_input: "", status: "unfulfilled", reward: { id: extra.rewardId || "", title, cost: 300 }, ...extra });
  return { S, files, handlers, said, sent, helix, obs, logs, calls, home, tw, emit, get, post, redeem, setScene: (s) => { scene = s; return handlers["obs:scene"](s); } };
}
const card = (over) => ({ id: "c1", reward: "Hydrate-toi", enabled: true, tw: { cost: 300 }, steps: [], ...over });

(async () => {
  // --- Manifeste et reprise ----------------------------------------------------------------------
  check("autorisations : créer / régler / rembourser, live, avatars, scène OBS suivie",
    ["POST /channel_points/custom_rewards", "PATCH /channel_points/custom_rewards", "DELETE /channel_points/custom_rewards", "PATCH /channel_points/custom_rewards/redemptions", "GET /users", "GET /streams"].every((x) => manifest.permissions.helix.includes(x))
    && manifest.permissions.events.includes("stream.online") && manifest.permissions.obs.includes("watch"));
  check("dépendances facultatives : compteurs, sondages, file d'attente, jeux", manifest.dependencies.map((d) => d.plugin).join() === "compteurs,sondages,file-attente,jeux" && manifest.dependencies.every((d) => !d.required));
  const old = plugin.sanitize({ list: [{ id: "a", reward: "Son", chat: "Merci {user}", obs: { action: "scene", target: "Cam", duration: 10 }, sound: "/media/x.mp3", text: "Yo", showSeconds: 7 }] }).list[0];
  check("anciennes cartes : message, OBS et son deviennent des actions", old.steps.map((s) => s.type).join() === "chat,obs,media" && old.steps[1].duration === 10 && old.steps[2].seconds === 7 && old.mode === "auto", JSON.stringify(old.steps));
  const bad = plugin.sanitize({ list: [{ reward: "x".repeat(99), tw: { cost: -5, color: "red" }, steps: [{ type: "rm -rf" }, { type: "wait", seconds: 99999 }] }] }).list[0];
  check("réglages nettoyés (titre, coût, couleur, type d'action, attente)", bad.reward.length === 45 && bad.tw.cost === 1 && bad.tw.color === "#9147ff" && bad.steps[0].type === "chat" && bad.steps[1].seconds === 600);

  // --- Chaîne d'actions ----------------------------------------------------------------------------
  let h = fakeHark({ files: { "rewards.json": { list: [card({ steps: [
    { type: "chat", text: "Merci {user}{si input} : « {input} »{fin} ({fois}e fois)" },
    { type: "media", sound: "/media/eau.mp3", text: "{user} boit !", seconds: 3 },
    { type: "obs", action: "scene", target: "Cam", duration: 0 },
    { type: "wait", seconds: 1 },
    { type: "obs", action: "show", target: "Verre", duration: 0 },
  ] })] } } });
  const t0 = Date.now();
  await h.redeem("HYDRATE-TOI", { user_input: "à la tienne" });
  check("actions dans l'ordre, avec l'attente", h.obs.join() === "scene:Cam,source:Verre=true" && Date.now() - t0 >= 950, h.obs.join());
  check("message : variables et conditions du cœur, {fois}", h.said[0] === "Merci Mira : « à la tienne » (1e fois)", h.said[0]);
  check("son / texte envoyé à l'overlay", h.sent.some(([ev, d]) => ev === "play" && d.sound === "/media/eau.mp3" && d.text === "Mira boit !"));
  const c = h.sent.find(([ev]) => ev === "card")?.[1];
  check("carte à l'écran : avatar, titre, coût, texte saisi", c && c.avatar === "https://img/42" && c.reward === "HYDRATE-TOI" && c.cost === 300 && c.input === "à la tienne" && c.text === "Mira a utilisé HYDRATE-TOI", JSON.stringify(c));
  await h.redeem("Inconnue");
  check("récompense sans carte : pas de carte à l'écran par défaut", h.sent.filter(([ev]) => ev === "card").length === 1);
  h.S.cardFor = "toutes";
  await h.redeem("Inconnue");
  check("« toutes les récompenses » : carte aussi pour les autres", h.sent.filter(([ev]) => ev === "card").length === 2);
  // Overlay rechargé en plein milieu : la carte en cours, puis celle qui attend son tour ; plus rien une fois finies.
  const real = Date.now;
  Date.now = () => real() + 1000;
  const cur = (await h.get("/en-cours")).cards;
  Date.now = () => real() + 7500;
  const later = (await h.get("/en-cours")).cards;
  Date.now = () => real() + 60000;
  const none = (await h.get("/en-cours")).cards;
  Date.now = real;
  check("overlay rechargé : carte en cours (temps écoulé), l'autre attend", cur.length === 2 && cur[0].from >= 1000 && cur[0].from < 3000 && cur[1].from === 0 && cur[0].showId !== cur[1].showId, JSON.stringify(cur));
  check("overlay rechargé plus tard : seulement ce qui est encore à l'écran", later.length === 1 && later[0].showId === cur[1].showId && none.length === 0, JSON.stringify(later));
  let st = await h.get("/state");
  check("statistiques du live : utilisations, points, par récompense", st.stats.live.count === 3 && st.stats.live.points === 900 && st.stats.live.byReward["HYDRATE-TOI"].count === 1 && st.stats.live.byReward.Inconnue.count === 2, JSON.stringify(st.stats.live));
  check("accueil : carte des points de chaîne du live", h.home.at(-1).some((x) => x.label === "Points de chaîne ce live" && x.value === "3"));
  await h.emit(REDEEM, { _test: true, user_id: "0", user_name: "Test", reward: { id: "test-reward", title: "Test", cost: 1 } });
  check("test de l'accueil : première carte jouée, pas de message ni de stats", h.said.length === 1 && (await h.get("/state")).stats.live.count === 3 && h.logs.some((l) => l.includes("message non envoyé")));
  const before = [h.obs.length, h.said.length, h.calls.length, h.helix.length];
  delete h.files["pending.json"]; delete h.files["stats.json"];
  await h.emit(REDEEM, { _test: true, _rehearsal: true, user_id: "0", user_name: "Ruby", reward: { id: "test-repetition", title: "Hydrate-toi", cost: 1 } });
  check("répétition générale : jamais les actions d'une vraie carte, même au titre identique", [h.obs, h.said, h.calls, h.helix].every((x, i) => x.length === before[i]) && !("pending.json" in h.files) && !("stats.json" in h.files));
  h.emit("stream.online", { started_at: new Date().toISOString() });
  st = await h.get("/state");
  check("nouveau live : stats remises à zéro, l'ancien live gardé", st.stats.live.count === 0 && st.stats.last.count === 3);

  // --- Actions des autres plugins ----------------------------------------------------------------
  const votes = [], joined = [], played = [];
  h = fakeHark({ deps: {
    compteurs: { "/counters": [{ id: "morts", name: "Morts" }], "/bump": (b) => ({ ok: b }) },
    sondages: { "/vote": (b) => { votes.push(b); return { ok: b.choice !== "9" }; } },
    "file-attente": { "/join": (b) => { joined.push(b); return { ok: true }; } },
    jeux: { "/play": (b) => { played.push(b); return { ok: true }; } },
  }, files: { "rewards.json": { list: [card({ steps: [{ type: "counter", counter: "morts", delta: 2 }, { type: "vote", choice: "" }, { type: "queue" }, { type: "game", game: "jetons", tokens: 50 }, { type: "game", game: "poker" }] })] } } });
  await h.redeem("Hydrate-toi", { user_input: "2" });
  check("compteur + 2 (Compteurs)", h.calls.some(([id, r, b]) => id === "compteurs" && r === "/bump" && b.id === "morts" && b.delta === 2));
  check("vote avec le texte du viewer (Sondages)", votes[0]?.user_id === "42" && votes[0].choice === "2");
  check("rejoindre la file (File d'attente)", joined[0]?.user_name === "Mira" && joined[0].input === "2" && joined[0].test === false);
  check("jouer à un jeu (Jeux des viewers), jeu inconnu = roue", played.length === 2 && played[0].user_id === "42" && played[0].game === "jetons" && played[0].tokens === 50 && played[0].test === false && played[1].game === "roue");
  check("liste des compteurs pour le panel", (await h.get("/counters"))[0].id === "morts");
  h.calls.length = 0;
  await h.post("/try", { id: "c1" });
  check("« Essayer » : compteur et vote non touchés, file en test", !h.calls.some(([id]) => id === "compteurs" || id === "sondages") && h.calls.some(([id, , b]) => id === "file-attente" && b.test === true));
  h = fakeHark({ files: { "rewards.json": { list: [card({ steps: [{ type: "counter", counter: "morts" }, { type: "chat", text: "ok" }] })] } } });
  await h.redeem("Hydrate-toi");
  check("plugin absent : action ignorée, la suite continue", h.said[0] === "ok" && h.logs.some((l) => l.includes("compteur impossible") && l.includes("compteurs absent")));

  // --- Validation, remboursement --------------------------------------------------------------------
  h = fakeHark({ obsDown: true, files: { "rewards.json": { list: [card({ twitchId: "tw1", refund: true, steps: [{ type: "obs", action: "scene", target: "Cam" }] })] } } });
  h.tw.set("tw1", { id: "tw1", title: "Hydrate-toi", cost: 300, mine: true, is_enabled: true, is_paused: false });
  await h.redeem("Hydrate-toi", { id: "rd1", rewardId: "tw1" });
  let patch = h.helix.find(([m, u]) => m === "PATCH" && u.includes("/redemptions"));
  check("OBS pas connecté : demande remboursée", patch && patch[1].includes("id=rd1") && patch[2].status === "CANCELED", JSON.stringify(patch));
  h = fakeHark({ files: { "rewards.json": { list: [card({ twitchId: "tw1", refund: true, steps: [{ type: "obs", action: "scene", target: "Cam" }] })] } } });
  h.tw.set("tw1", { id: "tw1", title: "Hydrate-toi", cost: 300, mine: true, is_enabled: true, is_paused: false });
  await h.redeem("Hydrate-toi", { id: "rd2", rewardId: "tw1" });
  patch = h.helix.find(([m, u]) => m === "PATCH" && u.includes("/redemptions"));
  check("action réussie : demande validée", patch?.[2].status === "FULFILLED");

  h = fakeHark({ files: { "rewards.json": { list: [card({ twitchId: "tw1", mode: "manual", steps: [{ type: "chat", text: "Validé pour {user}" }] })] } } });
  h.tw.set("tw1", { id: "tw1", title: "Hydrate-toi", cost: 300, mine: true, is_enabled: true, is_paused: false });
  await h.redeem("Hydrate-toi", { id: "rd3", rewardId: "tw1", user_input: "svp" });
  await h.redeem("Hydrate-toi", { id: "rd4", rewardId: "tw1", user_name: "Bob" });
  st = await h.get("/state");
  check("validation à la main : rien ne se passe, demandes en attente", h.said.length === 0 && st.pending.map((p) => p.rid).join() === "rd3,rd4" && st.pending[0].input === "svp");
  const hc = h.home.at(-1)[0];
  check("accueil : demande à valider avec ses boutons", hc.label === "Récompenses à valider" && hc.value === "2" && hc.buttons[0].action === "ok:rd3");
  await h.handlers["home:action"]("ok:rd3");
  await wait(20);
  check("valider depuis l'accueil : actions faites, validée sur Twitch", h.said[0] === "Validé pour Mira" && h.helix.some(([m, u, b]) => m === "PATCH" && u.includes("id=rd3") && b.status === "FULFILLED"));
  const res = await h.post("/pending", { rid: "rd4", action: "no" });
  check("refuser : points remboursés, pas d'action", res.json.status === "CANCELED" && res.json.settled === true && h.said.length === 1 && res.json.pending.length === 0);
  check("demande déjà traitée : 404", (await h.post("/pending", { rid: "rd4", action: "ok" })).status === 404);

  // Récompense créée sur Twitch (pas par Hark!) : Twitch refuse, Hark! ne réessaie plus.
  h = fakeHark({ foreign: [{ id: "f1", title: "Hydrate-toi", cost: 100 }], files: { "rewards.json": { list: [card({ refund: true })] } } });
  await h.redeem("Hydrate-toi", { id: "rd5", rewardId: "f1" });
  await h.redeem("Hydrate-toi", { id: "rd6", rewardId: "f1" });
  check("récompense créée hors de Hark! : un seul essai de validation, puis plus rien", h.helix.filter(([m, u]) => m === "PATCH" && u.includes("/redemptions")).length === 1 && h.logs.some((l) => l.includes("créée hors de Hark!")));
  h = fakeHark({ scopes: [], files: { "rewards.json": { list: [card({ refund: true, twitchId: "tw1" })] } } });
  await h.redeem("Hydrate-toi", { id: "rd7", rewardId: "tw1" });
  check("sans l'autorisation channel:manage:redemptions : rien n'est tenté", !h.helix.some(([m]) => m === "PATCH"));
  check("sans l'autorisation : création refusée avec un message clair", /reconnecte/.test((await h.post("/twitch/save", { id: "c1" })).text));

  // --- Créer et régler les récompenses -----------------------------------------------------------------
  h = fakeHark({ foreign: [{ id: "f1", title: "Ancienne", cost: 100 }], files: { "rewards.json": { list: [card({ tw: { cost: 750, color: "#ff0000", cooldown: 60, maxPerUser: 2, inputRequired: true, prompt: "Bois" }, mode: "manual" })] } } });
  let r = await h.post("/twitch/save", { id: "c1" });
  const created = h.helix.find(([m]) => m === "POST")?.[2];
  check("création : titre, coût, couleur, délai, limite par viewer, texte demandé", created && created.title === "Hydrate-toi" && created.cost === 750 && created.background_color === "#ff0000"
    && created.is_global_cooldown_enabled && created.global_cooldown_seconds === 60 && created.max_per_user_per_stream === 2 && !created.is_max_per_stream_enabled && created.is_user_input_required && created.prompt === "Bois", JSON.stringify(created));
  check("à valider à la main : la demande reste « à traiter » sur Twitch", created.should_redemptions_skip_request_queue === false);
  check("identifiant Twitch gardé dans la carte", r.json.rewards.list[0].twitchId === "tw1" && h.files["rewards.json"].list[0].twitchId === "tw1");
  await h.post("/rewards", { list: [{ ...h.files["rewards.json"].list[0], tw: { ...h.files["rewards.json"].list[0].tw, cost: 900 } }] });
  await h.post("/twitch/save", { id: "c1" });
  check("modification : même récompense, nouveau coût", h.tw.get("tw1").cost === 900 && h.helix.filter(([m]) => m === "POST").length === 1);
  r = await h.post("/twitch/state", { id: "c1", paused: true });
  check("pause en un clic", h.tw.get("tw1").is_paused === true && r.json.reward.paused === true);
  await h.post("/twitch/state", { id: "c1", enabled: false });
  check("désactiver en un clic", h.tw.get("tw1").is_enabled === false);
  let list = await h.get("/twitch-rewards");
  check("liste : celles créées par Hark! sont modifiables, pas les autres", list.canManage && list.rewards.find((x) => x.id === "tw1").manageable && !list.rewards.find((x) => x.id === "f1").manageable);
  await h.post("/rewards", { list: [...h.files["rewards.json"].list, card({ id: "c2", reward: "ancienne" })] });
  r = await h.post("/twitch/save", { id: "c2" });
  check("titre déjà pris sur la chaîne : message clair", r.status === 409 && /déjà ce titre/.test(r.text));
  await h.post("/twitch/state", { id: "c1", remove: true });
  check("supprimer de Twitch", !h.tw.has("tw1") && h.files["rewards.json"].list[0].twitchId === "");

  // --- Disponibilité selon la scène et le live ---------------------------------------------------------
  h = fakeHark({ scene: "Jeu", settings: { pauseScene: "Pause" }, files: { "rewards.json": { list: [
    card({ id: "a", reward: "Cam", twitchId: "tw1", scenes: ["Jeu"] }),
    card({ id: "b", reward: "Début", twitchId: "tw2", liveMinutes: 1 }),
    card({ id: "c", reward: "Libre", twitchId: "tw3" }),
  ] } } });
  for (const [id, title] of [["tw1", "Cam"], ["tw2", "Début"], ["tw3", "Libre"]]) h.tw.set(id, { id, title, cost: 1, mine: true, is_enabled: true, is_paused: false });
  await wait(30);
  check("hors live : la récompense « N premières minutes » est désactivée", h.tw.get("tw2").is_enabled === false && h.tw.get("tw1").is_enabled === true);
  await h.setScene("Discussion");
  check("autre scène : récompense liée à « Jeu » désactivée", h.tw.get("tw1").is_enabled === false && h.tw.get("tw3").is_enabled === true);
  await h.setScene("Pause");
  check("scène « Pause » : toutes en pause", ["tw1", "tw2", "tw3"].every((id) => h.tw.get(id).is_paused));
  await h.setScene("Jeu");
  check("retour sur « Jeu » : reprise et réactivée", ["tw1", "tw2", "tw3"].every((id) => !h.tw.get(id).is_paused) && h.tw.get("tw1").is_enabled);
  const n = h.helix.filter(([m]) => m === "PATCH").length;
  await h.setScene("Jeu");
  check("rien ne change : aucun appel à Twitch", h.helix.filter(([m]) => m === "PATCH").length === n);
  await h.emit("stream.online", { started_at: new Date().toISOString() });
  await wait(20);
  check("début du live : « N premières minutes » activée", h.tw.get("tw2").is_enabled === true);
  await h.emit("stream.online", { started_at: new Date(Date.now() - 2 * 60000).toISOString() });
  await wait(20);
  check("après N minutes : de nouveau désactivée", h.tw.get("tw2").is_enabled === false);

  // --- Pages ---------------------------------------------------------------------------------------------
  const fs = require("fs");
  const panel = fs.readFileSync(require.resolve("../plugins/points-de-chaine/public/panel.js"), "utf8");
  const icons = fs.readFileSync(require.resolve("../server/assets/core/icons.css"), "utf8");
  const used = [...panel.matchAll(/"data-icon": (?:[^"]*\? )?"([\w-]+)"(?: : "([\w-]+)")?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean);
  check("icônes du panel présentes dans le cœur", used.length > 5 && used.every((i) => icons.includes(`"${i}"`)), used.filter((i) => !icons.includes(`"${i}"`)).join());

  stops.forEach((s) => s());
  finish();
})();
