// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Jeux des viewers (faux « hark », rien n'est écrit sur la vraie chaîne) : tirages, jetons, mises, jeux d'un
// viewer, duels, jeux à plusieurs, remboursements, tirage au sort, roues, récompenses, accueil.
//   node tools/test-jeux.js

const plugin = require("../plugins/jeux/main.js");
const G = require("../plugins/jeux/tirages.js");
const manifest = require("../plugins/jeux/plugin.json");
const template = require("../server/assets/core/template.js");
const { fakeExcluded, check, finish, interrupted, until } = require("./test-lib");

const FAST = { roue: 5, des: 5, duel: 5, piece: 5, slot: 5, roulette: 5, course: 5, survieStep: 2, tirage: 5, save: 5, publish: 1, refuse: 0 };
Object.assign(plugin.T, FAST);
const realInt = G.R.int;
// Hasard truqué : les valeurs données sortent d'abord, puis le vrai hasard.
const rig = (...values) => { G.R.int = (n) => (values.length ? values.shift() % n : realInt(n)); };
const fair = () => { G.R.int = realInt; };

function fakeHark({ settings = {}, files = {}, followers = [] } = {}) {
  const f = structuredClone(files), routes = {}, shared = new Set(), handlers = {}, said = [], sent = [], home = [];
  const S = { ...manifest.settings, userCooldown: 0, wheelCooldown: 0, roundCooldown: 0, ...settings };
  let commands = [];
  const hark = {
    template, log: () => {}, excluded: fakeExcluded(["Nightbot"]),
    settings: { get: () => S },
    storage: { read: (n, d = null) => (f[n] != null ? structuredClone(f[n]) : d), write: (n, v) => { f[n] = structuredClone(v); } },
    twitch: { broadcaster: { id: "1", name: "Streamer" }, helix: async (m, url) => {
      if (m !== "GET" || !url.startsWith("/channels/followers?")) throw new Error("route non permise");
      return { data: followers.includes(new URLSearchParams(url.split("?")[1]).get("user_id")) ? [{ followed_at: "2026-01-01" }] : [] };
    } },
    chat: { send: async (t) => { said.push(t); }, commands: (l) => { commands = l; } },
    home: { set: (c) => home.push(c) },
    broadcast: (e, d) => sent.push([e, structuredClone(d)]),
    http: { get: (r, fn, o) => { routes["GET " + r] = fn; if (o?.shared) shared.add(r); }, post: (r, fn, o) => { routes["POST " + r] = fn; if (o?.shared) shared.add(r); } },
    on: (e, fn) => { handlers[e] = fn; },
  };
  plugin.start(hark);
  const stop = plugin.stop.bind(plugin);
  const chat = (name, text, badges = [], extra = {}) => handlers["twitch:channel.chat.message"]({ chatter_user_id: "id-" + name.toLowerCase(), chatter_user_login: name.toLowerCase(), chatter_user_name: name, message: { text }, badges: badges.map((b) => ({ set_id: b })), ...extra });
  const post = async (r, json = {}) => routes["POST " + r]({ json });
  const state = async () => (await routes["GET /state"]({})).json;
  const tokens = async (name) => (await state()).top.find((x) => x.name === name)?.tokens;
  return { S, f, shared, handlers, said, sent, home, chat, post, state, tokens, stop, commands: () => commands,
    shows: () => sent.filter(([e]) => e === "show").map(([, d]) => d), idle: () => until(async () => !(await state()).playing, 8000) };
}
// hold vaut 2 s au moins : « Passer » évite d'attendre (le résultat compte).
const through = async (h) => { while ((await h.state()).playing) await h.post("/action", { action: "skip" }); };

