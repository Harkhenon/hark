// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin File d'attente (avec un faux « hark ») : inscription et pseudo de jeu, groupes, règles d'inscription,
// absents, historique, ordre à la main, messages, accueil, ancien format.
//   node tools/test-file-attente.js

const plugin = require("../plugins/file-attente/main.js");
const manifest = require("../plugins/file-attente/plugin.json");
const template = require("../server/assets/core/template.js");
const { check, finish, wait, interrupted } = require("./test-lib");

const stops = [];
function fakeHark({ settings = {}, files: init = {}, follows = {} } = {}) {
  const files = structuredClone(init), routes = {}, handlers = {}, said = [], cards = [], helix = [];
  const S = { ...manifest.settings, ...settings };
  const hark = {
    settings: { get: () => S },
    storage: { read: (f, def) => (f in files ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    twitch: {
      broadcaster: { id: "100", login: "moi" },
      helix: async (m, url) => {
        helix.push(url);
        const user = /user_id=(\w+)/.exec(url)?.[1];
        return { data: follows[user] ? [{ followed_at: follows[user] }] : [] };
      },
    },
    chat: { send: async (t) => { said.push(t); }, commands: () => {} },
    home: { set: (c) => cards.push(c) },
    template,
    broadcast: () => {},
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
    on: (ev, fn) => { handlers[ev] = fn; },
    log: () => {},
  };
  const started = plugin.start(hark);
  if (started?.stop) stops.push(started.stop);
  const chat = (id, text, badges = []) => handlers["twitch:channel.chat.message"]({ chatter_user_id: id, chatter_user_name: id, message: { text }, badges: badges.map((b) => ({ set_id: b })) });
  const act = async (json) => (await routes["POST /action"]({ json })).json;
  const state = async () => (await routes["GET /state"]({})).json;
  return { S, files, handlers, said, cards, helix, chat, act, state, routes };
}
const MOD = ["moderator"];

(async () => {
  check("autorisations : début du live et lecture des follows", manifest.permissions.events.includes("stream.online") && manifest.permissions.helix.includes("GET /channels/followers"));

  // --- Ancien format ----------------------------------------------------------------------------
  let h = fakeHark({ files: { "queue.json": { open: true, list: [{ id: "b", name: "Bob", sub: false, at: 1 }], current: { id: "a", name: "Alice" } } } });
  let q = await h.state();
  check("ancien format : le joueur en cours devient un groupe d'un joueur", Array.isArray(q.current) && q.current[0].name === "Alice" && q.list[0].name === "Bob" && Array.isArray(q.history));

  // --- Inscription, pseudo de jeu ---------------------------------------------------------------
  h = fakeHark({ settings: { confirmJoin: true } });
  await h.chat("ana", "!join Ana#1234");
  await h.chat("ben", "!join");
  await h.chat("ana", "!join");
  q = await h.state();
  check("inscriptions, sans doublon", q.list.map((x) => x.id).join() === "ana,ben");
  check("pseudo de jeu gardé pour le streamer", q.list[0].game === "Ana#1234" && !q.list[1].game);
  const shared = (await h.routes["GET /queue"]({})).json;
  check("route partagée : sans pseudo de jeu ni données internes", !shared.list[0].game && shared.lastPlayed === undefined && shared.joined === undefined);
  check("message d'inscription (moteur du cœur)", h.said.includes("@ana tu es n°1 dans la file.") && h.said.includes("@ben tu es n°2 dans la file."), h.said);

  // --- Groupes -----------------------------------------------------------------------------------
  h = fakeHark({ settings: { groupSize: 2 } });
  for (const id of ["a", "b", "c", "d", "e"]) await h.chat(id, "!join");
  await h.chat("viewer", "!next");
  check("!next : réservé aux modos", (await h.state()).current.length === 0);
  await h.chat("modo", "!next", MOD);
  q = await h.state();
  check("!next : deux joueurs par partie", q.current.map((x) => x.id).join() === "a,b" && q.list.length === 3);
  check("annonce du groupe", h.said.at(-1) === "🎮 À toi de jouer @a et @b ! (encore 3 dans la file)", h.said.at(-1));
  await h.chat("modo", "!next 3", MOD);
  q = await h.state();
  check("!next 3 : trois joueurs, le groupe d'avant a fini", q.current.map((x) => x.id).join() === "c,d,e" && !q.list.length);
  check("annonce sans « encore » quand la file est vide", h.said.at(-1) === "🎮 À toi de jouer @c, @d et @e !", h.said.at(-1));
  check("historique : chacun une fois", q.history.length === 5 && q.history.every((x) => x.count === 1));
  await h.chat("c", "!leave");
  check("!leave : quitte aussi la partie en cours", (await h.state()).current.map((x) => x.id).join() === "d,e");

  // --- Ordre à la main ---------------------------------------------------------------------------
  h = fakeHark();
  for (const id of ["a", "b", "c", "d"]) await h.chat(id, "!join");
  q = await h.act({ action: "move", id: "d", to: 0 });
  check("glisser-déposer : d en tête", q.list.map((x) => x.id).join() === "d,a,b,c");
  q = await h.act({ action: "up", id: "b" });
  check("monter d'une place", q.list.map((x) => x.id).join() === "d,b,a,c");
  q = await h.act({ action: "call", id: "a" });
  check("appeler quelqu'un précis", q.current.map((x) => x.id).join() === "a" && q.list.map((x) => x.id).join() === "d,b,c");
  q = await h.act({ action: "requeue", id: "a" });
  check("absent remis en fin de file", !q.current.length && q.list.at(-1).id === "a");
  check("action inconnue refusée", (await h.routes["POST /action"]({ json: { action: "nimp" } })).status === 400);

  // --- Règles d'inscription ----------------------------------------------------------------------
  const old = new Date(Date.now() - 40 * 86400000).toISOString(), recent = new Date(Date.now() - 2 * 86400000).toISOString();
  h = fakeHark({ settings: { joinRule: "followers", followDays: 30 }, follows: { vieux: old, neuf: recent } });
  await h.chat("vieux", "!join");
  await h.chat("neuf", "!join");
  await h.chat("inconnu", "!join");
  await h.chat("modo", "!join", MOD);
  q = await h.state();
  check("followers depuis 30 jours : seul l'ancien (et le modo) passent", q.list.map((x) => x.id).join() === "vieux,modo", q.list.map((x) => x.id));
  check("raison donnée dans le chat", h.said.includes("@neuf la file est réservée aux followers depuis 30 jour(s) au moins.") && h.said.includes("@inconnu la file est réservée aux followers."), h.said);
  check("follows lus seulement pour cette règle", h.helix.length === 3);

  h = fakeHark({ settings: { joinRule: "abonnes" } });
  await h.chat("x", "!join");
  await h.chat("y", "!join", ["subscriber"]);
  check("abonnés seulement", (await h.state()).list.map((x) => x.id).join() === "y");

  h = fakeHark({ settings: { oncePerLive: true } });
  await h.chat("a", "!join");
  await h.chat("m", "!next", MOD);
  await h.chat("m", "!next", MOD);
  await h.chat("a", "!join");
  check("une seule participation par live", !(await h.state()).list.length && h.said.at(-1) === "@a tu as déjà participé pendant ce live.");
  h.handlers["twitch:stream.online"]({});
  await h.chat("a", "!join");
  q = await h.state();
  check("début du live : historique et participations remis à zéro", q.list.length === 1 && q.history.length === 0);

  h = fakeHark({ settings: { rejoinMinutes: 10 } });
  await h.chat("a", "!join");
  await h.chat("m", "!next", MOD);
  await h.act({ action: "done" });
  await h.chat("a", "!join");
  check("délai avant de revenir", !(await h.state()).list.length && /tu pourras revenir dans 10 min/.test(h.said.at(-1)), h.said.at(-1));

  // --- Absents -----------------------------------------------------------------------------------
  h = fakeHark({ settings: { noShowMinutes: 1 } });
  for (const id of ["a", "b", "c"]) await h.chat(id, "!join");
  await h.chat("m", "!next 2", MOD);
  await h.chat("b", "je suis là");
  const file = h.files["queue.json"];
  file.current.forEach((x) => { x.calledAt -= 2 * 60000; });
  // Recharge l'état vieilli (le plugin relit queue.json au démarrage).
  const h2 = fakeHark({ settings: { noShowMinutes: 1 }, files: { "queue.json": file } });
  check("présence notée quand le joueur écrit", file.current.find((x) => x.id === "b").seen === true && file.current.find((x) => x.id === "a").seen === false);
  await wait(10500);
  q = await h2.state();
  check("absent : remis en fin de file, le suivant prend sa place", q.current.map((x) => x.id).sort().join() === "b,c" && q.list.map((x) => x.id).join() === "a", JSON.stringify(q));
  check("absent : message", h2.said.some((t) => t === "⏱ @a n'a pas répondu à temps : retour en fin de file.") && h2.said.some((t) => t.startsWith("🎮 À toi de jouer @c")), h2.said);

  // --- Accueil -----------------------------------------------------------------------------------
  h = fakeHark();
  await h.chat("a", "!join");
  let card = h.cards.at(-1)[0];
  check("accueil : boutons Suivant et Fermer", card.buttons.map((b) => b.action).join() === "next,close");
  h.handlers["home:action"]("next");
  check("accueil : Suivant", (await h.state()).current[0]?.id === "a");
  h.handlers["home:action"]("close");
  card = h.cards.at(-1)[0];
  check("accueil : Fermer, puis le bouton devient Ouvrir", !(await h.state()).open && card.buttons[1].action === "open" && /\(fermée\)/.test(card.label));

  // --- Inscription par un autre plugin (Points de chaîne) ------------------------------------------
  h = fakeHark({ settings: { allowGameName: true } });
  const join = async (json) => (await h.routes["POST /join"]({ json, from: "points-de-chaine" })).json;
  let j = await join({ user_id: "v1", user_name: "Viewer1", input: "  Pseudo#12 " });
  q = await h.state();
  check("autre plugin : inscription avec le pseudo de jeu", j.ok && q.list[0]?.name === "Viewer1" && q.list[0].game === "Pseudo#12", JSON.stringify(q.list));
  j = await join({ user_id: "v1", user_name: "Viewer1" });
  check("autre plugin : déjà inscrit, refusé avec la raison", !j.ok && j.reason === "déjà inscrit");
  h.handlers["home:action"]("close");
  j = await join({ user_id: "v2", user_name: "Viewer2" });
  check("autre plugin : file fermée, refusé", !j.ok && j.reason === "file fermée");
  check("autre plugin : viewer manquant", (await h.routes["POST /join"]({ json: {}, from: "x" })).status === 400);

  // --- Messages de test : rien dans le chat ------------------------------------------------------
  h = fakeHark({ settings: { confirmJoin: true } });
  await h.handlers["twitch:channel.chat.message"]({ _test: true, chatter_user_id: "t", chatter_user_name: "t", message: { text: "!join" }, badges: [] });
  check("test de l'accueil : la file bouge, rien dans le chat", (await h.state()).list.length === 1 && !h.said.length);

  stops.forEach((s) => s());
  finish();
})().catch(interrupted);
