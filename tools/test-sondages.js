// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Sondages (avec un faux « hark » et un faux Twitch : aucun sondage ni prédiction n'est lancé sur la vraie
// chaîne) : votes du chat, poids des abonnés, prolonger, relancer, sondages préparés, sondages Twitch, prédictions, historique.
//   node tools/test-sondages.js

const plugin = require("../plugins/sondages/main.js");
const manifest = require("../plugins/sondages/plugin.json");
const { fakeExcluded, check, finish, wait } = require("./test-lib");

Object.assign(plugin.T, { late: 20, retry: 40, giveUp: 100, notice: 60 });
const ALL = ["channel:manage:polls", "channel:manage:predictions"];
const stops = [];
const iso = (ms) => new Date(ms).toISOString();

function fakeHark({ settings = {}, files: init = {}, scopes = ALL, fail = {}, remote = {} } = {}) {
  const files = structuredClone(init), routes = {}, shared = new Set(), handlers = {}, said = [], sent = [], helix = [], home = [];
  const S = { ...manifest.settings, ...settings };
  let n = 0;
  const hark = {
    settings: { get: () => S },
    storage: { read: (f, def) => (f in files && files[f] != null ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    twitch: {
      broadcaster: { id: "100", login: "moi", scopes },
      helix: async (m, url, body) => {
        helix.push([m, url, body]);
        const path = url.split("?")[0];
        if (!manifest.permissions.helix.includes(m + " " + path)) throw new Error("route non permise " + m + " " + path);
        if (fail[m]) throw Object.assign(new Error("Helix -> " + fail[m]), { status: fail[m] });
        if (m === "GET") { const x = remote[new URLSearchParams(url.split("?")[1]).get("id")]; return { data: x ? [x] : [] }; }
        if (m === "POST" && path === "/polls") return { data: [{ id: "p" + ++n, title: body.title, choices: body.choices.map((c, i) => ({ id: "c" + i, title: c.title, votes: 0 })), status: "ACTIVE", duration: body.duration, started_at: iso(Date.now()),
          channel_points_voting_enabled: !!body.channel_points_voting_enabled, channel_points_per_vote: body.channel_points_per_vote || 0 }] };
        if (m === "POST") return { data: [{ id: "r" + ++n, title: body.title, outcomes: body.outcomes.map((c, i) => ({ id: "o" + i, title: c.title, users: 0, channel_points: 0 })), status: "ACTIVE", prediction_window: body.prediction_window, created_at: iso(Date.now()) }] };
        return { data: [] }; // PATCH
      },
    },
    chat: { send: async (t) => { said.push(t); }, commands: () => {} },
    home: { set: (c) => home.push(c) },
    broadcast: (ev, d) => sent.push([ev, structuredClone(d)]),
    http: { get: (r, fn, o) => { routes["GET " + r] = fn; if (o?.shared) shared.add("GET " + r); }, post: (r, fn, o) => { routes["POST " + r] = fn; if (o?.shared) shared.add("POST " + r); } },
    on: (ev, fn) => { handlers[ev] = fn; },
    log: () => {},
    excluded: fakeExcluded(["Nightbot"]),
  };
  stops.push(plugin.start(hark).stop);
  const emit = (ev, e) => handlers["twitch:" + ev](e);
  const chat = (text, id = "9", badges = [], extra = {}) => emit("channel.chat.message", { chatter_user_id: id, message: { text }, badges: badges.map((b) => ({ set_id: b })), ...extra });
  const get = async (r) => (await routes["GET " + r]({ query: {} })).json;
  const post = async (r, json) => routes["POST " + r]({ json });
  const card = (label) => home.at(-1).find((c) => c.label.startsWith(label));
  const act = (a) => handlers["home:action"](a);
  const patches = () => helix.filter(([m]) => m === "PATCH").map(([, , b]) => b);
  return { S, files, shared, handlers, said, sent, helix, home, emit, chat, get, post, card, act, patches };
}

(async () => {
  // --- Sondage du chat ------------------------------------------------------------------------------------
  let h = fakeHark();
  let r = await h.post("/start", { question: "On joue à quoi ?", options: ["Course", "Plateforme"], seconds: 60 });
  check("sondage du chat lancé et annoncé", r.json.poll.kind === "chat" && h.said[0] === "📊 On joue à quoi ? → !vote 1 : Course · !vote 2 : Plateforme", h.said[0]);
  h.chat("!vote 1", "1"); h.chat("!vote plateforme", "2"); h.chat("!vote 2", "3"); h.chat("!vote 2", "1"); h.chat("!vote 9", "4");
  let v = (await h.get("/poll")).poll;
  check("votes : numéro ou texte, un par viewer, changement d'avis", v.counts.join() === "0,3", v.counts);
  h.chat("!vote 1", "77", [], { chatter_user_login: "nightbot", chatter_user_name: "Nightbot" });
  check("vote d'un bot ou pseudo exclu : pas compté", (await h.get("/poll")).poll.counts.join() === "0,3");
  check("vote d'un autre plugin (Points de chaîne)", h.shared.has("POST /vote") && (await h.post("/vote", { user_id: "8", choice: "1" })).json.ok && !(await h.post("/vote", { user_id: "8", choice: "x" })).json.ok);
  check("accueil : Arrêter et +1 min", h.card("Sondage en cours").buttons.map((b) => b.action).join() === "stop,more");
  const before = v.endsAt;
  await h.act("more");
  check("prolonger d'une minute", (await h.get("/poll")).poll.endsAt === before + 60000);
  await h.act("stop");
  check("arrêter depuis l'accueil : résultat dans le chat", h.said.at(-1) === "📊 Résultat : Plateforme (3 votes sur 4)", h.said.at(-1));
  let hist = await h.get("/history");
  check("historique partagé avec Fin de live", h.shared.has("GET /history") && hist.length === 1 && hist[0].winners.join() === "1" && hist[0].counts.join() === "1,3" && hist[0].endedAt > 0);
  await h.act("again");
  v = (await h.get("/poll")).poll;
  check("relancer le dernier : mêmes choix et même durée, votes à zéro", !v.ended && v.total === 0 && v.options.join() === "Course,Plateforme" && v.endsAt - v.startedAt === 60000, JSON.stringify(v));
  r = await h.post("/start", { question: "Q", options: ["seul"] });
  check("un seul choix : refusé", r.status === 400 && /au moins 2/.test(r.text));

  h = fakeHark({ files: { "poll.json": { question: "Ancien", options: ["A", "B"], votes: { 1: 0 }, startedAt: Date.now(), endsAt: null, ended: false } } });
  h.chat("!vote 2", "2");
  check("sondage d'une ancienne version repris", (await h.get("/poll")).poll.counts.join() === "1,1");
  check("sans durée : pas de bouton +1 min", h.card("Sondage en cours").buttons.length === 1 && (await h.post("/extend")).status === 400);

  h = fakeHark({ settings: { subWeight: 2, announce: false } });
  h.chat("!sondage Pizza ? | Oui | Non", "m", ["moderator"]);
  h.chat("!vote 1", "1", ["subscriber"]); h.chat("!vote 2", "2"); h.chat("!vote 1", "3", ["founder"]);
  v = (await h.get("/poll")).poll;
  check("vote pondéré : un abonné compte double", v.counts.join() === "4,1", v.counts);
  await h.post("/vote", { user_id: "1", choice: "2" });
  check("poids gardé pour un vote par récompense", (await h.get("/poll")).poll.counts.join() === "2,3");
  h.chat("!sondage stop", "v");
  check("!sondage d'un viewer : ignoré", !(await h.get("/poll")).poll.ended);
  h.chat("!sondage stop", "m", ["moderator"]);
  check("!sondage stop d'un modo", (await h.get("/poll")).poll.ended);

  h = fakeHark();
  h.chat("!sondage Test ? | A | B", "t", [], { _test: true });
  h.chat("!sondage stop", "t", [], { _test: true });
  check("sondage de test : rien dans le chat ni dans l'historique", !h.said.length && !(await h.get("/history")).length);
  await h.post("/start", { question: "Court", options: ["A", "B"], seconds: 1 });
  await wait(1100);
  check("fin automatique à la durée choisie", (await h.get("/poll")).poll.ended && /aucun vote/.test(h.said.at(-1)));

  // --- Sondages préparés ----------------------------------------------------------------------------------------
  h = fakeHark();
  await h.post("/prepared/save", { question: "Quel boss ensuite ?", options: ["Dragon", "Golem"], seconds: 120, home: true });
  await h.post("/prepared/save", { question: "Caché", options: ["A", "B"], home: false });
  let list = (await h.get("/state")).prepared;
  check("préparés : enregistrés, boutons de l'accueil pour ceux cochés", list.length === 2 && h.card("Sondages préparés").buttons.length === 1 && h.card("Sondages préparés").buttons[0].label.length <= 12);
  await h.post("/prepared/save", { ...list[1], question: "Renommé" });
  check("préparé modifié sans doublon", (await h.get("/state")).prepared.map((x) => x.question).join() === "Quel boss ensuite ?,Renommé");
  await h.act("go:" + list[0].id);
  v = (await h.get("/poll")).poll;
  check("lancé en un clic depuis l'accueil", v.question === "Quel boss ensuite ?" && v.endsAt - v.startedAt === 120000 && !h.card("Sondages préparés"));
  await h.post("/prepared/delete", { id: list[0].id });
  check("préparé supprimé", (await h.get("/state")).prepared.length === 1);
  r = await h.post("/prepared/save", { kind: "twitch", question: "x".repeat(61), options: ["A", "B"] });
  check("limites de Twitch vérifiées dès la préparation", r.status === 400 && /60 caractères/.test(r.text));

  // --- Sondage Twitch ----------------------------------------------------------------------------------------------
  h = fakeHark();
  r = await h.post("/start", { kind: "twitch", question: "Quelle map ?", options: ["Nord", "Sud"], seconds: 5, points: 100 });
  const body = h.helix[0][2];
  check("sondage Twitch : demande correcte (durée d'au moins 15 s, points de chaîne)", body.broadcaster_id === "100" && body.duration === 15 && body.channel_points_per_vote === 100 && body.choices[1].title === "Sud", JSON.stringify(body));
  check("sondage Twitch : affiché, sans annonce dans le chat", r.json.poll.kind === "twitch" && r.json.poll.pointsPerVote === 100 && !h.said.length);
  const ev = (votes, extra = {}) => ({ id: "p1", title: "Quelle map ?", choices: votes.map((x, i) => ({ id: "c" + i, title: ["Nord", "Sud"][i], votes: x })), started_at: iso(Date.now()), ends_at: iso(Date.now() + 15000), ...extra });
  h.emit("channel.poll.begin", ev([0, 0]));
  h.emit("channel.poll.progress", ev([5, 2])); h.emit("channel.poll.progress", ev([4, 2]));
  check("votes suivis en direct, un événement en retard ne fait rien reculer", (await h.get("/poll")).poll.counts.join() === "5,2");
  check("!vote ne compte pas dans un sondage Twitch", !(await h.post("/vote", { user_id: "1", choice: "1" })).json.ok && h.card("Sondage en cours").buttons.map((b) => b.action).join() === "stop");
  check("sondage du chat refusé pendant un sondage Twitch", (await h.post("/start", { question: "Q", options: ["A", "B"] })).status === 400);
  await h.post("/stop");
  h.emit("channel.poll.end", ev([5, 2], { status: "terminated" })); h.emit("channel.poll.end", ev([5, 2], { status: "archived" }));
  hist = await h.get("/history");
  check("arrêté sur Twitch ; une seule ligne d'historique, rien dans le chat", h.patches()[0].status === "TERMINATED" && hist.length === 1 && hist[0].kind === "twitch" && hist[0].winners.join() === "0" && !h.said.length);
  h.chat("!sondage Chat ? | A | B", "m", ["moderator"]);
  h.emit("channel.poll.begin", { ...ev([0, 0]), id: "autre", started_at: iso(Date.now() + 5) });
  check("sondage lancé directement sur Twitch : suivi aussi", (await h.get("/poll")).poll.kind === "twitch" && (await h.get("/history")).length === 2);

  const old = { kind: "twitch", id: "z", question: "Q", options: ["A", "B"], counts: [1, 0], seconds: 15, startedAt: Date.now() - 20000, endsAt: Date.now() - 5000, ended: false };
  h = fakeHark({ files: { "poll.json": old }, remote: { z: { id: "z", title: "Q", status: "COMPLETED", choices: [{ title: "A", votes: 3 }, { title: "B", votes: 9 }], started_at: iso(old.startedAt) } } });
  await wait(20);
  v = (await h.get("/poll")).poll;
  check("Hark! relancé après la fin : résultat relu sur Twitch", v.ended && v.counts.join() === "3,9" && v.winners.join() === "1", JSON.stringify(v));
  h = fakeHark({ scopes: [] });
  r = await h.post("/start", { kind: "twitch", question: "Q", options: ["A", "B"] });
  check("autorisation manquante : message clair, rien n'est tenté", r.status === 400 && /reconnecte/.test(r.text) && !h.helix.length);
  h = fakeHark({ fail: { POST: 403 } });
  r = await h.post("/start", { kind: "prediction", question: "Q", options: ["A", "B"] });
  check("chaîne ni affiliée ni partenaire : message clair", r.status === 400 && /affiliées/.test(r.text));

  // --- Prédictions -------------------------------------------------------------------------------------------------------
  h = fakeHark();
  r = await h.post("/start", { kind: "prediction", question: "Je gagne ?", options: ["Oui", "Non"], seconds: 60 });
  const out = (u, p) => ({ outcomes: [{ id: "o0", title: "Oui", users: u[0], channel_points: p[0] }, { id: "o1", title: "Non", users: u[1], channel_points: p[1] }] });
  const pe = (u, p, extra = {}) => ({ id: "r1", title: "Je gagne ?", ...out(u, p), started_at: iso(Date.now()), ...extra });
  h.emit("channel.prediction.progress", pe([3, 1], [500, 1500]));
  let p = (await h.get("/poll")).prediction;
  check("prédiction lancée, mises suivies", h.helix[0][1] === "/predictions" && h.helix[0][2].prediction_window === 60 && p.voters === 4 && p.total === 2000 && !p.locked);
  check("accueil : Verrouiller / Annuler", h.card("Prédiction").buttons.map((b) => b.action).join() === "pred-lock,pred?cancel");
  check("deux prédictions à la fois : refusé", (await h.post("/start", { kind: "prediction", question: "Q", options: ["A", "B"] })).status === 400);
  await h.act("pred-lock");
  h.emit("channel.prediction.progress", pe([4, 1], [600, 1500]));
  p = (await h.get("/poll")).prediction;
  check("verrouillée ; une mise en retard ne rouvre pas", p.locked && p.total === 2100 && h.patches()[0].status === "LOCKED");
  await h.act("pred!win:1");
  check("accueil : pas de gagnant sans confirmation", h.patches().length === 1);
  await h.act("pred?win:1");
  check("accueil : confirmation demandée", h.card("Prédiction").sub === "Gagnant : Non ? (définitif)" && h.card("Prédiction").buttons[0].action === "pred!win:1");
  await h.act("pred-back");
  check("accueil : retour", h.card("Prédiction").buttons.length === 3 && h.patches().length === 1);
  await h.act("pred?win:1"); await h.act("pred!win:1");
  h.emit("channel.prediction.end", pe([4, 1], [600, 1500], { status: "resolved", winning_outcome_id: "o1" }));
  p = (await h.get("/poll")).prediction;
  hist = await h.get("/history");
  check("gagnant envoyé à Twitch, résultat gardé une fois", h.patches()[1].winning_outcome_id === "o1" && h.patches()[1].status === "RESOLVED" && p.winners.join() === "1" && hist.length === 1 && hist[0].voters === 5, JSON.stringify(hist));
  h.emit("channel.prediction.begin", pe([0, 0], [0, 0], { id: "r9", started_at: iso(Date.now() + 5), locks_at: iso(Date.now() + 60000) }));
  check("panel resté sur une ancienne prédiction : refusé", (await h.post("/prediction/resolve", { id: "r1", winner: 0 })).status === 400);
  await h.post("/prediction/cancel", { id: "r9" });
  hist = await h.get("/history");
  check("annulée : points rendus, pas de gagnant", h.patches().at(-1).status === "CANCELED" && hist[0].canceled && !hist[0].winners.length);
  h = fakeHark({ fail: { PATCH: 500 } });
  await h.post("/start", { kind: "prediction", question: "Q", options: ["A", "B"] });
  await h.act("pred-lock");
  check("erreur d'un bouton de l'accueil : affichée", h.home.at(-1).some((c) => c.icon === "⚠️" && /ne répond pas/.test(c.sub)));
  await wait(90);
  check("… puis effacée", !h.home.at(-1).some((c) => c.icon === "⚠️"));

  // --- Pages ------------------------------------------------------------------------------------------------------------------
  const fs = require("fs"), path = require("path");
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const icons = read("server/assets/core/icons.css"), panel = read("plugins/sondages/public/panel.js"), page = read("plugins/sondages/public/panel.html");
  const used = [...page.matchAll(/data-icon="([\w-]+)"/g)].map((m) => m[1]);
  check("icônes du panel présentes dans le cœur", used.length >= 2 && used.every((i) => icons.includes(`"${i}"`)), used.join());
  const keys = [...panel.matchAll(/\{ key: "(\w+)"/g)].map((m) => m[1]);
  check("chaque réglage a son champ, et l'inverse", keys.slice().sort().join() === Object.keys(manifest.settings).sort().join(), keys.join());

  stops.forEach((x) => x());
  finish();
})();
