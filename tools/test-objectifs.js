// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Objectifs (avec un faux « hark ») : liste d'objectifs et passage depuis l'ancien format, paliers,
// annonces, subs en points, sources Compteurs, Tipeee et objectifs Twitch, « !objectif », accueil.
//   node tools/test-objectifs.js

const plugin = require("../plugins/objectifs/main.js");
const manifest = require("../plugins/objectifs/plugin.json");
const template = require("../server/assets/core/template.js");
const { check, finish, wait, interrupted } = require("./test-lib");

function fakeHark({ settings = {}, files: init = {} } = {}) {
  const files = structuredClone(init), routes = {}, handlers = {}, broadcasts = [], said = [], cards = [];
  let counters = [{ id: "pompes", label: "Pompes", icon: "💪", value: 40, session: 12 }];
  let donations = [];
  const on = { compteurs: true, tipeee: true };
  const S = { ...manifest.settings, ...settings };
  const hark = {
    settings: { get: () => S },
    storage: { read: (f, def) => (f in files ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    twitch: { broadcaster: null, helix: async () => ({}) },
    output: { write: async () => {} },
    chat: { send: async (t) => { said.push(t); }, commands: () => {} },
    home: { set: (c) => cards.push(c) },
    template,
    dependencies: {
      has: (id) => !!on[id],
      read: async (id, route) => {
        if (!on[id]) throw new Error("Plugin " + id + " indisponible");
        if (id === "compteurs" && route === "/counters") return structuredClone(counters);
        if (id === "tipeee" && route === "/donations") return { donations: structuredClone(donations) };
        return null;
      },
    },
    broadcast: (ev, data) => broadcasts.push({ ev, data }),
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
    on: (ev, fn) => { handlers[ev] = fn; },
    log: () => {},
  };
  plugin.start(hark);
  const call = async (key, json) => { const r = await routes[key]({ json, query: {} }); return r.json ?? r; };
  const goal = async (id) => (await call("GET /goals")).goals.find((g) => g.id === id);
  const reached = () => broadcasts.filter((b) => b.ev === "reached").map((b) => b.data);
  return { call, goal, S, files, handlers, said, cards, reached,
    setCounters: (c) => { counters = c; }, setDonations: (d) => { donations = d; }, off: (id) => { on[id] = false; } };
}
const settle = () => wait(160); // publication groupée (100 ms)

(async () => {
  check("Compteurs et Tipeee déclarés comme dépendances facultatives",
    ["compteurs", "tipeee"].every((id) => manifest.dependencies?.some((d) => d.plugin === id && !d.required)));
  check("événements des objectifs Twitch demandés", ["begin", "progress", "end"].every((x) => manifest.permissions.events.includes("channel.goal." + x)));

  // --- Passage depuis l'ancien format -----------------------------------------------------------
  let h = fakeHark({ files: {
    "settings.json": { followsTarget: 50, subsEnabled: false, customEnabled: true, customLabel: "Pompes du jour", customTarget: 30, customCounter: "pompes", customCounterValue: "session" },
    "state.json": { session: { follows: 7, subs: 2, bits: 100 }, custom: 4, sessionStart: "2026-12-01T20:00:00.000Z" },
  } });
  let goals = await h.call("GET /config");
  check("ancien format : quatre objectifs aux mêmes adresses", goals.map((g) => g.id).join() === "follows,subs,bits,custom", goals.map((g) => g.id));
  check("ancien format : seuils, activation et titres gardés", goals[0].steps[0].at === 50 && !goals[1].enabled && goals[3].label === "Pompes du jour");
  check("ancien format : l'objectif libre relié reste relié", goals[3].source === "counter" && goals[3].counter === "pompes" && goals[3].mode === "session");
  check("ancien format : valeurs du live gardées", (await h.goal("follows")).current === 7 && (await h.goal("bits")).current === 100);
  check("enregistré dans goals.json", Array.isArray(h.files["goals.json"]));
  h = fakeHark({ files: { "settings.json": { customEnabled: true }, "state.json": { custom: 4 } } });
  check("ancien objectif libre à la main : sa valeur est gardée", (await h.goal("custom")).current === 4 && (await h.goal("custom")).source === "manual");

  // --- Nettoyage --------------------------------------------------------------------------------
  const clean = plugin.sanitizeGoals([{ id: "a b!", source: "nimp", steps: [{ at: 30 }, { at: 10 }, { at: 10 }, { at: -2 }] }, { id: "ab" }]);
  check("nettoyage : source inconnue → à la main, paliers triés sans doublon", clean[0].source === "manual" && clean[0].steps.map((s) => s.at).join() === "10,30", clean[0]);
  check("nettoyage : identifiants uniques", clean.length === 1 && clean[0].id === "ab");

  // --- Paliers ----------------------------------------------------------------------------------
  let lv = plugin.levels({ steps: [{ at: 10, text: "" }, { at: 20, text: "Chanson" }, { at: 30, text: "Cosplay" }], repeat: 0 }, 12);
  check("paliers : 12 → vise 20 (palier 2, récompense)", lv.level === 1 && lv.target === 20 && lv.next === "Chanson" && !lv.done, lv);
  lv = plugin.levels({ steps: [{ at: 10, text: "" }, { at: 20, text: "Chanson" }, { at: 30, text: "Cosplay" }], repeat: 0 }, 31);
  check("paliers : tous franchis → atteint", lv.done && lv.target === 30 && lv.reached === "Cosplay");
  lv = plugin.levels({ steps: [{ at: 10, text: "" }], repeat: 5 }, 22);
  check("paliers : « puis tous les 5 » sans fin", lv.level === 3 && lv.target === 25 && !lv.done, lv);

  // --- Liste, à la main, annonces, accueil ------------------------------------------------------
  h = fakeHark({ files: { "goals.json": [
    { id: "dons", label: "Pizza", source: "manual", steps: [{ at: 5, text: "" }, { at: 10, text: "Pizza !" }], announce: "🎉 {label} : {current}/{target} {atteint}" },
  ] } });
  await settle();
  await h.call("POST /adjust", { goal: "dons", delta: 4 });
  await settle();
  check("à la main : + / −", (await h.goal("dons")).current === 4 && h.said.length === 0);
  await h.call("POST /adjust", { goal: "dons", delta: 1 });
  await settle();
  let g = await h.goal("dons");
  check("palier franchi : la barre passe au suivant", g.level === 1 && g.target === 10 && g.current === 5, g);
  check("palier franchi : célébration et annonce", h.reached().length === 1 && h.said[0] === "🎉 Pizza : 5/10", h.said);
  h.handlers["home:action"]("dons:+");
  await settle();
  const card = h.cards.at(-1)[0];
  check("accueil : bouton + ; carte avec barre et boutons", (await h.goal("dons")).current === 6 && card.bars[0].value === 60 && card.buttons.length === 2, card);
  await h.call("POST /adjust", { goal: "dons", set: 3 });
  await settle();
  await h.call("POST /adjust", { goal: "dons", set: 5 });
  await settle();
  check("redescendu puis remonté : nouvelle annonce", h.said.length === 2);

  // --- Subs en points, test, remise à zéro ------------------------------------------------------
  h = fakeHark({ files: { "goals.json": [
    { id: "subs", source: "subs", subPoints: true, steps: [{ at: 10 }] },
    { id: "nb", source: "subs", steps: [{ at: 10 }] },
  ] } });
  h.handlers["twitch:channel.subscribe"]({ tier: "3000" });
  h.handlers["twitch:channel.subscription.gift"]({ tier: "2000", total: 2 });
  h.handlers["twitch:channel.subscribe"]({ tier: "1000", is_gift: true });
  await settle();
  check("subs en points : niveau 3 = 6, 2 offerts niveau 2 = 4", (await h.goal("subs")).current === 10 && (await h.goal("nb")).current === 3);
  check("10 points : palier franchi", h.reached().length === 1);
  h.handlers["twitch:channel.subscribe"]({ tier: "1000", _test: true });
  await settle();
  check("test : affiché sans compter", (await h.goal("nb")).current === 4 && (await h.goal("nb")).test && JSON.parse(JSON.stringify(h.files["state.json"])).session.subs === 3);
  await h.call("POST /adjust", { reset: true });
  const st = h.files["state.json"];
  check("remise à zéro du live", st.session.subs === 0 && st.session.subPoints === 0 && st.reached.subs === undefined, st);

  // --- Compteurs --------------------------------------------------------------------------------
  h = fakeHark({ files: { "goals.json": [{ id: "p", source: "counter", counter: "pompes", mode: "value", steps: [{ at: 100 }] }] } });
  await wait(50);
  g = await h.goal("p");
  check("compteur : suit son total, titre repris du compteur", g.current === 40 && g.label === "Pompes" && !g.missing, g);
  check("compteur : + / − refusés", (await h.call("POST /adjust", { goal: "p", delta: 1 })).status === 409);
  h.setCounters([{ id: "pompes", label: "Pompes", value: 50, session: 22 }]);
  await wait(2200);
  check("compteur : suit les changements (relu toutes les 2 s)", (await h.goal("p")).current === 50);
  check("liste des compteurs pour le panel", (await h.call("GET /counters"))[0]?.label === "Pompes");
  h.setCounters([]);
  await wait(2200);
  check("compteur supprimé : signalé", (await h.goal("p")).missing);
  h.off("compteurs");
  check("Compteurs en pause : liste vide", (await h.call("GET /counters")).length === 0);

  // --- Tipeee -----------------------------------------------------------------------------------
  const now = Date.now();
  h = fakeHark({ files: {
    "goals.json": [
      { id: "live", source: "tipeee", mode: "session", steps: [{ at: 50 }] },
      { id: "tout", source: "tipeee", mode: "total", steps: [{ at: 500 }] },
    ],
    "state.json": { sessionStart: new Date(now - 3600e3).toISOString() },
  } });
  h.setDonations([{ at: new Date(now - 7200e3).toISOString(), amount: 20 }, { at: new Date(now - 60e3).toISOString(), amount: 12.5 }]);
  await wait(2200);
  check("Tipeee : dons du live seulement", (await h.goal("live")).current === 12.5 && (await h.goal("live")).money, await h.goal("live"));
  check("Tipeee : total", (await h.goal("tout")).current === 32.5);
  h.off("tipeee");
  await wait(2200);
  check("Tipeee en pause : signalé", (await h.goal("live")).missing);

  // --- Objectifs Twitch -------------------------------------------------------------------------
  h = fakeHark({ files: { "goals.json": [{ id: "tw", source: "twitch", twitchType: "follow" }] } });
  check("Twitch : aucun objectif actif → signalé", (await h.goal("tw")).missing);
  h.handlers["twitch:channel.goal.begin"]({ id: "x1", type: "follow", description: "Vers les 1000", current_amount: 990, target_amount: 1000 });
  h.handlers["twitch:channel.goal.progress"]({ id: "x1", type: "follow", description: "Vers les 1000", current_amount: 995, target_amount: 1000 });
  g = await h.goal("tw");
  check("Twitch : suit l'objectif (seuil et titre de Twitch)", g.current === 995 && g.target === 1000 && g.label === "Vers les 1000", g);
  h.handlers["twitch:channel.goal.end"]({ id: "x1", type: "follow" });
  check("Twitch : objectif terminé", (await h.goal("tw")).missing);

  // --- Réglages changés : pas de fausse célébration ---------------------------------------------
  h = fakeHark({ files: { "goals.json": [{ id: "m", source: "manual", steps: [{ at: 100 }], announce: "Bravo" }] } });
  await h.call("POST /adjust", { goal: "m", set: 7 });
  await settle();
  await h.call("POST /config", [{ id: "m", source: "manual", steps: [{ at: 5 }], announce: "Bravo" }]);
  await settle();
  check("seuil baissé sous la valeur : ni célébration ni annonce", h.reached().length === 0 && h.said.length === 0);

  // --- !objectif --------------------------------------------------------------------------------
  h = fakeHark({ files: { "goals.json": [{ id: "a", label: "Pizza", steps: [{ at: 10 }] }, { id: "b", label: "Off", enabled: false, steps: [{ at: 3 }] }] } });
  await h.handlers["twitch:channel.chat.message"]({ message: { text: "!objectif" } });
  check("!objectif : coupé par défaut", h.said.length === 0);
  h.S.command = "!objectif";
  await h.call("POST /adjust", { goal: "a", set: 4 });
  await h.handlers["twitch:channel.chat.message"]({ message: { text: "!objectif" } });
  check("!objectif : les objectifs activés", h.said[0] === "Pizza : 4 / 10", h.said);
  await h.handlers["twitch:channel.chat.message"]({ message: { text: "!objectif" } });
  check("!objectif : pas deux fois en 10 s", h.said.length === 1);
  await h.handlers["twitch:channel.chat.message"]({ message: { text: "!objectif" }, _test: true });
  check("!objectif en test : rien dans le chat", h.said.length === 1);

  finish();
})().catch(interrupted);
