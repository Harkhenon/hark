// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Commandes : moteur des réponses (variables, conditions {si}…{sinon si}…{sinon}…{fin}),
// file d'envoi anti-spam, rotation des messages auto, scène OBS et statistiques (avec un faux « hark » : rien n'est envoyé).
//   node tools/test-commandes.js

const plugin = require("../plugins/commandes/main.js");
const template = require("../server/assets/core/template.js"); // moteur du cœur (hark.template)
const { check, finish, wait, interrupted } = require("./test-lib");

const V = { user: "Bob", count: "12", role: "modo", 1: "pile", 2: "", musique: "", game: "Elden Ring", viewers: "8", live: "oui" };
function run(text, values = V) {
  const { nodes, errors } = template.parse(text);
  const out = template.render(nodes, (name, arg) => {
    if (name === "compteur") return arg === "morts" ? "3" : "";
    if (arg !== null) return undefined;
    return name in values ? values[name] : undefined;
  });
  return { out, errors };
}
const is = (name, text, expected, values) => { const r = run(text, values); check(name, r.out === expected && !r.errors.length, r); };

is("variables simples", "Salut {user}, {1} !", "Salut Bob, pile !");
is("variable inconnue gardée telle quelle", "{inconnue} {pas une variable}", "{inconnue} {pas une variable}");
is("condition vraie / fausse", "{si count > 10}A{sinon}B{fin}{si viewers > 10}C{sinon}D{fin}", "AD");
is("comparaison de nombres, pas de texte", "{si viewers < 10}moins{fin}", "moins");
is("égalité sans majuscules, guillemets", '{si game = "elden ring"}ok{fin}{si role = MODO}ok{fin}', "okok");
is("différent, contient", "{si role != vip}a{fin}{si game contient ring}b{fin}", "ab");
is("variable vide ou 0 : fausse ; non", "{si musique}x{sinon}vide{fin} {si non musique}silence{fin}", "vide silence");
is("mots après la commande : mot1, mot2", "{si mot1 = pile}gagné{fin}{si mot2}?{sinon}!{fin}", "gagné!");
is("sinon si", "{si role = vip}V{sinon si role = modo}M{sinon}X{fin}", "M");
is("et / ou (« et » d'abord)", "{si role = vip ou role = modo et count >= 12}oui{fin}{si role = vip et count > 0 ou live}2{fin}", "oui2");
is("imbriquées", "{si live}{si viewers > 5}beaucoup{sinon}peu{fin} en live{sinon}hors ligne{fin}", "beaucoup en live");
is("variable avec argument dans une condition", "{si compteur:morts >= 3}aïe{fin} {compteur:morts}", "aïe 3");
is("sans {sinon}, condition fausse : rien", "a{si musique}b{fin}c", "ac");
check("{si} sans {fin} : signalé", run("{si count}x").errors.join() === "{si} sans {fin}");
check("{fin} ou {sinon} sans {si} : signalés, gardés tels quels", run("x{fin}{sinon}").errors.length === 2 && run("x{fin}").out === "x{fin}");
check("{si} sans condition : signalé", /sans condition/.test(run("{si }x{fin}").errors.join()));
const used = template.vars(template.parse("{si compteur:morts > 2 et musique}{user}{fin}{viewers}").nodes).map((v) => v.name + (v.arg ? ":" + v.arg : "")).sort().join();
check("variables citées, conditions comprises (pour ne lire que ce qui sert)", used === "compteur:morts,musique,user,viewers", used);
check("fill : objet de valeurs, {random:…}, inconnue gardée", template.fill("{si value >= 10}Déjà {value}{sinon}n°{value}{fin}  {random:4-4} {x}", { value: 12 }) === "Déjà 12 4 {x}");
const ck = template.check("{si a}{b}{zz}{random:1-2}{1}", ["a", "b"]);
check("check : erreurs et variables inconnues pour un champ", ck.errors.join() === "{si} sans {fin}" && ck.unknown.join() === "{zz}", ck);

