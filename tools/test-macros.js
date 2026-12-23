// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Macros, avec un faux « hark », un faux OBS et un faux chat : rien n'est envoyé nulle part.
//   node tools/test-macros.js

const path = require("path");
const plugin = require("../plugins/macros/main.js");
const manifest = require("../plugins/macros/plugin.json");
const template = require("../server/assets/core/template.js");
const { validateManifest } = require("../server/core/plugin-manifest");
const { check, finish, interrupted, wait, until } = require("./test-lib");

// Les secondes des macros durent 20 ms ici (minuteries d'une seconde ou plus seulement).
const realTimeout = setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => realTimeout(fn, ms >= 1000 ? ms / 50 : ms, ...a);

const step = {
  chat: (text) => ({ type: "chat", text }), wait: (seconds) => ({ type: "wait", seconds }),
  obs: (action, target, duration = 0, scene = "") => ({ type: "obs", action, target, duration, scene }),
};
const macro = (type, steps, over = {}) => ({ id: "m1", name: "Essai", enabled: true, steps, ...over, trigger: { type, ...over.trigger } });

function open(list, { live = true, scene = "Jeu", settings = {}, compteurs = true, obsDown = false } = {}) {
  const S = { ...manifest.settings, ...settings }, on = {}, routes = {}, said = [], obs = [], sent = [], home = [], bumps = [], files = { "macros.json": { list } };
  const w = { scene, sources: { Cam: true, Logo: false }, mute: { Micro: false }, refuse: false };
  const up = () => { if (obsDown) throw new Error("OBS n'est pas connecté"); };
  const setScene = (n) => { if (w.scene === n) return; w.scene = n; on["obs:scene"]?.(n); };
  plugin.start({
    settings: { get: () => S }, log: () => {}, template,
    on: (ev, fn) => { on[ev] = fn; },
    storage: { read: (f, d) => (f in files ? structuredClone(files[f]) : d), write: (f, v) => { files[f] = structuredClone(v); } },
    twitch: { broadcaster: { id: "1", login: "moi" }, helix: async (m, p) => { if (m !== "GET" || !p.startsWith("/streams")) throw new Error("appel inattendu"); return { data: live ? [{}] : [] }; } },
    chat: { send: async (t) => { if (w.refuse) return { sent: false, reason: "refusé" }; said.push(t); return { sent: true }; } },
    dependencies: { has: () => compteurs, read: async () => [{ id: "morts", name: "Morts" }], call: async (...a) => { bumps.push(a); } },
    obs: {
      status: async () => ({ connected: !obsDown, control: true, scene: w.scene }),
      scenes: async () => ({ scenes: ["Jeu", "Pause"] }),
      setScene: async (n) => { up(); obs.push("scene:" + n); setScene(n); },
      sources: async (sc) => { up(); return { scene: sc || w.scene, sources: Object.entries(w.sources).map(([name, visible]) => ({ name, visible })) }; },
      setSourceVisible: async (n, v) => { obs.push(n + "=" + v); w.sources[n] = v; },
      audioInputs: async () => { up(); return { inputs: Object.entries(w.mute).map(([name, muted]) => ({ name, muted })) }; },
      setMute: async (n, v) => { obs.push(n + ":" + v); w.mute[n] = v; },
    },
    home: { set: (c) => home.push(c) }, broadcast: (ev, d) => sent.push([ev, d]),
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
  });
  const state = () => routes["GET /state"]().json;
  return { w, S, on, said, obs, sent, home, bumps, files, state, setScene, emit: (t, e = {}) => on["twitch:" + t](e), routes,
    post: (r, json) => routes["POST " + r]({ json }), idle: () => until(() => { const s = state(); return !s.running.length && !s.waiting; }, 5000) };
}
const raid = (viewers, extra) => ({ from_broadcaster_user_name: "Mira", viewers, ...extra });