(async () => {
  // --- Tirages -------------------------------------------------------------------------------------------
  check("dés lus", JSON.stringify(["", "3", "2d20", "d100", "6d6", "2d1", "abc"].map(G.parseDice)) === '[{"count":1,"sides":6},{"count":3,"sides":6},{"count":2,"sides":20},{"count":1,"sides":100},null,null,null]');
  check("tirage pondéré : une case à 0 ne sort jamais, les autres selon leur poids", (() => { const n = [0, 0, 0]; for (let i = 0; i < 20000; i++) n[G.weighted([1, 0, 3])]++; return n[1] === 0 && Math.abs(n[2] / 20000 - .75) < .03; })());
  check("machine à sous : rend toujours moins qu'elle ne prend", (() => { let t = 0; for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) for (let c = 0; c < 6; c++) { rig(a, b, c); t += G.slot().pay; } fair(); return t / 216 > .9 && t / 216 < 1; })());
  check("roulette : chaque pari rend 36/37 en moyenne", ["rouge", "noir", "pair", "impair", "1-18", "19-36", "0", "17"].every((c) => { let t = 0; for (let n = 0; n <= 36; n++) t += G.roulettePay(c, n); return t === 36; }));
  check("course : le gagnant seul arrive au bout, personne ne recule", Array.from({ length: 300 }, () => G.race(["a", "b", "c", "d"])).every((r) => r.racers.every((x, i) => (x.pts.at(-1) === 1) === (i === r.winner) && x.pts.every((p, k) => !k || p >= x.pts[k - 1]))));
  check("course : mêmes chances pour tous", (() => { const n = [0, 0, 0]; for (let i = 0; i < 6000; i++) n[G.race(["a", "b", "c"]).winner]++; return n.every((x) => x > 1800 && x < 2200); })());
  check("survie : chacun sort une fois, sauf le gagnant", [2, 5, 9, 30].every((n) => { const s = G.survival(Array.from({ length: n }, (_, i) => "j" + i)), out = s.steps.flatMap((x) => x.out); return out.length === n - 1 && new Set(out).size === n - 1 && !out.includes(s.winner) && s.steps.every((x) => !/[{}]|undefined/.test(x.text)); }));
  check("duel : jamais d'égalité", Array.from({ length: 500 }, () => G.duel()).every((d) => (G.sum(d.a) > G.sum(d.b)) === (d.winner === 0) && G.sum(d.a) !== G.sum(d.b)));

  // --- Jetons et jeux d'un viewer --------------------------------------------------------------------------
  let h = fakeHark();
  await h.chat("Luna", "salut"); await h.chat("Luna", "encore");
  check("jetons : départ + présence, une fois par 5 minutes", await h.tokens("Luna") === 110);
  await h.chat("Nightbot", "Suivez la chaîne !"); await h.chat("Nightbot", "!des");
  check("bots ignorés : ni jetons, ni jeux", await h.tokens("Nightbot") === undefined && !(await h.state()).playing);
  rig(0); await h.chat("Luna", "!pile 50"); fair();
  check("pile gagné : la mise est doublée, l'overlay reçoit le résultat", await h.tokens("Luna") === 160 && h.shows()[0].game === "piece" && h.shows()[0].side === "pile" && h.shows()[0].good);
  check("le chat n'apprend le résultat qu'à la fin de l'animation", h.said.length === 0 && await until(() => h.said[0] === "🪙 pile ! Luna gagne 100 jetons."), h.said);
  await through(h);
  rig(1); await h.chat("Luna", "!pile tout"); fair();
  check("« tout » perdu", await h.tokens("Luna") === 0);
  await through(h);
  await h.chat("Luna", "!slot");
  check("sans jetons : refusé et expliqué", /au moins 10 jetons/.test(h.said.at(-1)) && !(await h.state()).playing, h.said);
  await h.chat("Karim", "!slot -5"); await h.chat("Karim", "!slot 1e9"); await h.chat("Karim", "!slot 5"); await h.chat("Karim", "!slot 999999");
  check("mises fausses refusées", await h.tokens("Karim") === 110 && !(await h.state()).playing);
  rig(4, 4, 4); await h.chat("Karim", "!slot 10"); fair();
  check("machine à sous : trois diamants × 25", await h.tokens("Karim") === 110 + 240);
  await h.chat("Karim", "!des 2d20");
  check("une animation à la fois", h.shows().filter((s) => s.game === "des").length === 0 && (await h.state()).waiting === 1);
  await through(h);
  check("puis la suivante ; « Passer » donne quand même le résultat", h.shows().at(-1).sides === 20 && /lance 2d20/.test(h.said.at(-1)), h.said.at(-1));
  await h.chat("Karim", "!des 9d9999");
  check("dés illisibles refusés", /exemples/.test(h.said.at(-1)));
  for (let i = 0; i < 15; i++) await h.chat("V" + i, "!des");
  check("file d'animations bornée", (await h.state()).waiting === 8);
  await through(h);
  await h.chat("Modo", "!jetons @Luna +40", ["moderator"]); await h.chat("Karim", "!jetons @Karim +9999");
  check("un modo donne des jetons, un viewer non", await h.tokens("Luna") === 40 && await h.tokens("Karim") === 350, h.said);
  await h.chat("Karim", "!topjetons");
  check("classement", /^🏆 1\. Karim \(350\)/.test(h.said.at(-1)), h.said.at(-1));
  const before = h.said.length, bal = JSON.stringify((await h.state()).top);
  await h.chat("Test", "!slot 500", [], { _test: true }); await h.chat("Test", "!jetons", [], { _test: true });
  await through(h);
  check("message de test : joué à l'écran, ni chat, ni jetons, ni historique", h.shows().at(-1).test && h.said.length === before && JSON.stringify((await h.state()).top) === bal);
  h.S.slotOn = false; await h.chat("Karim", "!slot");
  check("jeu désactivé : ignoré", !(await h.state()).playing);
  await h.post("/action", { action: "close" }); await h.chat("Karim", "!des");
  check("jeux fermés : les viewers ne lancent plus rien", !(await h.state()).playing && h.f["etat.json"].open === false);
  await h.post("/action", { action: "open" });
  h.S.userCooldown = 60; await h.chat("Karim", "!des"); await through(h); await h.chat("Karim", "!des");
  check("délai par viewer", !(await h.state()).playing && /avant de rejouer/.test(h.said.at(-1)));
  h.S.userCooldown = 0;

  // --- Duel ------------------------------------------------------------------------------------------------------
  await h.chat("Karim", "!duel @Luna 100"); await h.chat("Luna", "!accepter");
  check("duel : il faut que les deux puissent payer", !(await h.state()).playing && /100 jetons/.test(h.said.at(-1)), h.said.at(-1));
  await h.chat("Karim", "!duel @Luna 30"); rig(5, 5, 0, 0); await h.chat("Luna", "!accepter"); fair();
  check("duel accepté : la mise change de poche", await h.tokens("Karim") === 380 && await h.tokens("Luna") === 10 && h.shows().at(-1).winner === 0);
  await through(h);
  await h.chat("Karim", "!duel @Karim"); await h.chat("Karim", "!duel @Inconnu");
  check("pas de duel contre soi ni contre un inconnu", !(await h.state()).playing && /pas encore vu/.test(h.said.at(-1)));
  await h.chat("Karim", "!duel luna 10"); await h.chat("Luna", "!refuser"); await h.chat("Luna", "!accepter");
  check("duel refusé : plus rien à accepter", !(await h.state()).playing && /refuse le duel/.test(h.said.at(-1)));

  // --- Jeux à plusieurs ---------------------------------------------------------------------------------------------
  await h.chat("Karim", "!miser rouge 50"); await h.chat("Luna", "!miser 10 noir"); await h.chat("Karim", "!miser violet 5");
  let s = await h.state();
  check("roulette : ouverte par un pari, dans les deux sens, mises retirées", s.lobby.count === 2 && await h.tokens("Karim") === 330 && await h.tokens("Luna") === 0, s.lobby);
  await h.post("/action", { action: "cancel" });
  check("annulation : mises rendues", await h.tokens("Karim") === 380 && await h.tokens("Luna") === 10 && h.f["manche.json"] == null);
  await h.chat("Karim", "!miser rouge 50"); await h.chat("Luna", "!miser 10 10");
  rig(17); await h.post("/action", { action: "start" }); fair();
  check("roulette : 17 noir, tout le monde perd", await h.tokens("Karim") === 330 && h.shows().at(-1).color === "noir" && !h.shows().at(-1).good);
  await through(h);
  await h.chat("Karim", "!miser rouge 50"); await h.chat("Karim", "!miser 3 10");
  rig(3); await h.post("/action", { action: "start" }); fair();
  check("roulette : 3 rouge, × 2 et × 36", await h.tokens("Karim") === 330 - 60 + 100 + 360);
  await through(h);
  check("roulette : gagnant cité une seule fois, gains réunis", /Gagné : Karim \(\+460\)$/.test(h.said.at(-1)), h.said.at(-1));
  await h.chat("Karim", "!course"); await h.chat("Karim", "!course"); await h.chat("Modo", "!course");
  check("course : celui qui ouvre est inscrit, une seule fois", (await h.state()).lobby.count === 2);
  const sum0 = (await h.tokens("Karim")) + (await h.tokens("Modo"));
  await h.post("/action", { action: "start" });
  check("course : le gagnant emporte tout, rien ne se perd", (await h.tokens("Karim")) + (await h.tokens("Modo")) === sum0 + 20);
  await through(h);
  await h.chat("Modo", "!survie"); await h.post("/action", { action: "start" });
  check("seul en piste : des robots complètent", h.shows().at(-1).names.length === 3 && h.shows().at(-1).names.some((n) => n.startsWith("🤖")));
  await through(h);
  await h.post("/launch", { game: "course" }); await h.post("/action", { action: "start" });
  check("personne : annulé, rien à l'écran", !(await h.state()).playing && !(await h.state()).lobby);
  await h.chat("Test", "!course", [], { _test: true }); await h.chat("Karim", "!course");
  check("un vrai viewer chasse les joueurs de test", (await h.state()).lobby.players.map((p) => p.name).join() === "Karim");
  const kept = await h.tokens("Karim"), files = structuredClone(h.f);
  h.stop();
  check("arrêt pendant les inscriptions : mises rendues", h.f["jetons.json"]["id-karim"].t === kept + 10);
  files["jetons.json"] ??= {}; files["jetons.json"]["id-karim"].t = kept;
  h = fakeHark({ files });
  check("plantage pendant les inscriptions : rendues au démarrage, une seule fois", await h.tokens("Karim") === kept + 10 && h.f["manche.json"] == null);
  h.S.roundWho = "mods"; await h.chat("Karim", "!course");
  check("jeux à plusieurs réservés aux modos", !(await h.state()).lobby);
  h.stop();

  // --- Tirage au sort --------------------------------------------------------------------------------------------------
  h = fakeHark({ followers: ["id-fan"] });
  check("tirage : lot obligatoire", (await h.post("/gift", {})).status === 400);
  await h.post("/gift", { title: "Une clé", who: "followers", subWeight: 3 });
  await h.chat("Fan", "!participer"); await h.chat("Fan", "!participer"); await h.chat("Passant", "!participer"); await h.chat("Abo", "!participer", ["subscriber"]); await h.chat("T", "!participer", [], { _test: true });
  await until(() => h.f["tirage.json"]?.entries.length === 2);
  check("tirage : followers et abonnés, une fois chacun, jamais de test", (await h.state()).gift.count === 2 && h.f["tirage.json"].entries.find((x) => x.name === "Abo").w === 3, h.f["tirage.json"]);
  rig(0); await h.post("/action", { action: "draw" }); fair();
  check("le nom du gagnant reste caché pendant l'animation", (await h.state()).gift.winners.length === 0 && h.shows().at(-1).user === "Fan" && !h.shows().at(-1).names.includes("Fan"));
  await through(h);
  check("inscriptions fermées, gagnant annoncé", (await h.state()).gift.open === false && (await h.state()).gift.winners[0].name === "Fan" && /Fan gagne : Une clé/.test(h.said.at(-1)));
  await h.chat("Fan", "je suis là");
  check("le gagnant a répondu", (await h.state()).gift.winners[0].seen);
  await h.post("/action", { action: "draw" }); await through(h);
  check("un autre gagnant : jamais le même", (await h.state()).gift.winners[1].name === "Abo" && (await h.post("/action", { action: "draw" })).status === 400);
  await h.post("/action", { action: "gift-end" });
  check("terminé : effacé", !(await h.state()).gift && h.f["tirage.json"] == null);

  // --- Roues ---------------------------------------------------------------------------------------------------------------
  check("roue invalide refusée", (await h.post("/wheel/save", { name: "X", segments: [{ label: "seule" }] })).status === 400);
  await h.post("/wheel/save", { name: "Gages", segments: [{ label: "Chante", weight: 1, tokens: 0 }, { label: "+200", weight: 1, tokens: 200 }] });
  const w = (await h.state()).wheels.list[1];
  rig(1, 0); await h.chat("Fan", "!roue gages"); fair();
  check("roue appelée par son nom : jetons donnés", h.shows().at(-1).title === "Gages" && h.shows().at(-1).index === 1 && await h.tokens("Fan") === 310, await h.tokens("Fan"));
  await through(h);
  await h.post("/wheel/use", { id: w.id }); await h.post("/wheel/delete", { id: "fortune" });
  check("il reste toujours une roue", (await h.state()).wheels.active === w.id && (await h.post("/wheel/delete", { id: w.id })).status === 400);
  h.S.wheelWho = "subs"; await h.chat("Fan", "!roue");
  check("roue réservée aux abonnés", !(await h.state()).playing);

  // --- Récompenses, accueil, commandes ------------------------------------------------------------------------------------------
  check("seule /play est partagée avec les autres plugins", [...h.shared].join() === "/play");
  const play = async (x) => (await h.post("/play", { user_id: "id-fan", user_name: "Fan", ...x })).json;
  check("récompense : partie offerte, même roue réservée", (await play({ game: "roue" })).ok && (await play({ game: "jetons", tokens: 25 })).ok && await h.tokens("Fan") >= 335);
  check("récompense impossible : raison donnée (remboursement)", (await play({ game: "tirage" })).reason === "aucun tirage ouvert" && !(await play({ game: "poker" })).ok);
  await through(h);
  await play({ game: "course" });
  check("récompense : course ouverte, inscription offerte", (await h.state()).lobby.players[0].bet === 0 && (await play({ game: "course" })).ok === false);
  await until(() => h.home.at(-1)?.[0].buttons[0].label === "Lancer");
  check("accueil : lancer ou annuler", h.home.at(-1)[0].buttons.map((b) => b.label).join() === "Lancer,Annuler");
  h.handlers["home:action"]("cancel");
  await until(() => h.home.at(-1)?.[0].buttons.length === 4);
  check("accueil : limites de Hark! respectées", h.home.flat().every((c) => c.label.length <= 40 && c.value.length <= 60 && c.sub.length <= 80 && c.buttons.length <= 4 && c.buttons.every((b) => b.label.length <= 12 && b.title.length <= 80)));
  check("commandes annoncées, sans doublon", h.commands().length >= 15 && new Set(h.commands().map((c) => c.name)).size === h.commands().length);
  h.S.tokens = false; await h.chat("Fan", "!pile 50");
  check("sans jetons : on joue pour le plaisir", h.shows().at(-1).bet === 0 && h.shows().at(-1).gain === 0);
  await through(h);
  check("messages par défaut sans variable oubliée", h.said.every((t) => !/[{}]|undefined|NaN/.test(t)), h.said.filter((t) => /[{}]|undefined|NaN/.test(t)));
  h.stop();
  finish();
})().catch(interrupted);