// --- Plugin démarré avec un faux hark ---------------------------------------------------------
function fakeHark(stored) {
  const files = { "commands.json": stored }, routes = {}, handlers = {}, sent = [];
  const hark = {
    template,
    storage: { read: (f, def) => (f in files ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    chat: { commands: () => {}, allCommands: async () => [], send: async (text) => { sent.push({ text, at: Date.now() }); return { sent: true }; } },
    twitch: { broadcaster: { id: "1", login: "streamer" }, helix: async () => ({ data: [] }) },
    dependencies: { has: (id) => id === "tipeee", read: async (id, route) => (id === "tipeee" && route === "/donations" ? { vars: { live: "12,50", dernier: "Léa (5 €)" } } : null) },
    obs: { status: async () => ({ connected: true, scene: "Pause" }) },
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
    on: (ev, fn) => { handlers[ev] = fn; },
    log: () => {},
  };
  plugin.start(hark);
  const call = async (key, json) => (await routes[key]({ json, query: {} })).json;
  const chat = (text, user = "viewer" + Math.random().toString(36).slice(2, 6)) => handlers["twitch:channel.chat.message"]({
    message: { text }, chatter_user_name: user, chatter_user_login: user, chatter_user_id: user, badges: [],
  });
  return { sent, call, chat, files };
}

(async () => {
  const cmd = (id, response, extra = {}) => ({ id, name: "!" + id, aliases: "", response, permission: "everyone", cooldown: 0, userCooldown: 0, enabled: true, ...extra });
  const h = fakeHark({
    enabled: true, sendGap: 0.3, rateMax: 3, queueMax: 2, timersEnabled: true, timersMode: "rotation", rotationInterval: 15,
    list: [cmd("a", "réponse a"), cmd("b", "réponse b", { cooldown: 60 }),
      cmd("t", "{tipeee}|{tipeee:live}|{tipeee:Dernier}|{tipeee:rien}|{si tipeee:live >= 10}ok{fin}")],
    timers: [
      { id: "t1", message: "un", interval: 15, minLines: 0, enabled: true },
      { id: "t2", message: "deux", interval: 15, minLines: 0, enabled: true, scene: "Jeu" },
      { id: "t3", message: "trois", interval: 15, minLines: 0, enabled: true },
    ],
  });

  // Anti-spam : 6 réponses d'un coup, file de 2, écart 0,3 s, 3 messages par 30 s au plus.
  for (let i = 0; i < 6; i++) await h.chat("!a");
  await wait(1500);
  const gaps = h.sent.slice(1).map((m, i) => m.at - h.sent[i].at);
  check("anti-spam : jamais plus que le plafond par 30 s", h.sent.length === 3, h.sent.length);
  check("anti-spam : écart minimum respecté", gaps.every((g) => g >= 280), gaps);
  const st = await h.call("GET /stats");
  check("anti-spam : file pleine, le surplus est ignoré et compté", st.dropped === 3 && st.queue === 0, st);
  check("statistiques : utilisations et dernier pseudo", st.commands.a?.uses === 6 && !!st.commands.a.lastUser && !!st.commands.a.lastAt, st.commands.a);

  // Délai : la 2e utilisation de !b par un viewer est refusée et comptée.
  await h.chat("!b", "bob"); await h.chat("!b", "bob");
  const st2 = await h.call("GET /stats");
  check("statistiques : refus pour délai compté à part", st2.commands.b?.uses === 1 && st2.commands.b?.blocked === 1, st2.commands.b);

  // Rotation : t2 est réservé à la scène « Jeu » alors qu'OBS affiche « Pause ».
  let ts = await h.call("GET /timers/status");
  check("rotation : commence par le premier message", ts.mode === "rotation" && ts.rotation.nextId === "t1", ts.rotation);
  await h.call("POST /timers/send", { id: "t1" });
  ts = await h.call("GET /timers/status");
  check("rotation : saute le message d'une autre scène", ts.rotation.nextId === "t3" && ts.scene === "Pause", ts);
  await h.call("POST /timers/send", { id: "t3" });
  ts = await h.call("GET /timers/status");
  check("rotation : reprend au début après le dernier", ts.rotation.nextId === "t1", ts.rotation);
  check("statistiques : messages auto envoyés", (await h.call("GET /stats")).timers.t1?.sent === 1);

  // Totaux du plugin Tipeee.
  const tried = JSON.stringify(await h.call("POST /try", { text: "!t" }));
  check("variables {tipeee:…}", tried.includes("12,50|12,50|Léa (5 €)||ok"), tried);

  const reset = await h.call("POST /stats/reset", {});
  check("statistiques : remise à zéro", !Object.keys(reset.commands).length && h.files["stats.json"] && !Object.keys(h.files["stats.json"].commands).length);
  const saved = await h.call("POST /commands", { sendGap: 999, rateMax: 0, queueMax: "x", timersMode: "autre" });
  check("réglages anti-spam et mode bornés", saved.sendGap === 30 && saved.rateMax === 1 && saved.queueMax === 5 && saved.timersMode === "interval", saved);
  finish();
})().catch(interrupted);