(async () => {
  const m = validateManifest(manifest, path.join(__dirname, "..", "plugins", "macros"));
  check("manifeste valide, ne lit de Twitch que l'état du live", m.permissions.helix.join() === "GET /streams" && m.dependencies.every((d) => !d.required));
  const bad = plugin.sanitize({ list: [{ id: "a", steps: [{ type: "effacer" }, { type: "wait", seconds: 1e9 }] }, { id: "a", trigger: { type: "inconnu", min: -4 } }, null] }).list;
  check("réglages nettoyés, identifiants uniques, désactivée par défaut", bad.length === 3 && new Set(bad.map((x) => x.id)).size === 3 && bad[0].steps[0].type === "chat" && bad[0].steps[1].seconds === 600 && bad[1].trigger.type === "manual" && bad[1].trigger.min === 0 && bad.every((x) => !x.enabled && x.onlyLive));

  // --- Déclencheurs
  let h = open([macro("raid", [step.chat("Bienvenue à {user}, {nombre} !")], { trigger: { min: 10, max: 50 } })]);
  await wait(5);
  for (const n of [9, 51, 10]) h.emit("channel.raid", raid(n));
  await h.idle();
  check("raid : minimum et maximum respectés, variables remplies", h.said.join() === "Bienvenue à Mira, 10 !", h.said);
  h = open(["sub", "resub", "gift", "bits", "follow", "live-on", "live-off"].map((t) => macro(t, [step.chat(t + " {user} {nombre}")], { id: t })));
  await wait(5);
  h.emit("channel.subscribe", { user_name: "A", tier: "1000", is_gift: true });
  h.emit("channel.subscribe", { user_name: "B", tier: "1000" });
  h.emit("channel.subscription.message", { user_name: "C", cumulative_months: 7, message: { text: "yo" } });
  h.emit("channel.subscription.gift", { is_anonymous: true, user_name: null, total: 5 });
  h.emit("channel.cheer", { user_name: "D", bits: 100 });
  h.emit("channel.follow", { user_name: "E" });
  await h.idle();
  h.emit("stream.offline"); h.emit("stream.online");
  await h.idle();
  check("chaque événement lance la sienne ; un abonnement reçu en cadeau ne compte pas deux fois",
    h.said.join("|") === "sub B|resub C 7|gift Un anonyme 5|bits D 100|follow E|live-off|live-on", h.said.join("|"));
  h = open([macro("follow", [step.chat("a")], { enabled: false }), macro("follow", [step.chat("b")], { id: "m2", cooldown: 60 })]);
  await wait(5);
  h.emit("channel.follow", {}); h.emit("channel.follow", {});
  await h.idle();
  check("désactivée : ignorée ; délai entre deux lancements respecté", h.said.join() === "b");
  h = open([macro("follow", [step.chat("a")]), macro("follow", [step.chat("b")], { id: "m2", onlyLive: false })], { live: false });
  await wait(5);
  h.emit("channel.follow", {});
  await h.idle();
  check("hors live : seulement celles qui l'acceptent", h.said.join() === "b");

  // --- Test et répétition générale : à blanc
  h = open([macro("raid", [step.chat("Salut {user}"), step.obs("scene", "Pause"), { type: "media", text: "x" }, { type: "counter", counter: "morts" }])]);
  await wait(5);
  h.emit("channel.raid", raid(42, { _test: true }));
  h.emit("stream.offline", { _test: true });
  await wait(20);
  let j = h.state().journal[0];
  check("test ou répétition : rien n'est fait, le journal dit ce qui l'aurait été", !h.said.length && !h.obs.length && !h.bumps.length && !h.sent.some(([ev]) => ev === "play") && j.status === "dry" && j.lines[0].text === "Message : Salut Mira" && j.lines.length === 4 && h.state().live === true, j);
  h.post("/run", { id: "m1" });
  await h.idle();
  check("« Essayer » : OBS et écran, mais ni chat ni compteur", !h.said.length && !h.bumps.length && h.obs.join() === "scene:Pause" && h.sent.some(([ev]) => ev === "play"));
  h.w.scene = "Jeu";
  h.post("/run", { id: "m1", real: true });
  await h.idle();
  check("« Lancer pour de vrai » : tout est fait", h.said.length === 1 && h.bumps[0]?.[1] === "/bump" && h.bumps[0][2].id === "morts");

  // --- Scènes : pas de boucle
  h = open([macro("scene", [step.chat("pause"), step.obs("scene", "Jeu")], { trigger: { scene: "Pause" } }), macro("scene", [step.chat("jeu"), step.obs("scene", "Pause")], { id: "m2", trigger: { scene: "Jeu" } })]);
  await wait(5);
  h.setScene("Pause");
  await wait(60); await h.idle();
  check("scène : la macro part, et la scène qu'elle affiche n'en lance pas une autre", h.said.join() === "pause" && h.w.scene === "Jeu", h.said);
  h.setScene("Pause");
  await wait(60); await h.idle();
  check("scène changée ensuite à la main : la macro repart", h.said.length === 2);
  h.on["obs:scene"](null); h.on["obs:scene"]("Pause");
  await wait(30);
  check("OBS rouvert : sa première scène ne lance rien", h.said.length === 2);

  // --- Retour en arrière
  h = open([macro("manual", [step.obs("scene", "Pause", 10), step.obs("mute", "Micro", 10), step.obs("show", "Logo", 10), step.obs("show", "Cam", 10)])]);
  await wait(5);
  h.post("/run", { id: "m1" }); await h.idle();
  const during = h.w.scene === "Pause" && h.w.mute.Micro && h.w.sources.Logo;
  await wait(260);
  check("retour après la durée : scène, son et source comme avant", during && h.w.scene === "Jeu" && !h.w.mute.Micro && !h.w.sources.Logo, h.obs);
  check("une source déjà affichée le reste", h.w.sources.Cam === true && !h.obs.includes("Cam=false"));
  h.post("/run", { id: "m1" }); await h.idle(); h.setScene("Fin"); await wait(260);
  check("scène changée à la main entre-temps : pas de retour forcé", h.w.scene === "Fin");
  h.w.scene = "Jeu";
  h.post("/run", { id: "m1" }); await h.idle(); await wait(20); h.post("/run", { id: "m1" }); await h.idle(); await wait(260);
  check("relancée avant le retour : revient à l'état du début", h.w.scene === "Jeu" && !h.w.mute.Micro && !h.w.sources.Logo, h.w);

  // --- File, arrêt, erreurs
  h = open([macro("follow", [step.chat("{user}1"), step.wait(1), step.chat("{user}2")])]);
  await wait(5);
  for (const u of "ABCDEFGHI") h.emit("channel.follow", { user_name: u });
  await h.idle();
  check("la même macro attend son tour, 5 en attente au plus", h.said.join() === "A1,A2,B1,B2,C1,C2,D1,D2,E1,E2,F1,F2", h.said.join());
  h.said.length = 0;
  h.emit("channel.follow", { user_name: "A" }); h.emit("channel.follow", { user_name: "B" });
  await wait(5); h.post("/stop"); await h.idle();
  check("« Tout arrêter » : la suite et la file sont abandonnées", h.said.join() === "A1" && h.state().journal[0].status === "stop", h.said.join());
  h.said.length = 0;
  h.emit("channel.follow", { user_name: "A" }); await wait(5); h.emit("stream.offline"); await h.idle();
  check("fin du live : plus de message prévu pour le live", h.said.join() === "A1");
  h = open([macro("manual", [step.obs("scene", "Pause"), step.obs("scene", ""), { type: "counter", counter: "morts" }, step.chat("suite")])], { obsDown: true, compteurs: false });
  await wait(5);
  h.post("/run", { id: "m1", real: true }); await h.idle();
  j = h.state().journal[0];
  check("une action échoue : signalée, les suivantes sont faites", h.said.join() === "suite" && j.status === "warn" && j.lines.map((l) => l.ok).join() === "false,false,false,true" && j.lines[2].text.includes("Compteurs"), j);
  h.w.refuse = true; h.post("/run", { id: "m1", real: true }); await h.idle();
  check("message refusé par Twitch : signalé", h.state().journal[0].lines[3].text.includes("refusé"));

  // --- Accueil et réglages
  h = open([macro("manual", [step.chat("pause")], { home: true, name: "Pause", enabled: false }), macro("manual", [step.chat("non")], { id: "m2" })]);
  await wait(5);
  check("accueil : seulement les boutons choisis", h.home.at(-1)[0].buttons.map((b) => b.label).join() === "Pause");
  h.on["home:action"]("run:m1"); h.on["home:action"]("run:m2"); await h.idle();
  check("bouton de l'accueil : lance pour de vrai, rien d'autre", h.said.join() === "pause");
  h.S.enabled = false; h.on.settings(); h.emit("channel.follow", {}); await wait(5);
  check("macros coupées : plus de bouton, essai refusé", h.home.at(-1).length === 0 && h.post("/run", { id: "m1" }).status === 409);
  check("liste enregistrée ; envoi invalide refusé sans rien effacer", h.post("/macros", {}).status === 400 && h.post("/macros", { list: [macro("raid", [])] }).json.list.length === 1 && h.files["macros.json"].list[0].trigger.type === "raid");
  finish();
})().catch(interrupted);
