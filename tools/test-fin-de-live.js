// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Fin de live (avec un faux « hark ») : récap (premiers arrivés, top chatteurs, récompenses, durée,
// compteurs), messages de fin et de raid lancé, scènes OBS, avatars, reprise des anciens réglages.
//   node tools/test-fin-de-live.js

const plugin = require("../plugins/fin-de-live/main.js");
const manifest = require("../plugins/fin-de-live/plugin.json");
const template = require("../server/assets/core/template.js");
const { fakeExcluded, check, finish, wait, interrupted } = require("./test-lib");

const stops = [];
function fakeHark({ settings = {}, files: init = {}, deps = {}, avatarsFail = false, excluded = [] } = {}) {
  const api = {};
  const files = structuredClone(init), routes = {}, handlers = {}, said = [], sent = [], helix = [], scenes = [], logs = [], set = [];
  const S = { ...manifest.settings, ...settings };
  const hark = {
    settings: { get: () => S, set: async (p) => { set.push(p); Object.assign(S, p); return S; } },
    storage: { read: (f, def) => (f in files ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    twitch: {
      broadcaster: { id: "100", login: "moi" },
      helix: async (m, url) => {
        helix.push(url);
        if (url.startsWith("/users")) {
          if (avatarsFail) throw new Error("hors ligne");
          return { data: [...url.matchAll(/login=(\w+)/g)].map(([, l]) => ({ login: l, profile_image_url: "https://img/" + l })) };
        }
        return { data: [] };
      },
    },
    chat: { send: async (t) => { said.push(t); } },
    dependencies: { has: (id) => id in deps, read: async (id) => deps[id] },
    obs: { pageOnAir: async () => api.onAir ?? null, setScene: async (n) => { scenes.push(n); return { scene: n }; }, scenes: async () => ({ current: "Jeu", scenes: ["Jeu", "Fin"] }) },
    template,
    excluded: fakeExcluded(excluded),
    broadcast: (ev, d) => sent.push([ev, d]),
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
    on: (ev, fn) => { handlers[ev] = fn; },
    log: (...a) => logs.push(a.join(" ")),
  };
  const started = plugin.start(hark);
  if (started?.stop) stops.push(started.stop);
  const emit = (ev, e) => handlers["twitch:" + ev](e);
  const chat = (name, text = "salut") => emit("channel.chat.message", { chatter_user_id: name, chatter_user_name: name, chatter_user_login: name.toLowerCase(), message: { text } });
  const get = async (r) => (await routes["GET " + r]({})).json;
  return Object.assign(api, { S, files, handlers, said, sent, helix, scenes, logs, set, emit, chat, get, routes });
}

(async () => {
  check("autorisations : raids lancés, avatars, OBS, musique", manifest.permissions.events.includes("channel.raid.out") && manifest.permissions.helix.includes("GET /users")
    && manifest.permissions.obs.join() === "watch,scene" && manifest.permissions.media === true);
  check("durée : minutes, puis heures", plugin.duration(0, 47 * 60000) === "47 min" && plugin.duration(0, 185 * 60000) === "3 h 05");

  // --- Récap ------------------------------------------------------------------------------------
  const poll = (question, winners, min) => ({ question, options: ["A", "B"], winners, endedAt: Date.now() - min * 60000 });
  let h = fakeHark({ deps: { sondages: [poll("Second", [0, 1], 5), poll("Sans vote", [], 8), poll("Premier", [1], 10), poll("Live d'avant", [0], 300)], compteurs: [{ name: "Morts", icon: "💀", value: 40, session: 12 }, { name: "Pompes", value: 5, session: 0 }] } });
  h.emit("stream.online", { started_at: new Date(Date.now() - 95 * 60000).toISOString() });
  for (const [who, n] of [["Jules", 1], ["Alice", 5], ["Karim", 2], ["Bob", 9]]) for (let i = 0; i < n; i++) h.chat(who);
  h.chat("100");
  h.emit("channel.channel_points_custom_reward_redemption.add", { reward: { title: "Hydrate-toi" } });
  h.emit("channel.channel_points_custom_reward_redemption.add", { reward: { title: "Hydrate-toi" } });
  h.emit("channel.channel_points_custom_reward_redemption.add", { reward: { title: "Musique" } });
  h.emit("channel.follow", { user_name: "Luna", user_login: "luna" });
  h.emit("channel.follow", { _test: true, user_name: "Test", user_login: "test" });
  let r = await h.get("/recap");
  check("premiers arrivés, dans l'ordre", r.first.join() === "Jules,Alice,Karim", r.first);
  check("top chatteurs : les 3 qui ont le plus écrit", r.top.map((x) => x.name + x.count).join() === "Bob9,Alice5,Karim2", JSON.stringify(r.top));
  check("le streamer ne compte pas parmi les chatteurs", !r.chatters.includes("100") && r.messages === 18);
  check("récompenses les plus utilisées", r.rewardsTop.map((x) => x.title + x.count).join() === "Hydrate-toi2,Musique1" && r.redemptions === 3);
  check("durée du live", r.duration === "1 h 35", r.duration);
  check("compteurs du live (plugin Compteurs), sans ceux à zéro", r.counters.length === 1 && r.counters[0].name === "Morts" && r.counters[0].value === 12, JSON.stringify(r.counters));
  check("sondages du live (plugin Sondages), dans l'ordre, sans ceux d'avant ni ceux sans vote", r.polls.map((p) => p.question + ":" + p.winner).join() === "Premier:B,Second:A / B", JSON.stringify(r.polls));
  check("événements de test ignorés", r.follows.join() === "Luna");
  check("données internes absentes du récap", r.chatCounts === undefined && r.logins === undefined);

  // --- Messages -----------------------------------------------------------------------------------
  h.S.thanksEnabled = true;
  h.S.thanksText = "Merci ! {duree} de live, {si follows}{follows} follow(s){sinon}aucun follow{fin}, top : {top}.";
  await h.emit("stream.offline", {});
  check("remerciement : moteur du cœur (durée, condition, top chatteur)", h.said.at(-1) === "Merci ! 1 h 35 de live, 1 follow(s), top : Bob.", h.said.at(-1));
  const before = h.said.length;
  await h.emit("stream.offline", { _test: true });
  check("fin du live en test : générique relancé, aucun message", h.said.length === before && h.sent.at(-1)[0] === "restart");

  await h.emit("channel.raid.out", { to_broadcaster_user_name: "Amie", viewers: 30 });
  check("raid lancé : rien dans le chat tant que l'option est coupée", h.said.length === before);
  h.S.raidOutEnabled = true;
  await h.emit("channel.raid.out", { to_broadcaster_user_name: "Amie", viewers: 30 });
  check("raid lancé : message avec {cible} et {viewers}", h.said.at(-1) === "On part en raid chez Amie avec 30 personnes 🚀 Merci pour ce live, à bientôt 💜", h.said.at(-1));
  await h.emit("channel.raid.out", { _test: true, to_broadcaster_user_name: "X", viewers: 1 });
  check("raid lancé en test : rien dans le chat", h.said.at(-1).includes("Amie"));

  // --- OBS -----------------------------------------------------------------------------------------
  h = fakeHark({ settings: { autoScene: "Fin", endScene: "Pause", endAction: "arret" } });
  h.handlers["obs:scene"]("Jeu");
  check("autre scène : rien", !h.sent.some(([ev]) => ev === "restart"));
  h.handlers["obs:scene"]("Fin");
  check("scène choisie : générique relancé", h.sent.some(([ev]) => ev === "restart"));
  const end = (json) => h.routes["POST /ended"]({ json });
  await end({ scene: "Pause", onAir: false });
  check("générique plus à l'antenne : la scène ne change pas, et le journal dit pourquoi", !h.scenes.length && h.logs.at(-1).includes("n'était plus à l'antenne"), h.logs);
  h.onAir = false;
  await end({ scene: "Pause", onAir: null });
  check("la page ne sait pas, OBS dit hors antenne : la scène ne change pas", !h.scenes.length && h.logs.at(-1).includes("n'est pas à l'antenne"), h.logs);
  for (const bad of [undefined, {}, { scene: "" }, { scene: 3, onAir: true }]) await end(bad);
  check("pas de scène choisie : rien ne change", !h.scenes.length);
  await end({ scene: "Pause", onAir: true });
  await end({ scene: "Autre", onAir: true });
  check("fin du générique : changement de scène, une seule fois", h.scenes.join() === "Pause");
  await wait(10);
  check("liste des scènes pour le panel", (await h.get("/scenes")).join() === "Jeu,Fin");
  for (const [say, onAir] of [["à l'antenne (OBS ouvert directement sur cette scène)", true], ["inconnu", null]]) {
    h = fakeHark();
    h.onAir = onAir;
    await h.routes["POST /ended"]({ json: { scene: "Fin", onAir: null } });
    check(`la page ne sait pas, OBS dit ${say} : la scène change`, h.scenes.join() === "Fin", h.logs);
  }
  h = fakeHark();
  await h.routes["POST /ended"]({ json: { scene: "Fin - Noir", onAir: null } });
  check("scène choisie dans une version seulement : prise en compte", h.scenes.join() === "Fin - Noir");

  // --- Bots et pseudos exclus ----------------------------------------------------------------------
  const excluded = [];
  h = fakeHark({ settings: { thanksEnabled: true, thanksText: "{follows}/{subs}/{bits}/{raids}/{chatters}/{messages}/{top}" }, excluded });
  h.emit("stream.online", { started_at: new Date().toISOString() });
  for (const [who, n] of [["Nightbot", 9], ["Léa", 2], ["Max", 1]]) for (let i = 0; i < n; i++) h.chat(who);
  for (const [user_name, user_login] of [["Bot Affiché", "robot_1"], ["Léa", "lea"]]) {
    h.emit("channel.follow", { user_name, user_login });
    h.emit("channel.subscribe", { user_name, user_login });
    h.emit("channel.subscription.gift", { user_name, user_login, total: 2 });
    h.emit("channel.cheer", { user_name, user_login, bits: 100 });
    h.emit("channel.raid", { from_broadcaster_user_name: user_name, from_broadcaster_user_login: user_login, viewers: 3 });
  }
  let x = await h.get("/recap");
  check("personne d'exclu : tout le monde y est", x.first[0] === "Nightbot" && x.top[0].name === "Nightbot" && x.messages === 12 && x.follows.length === 2);
  excluded.push("nightbot", "robot_1");
  h.handlers.excluded(excluded);
  x = await h.get("/recap");
  check("exclus : retirés du live déjà noté (premiers, top, chat, messages)", x.first.join() === "Léa,Max" && x.top.map((t) => t.name).join() === "Léa,Max" && x.chatters.join() === "Léa,Max" && x.chatterCount === 2 && x.messages === 3, x);
  check("exclus : aussi par identifiant (follows, subs, dons, bits, raids)", x.follows.join() === "Léa" && [x.subs, x.gifts, x.bits, x.raids].every((l) => l.map((y) => y.name).join() === "Léa"), x);
  await h.emit("stream.offline", {});
  check("exclus : absents du message de fin", h.said[0] === "1/3/100/1/2/3/Léa", h.said);
  excluded.length = 0;
  x = await h.get("/recap");
  check("liste vidée : rien n'était perdu", x.messages === 12 && x.top[0].name === "Nightbot");

  // --- Avatars -------------------------------------------------------------------------------------
  h = fakeHark();
  h.emit("channel.follow", { user_name: "Élodie", user_login: "elodie42" });
  h.emit("channel.cheer", { is_anonymous: true, bits: 10 });
  for (let i = 0; i < 150; i++) h.chat("v" + i);
  let av = await h.get("/avatars");
  check("avatars : login de l'événement (pseudo avec accent)", av["Élodie"] === "https://img/elodie42");
  check("avatars : par paquets de 100, pas d'anonyme", h.helix.filter((u) => u.startsWith("/users")).length === 2 && !("Anonyme" in av) && av.v149 === "https://img/v149");
  await h.get("/avatars");
  check("avatars : gardés, pas relus", h.helix.filter((u) => u.startsWith("/users")).length === 2);
  h = fakeHark({ avatarsFail: true });
  h.chat("Zed");
  av = await h.get("/avatars");
  check("avatars : Twitch injoignable, liste vide sans erreur", Object.keys(av).length === 0);

  // --- Anciens réglages ----------------------------------------------------------------------------
  h = fakeHark({ settings: { showChatters: false, showBits: false, loop: false } });
  await wait(20);
  const p = h.set[0] || {};
  check("reprise : sections masquées", p.sections?.find((x) => x.id === "chatters")?.show === false && p.sections.find((x) => x.id === "bits").show === false && p.sections.find((x) => x.id === "subs").show !== false);
  check("reprise : « boucle » coupée devient « s'arrêter »", p.endAction === "arret" && p.loop === true && p.showChatters === true);
  h = fakeHark();
  await wait(20);
  check("reprise : rien à reprendre, rien d'écrit", !h.set.length);

  stops.forEach((s) => s());
  finish();
})().catch(interrupted);
