// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Compteurs (avec un faux « hark » : rien n'est envoyé) : commandes du chat, anti-doublon, annulation,
// valeur du live, événements Twitch, boutons de l'accueil, messages avec conditions.
//   node tools/test-compteurs.js

const plugin = require("../plugins/compteurs/main.js");
const template = require("../server/assets/core/template.js");
const { check, finish, wait, interrupted } = require("./test-lib");

function fakeHark(stored) {
  const files = stored ? { "counters.json": stored } : {}, routes = {}, handlers = {}, sent = [], broadcasts = [];
  let home = [];
  const hark = {
    template,
    storage: { read: (f, def) => (f in files ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    chat: { commands: () => {}, send: async (text) => { sent.push(text); return { sent: true }; } },
    twitch: { broadcaster: { id: "1", login: "streamer" }, helix: async () => ({ data: [{ title: "Fais 10 pompes", cost: 500 }] }) },
    output: { write: async () => {} },
    home: { set: (cards) => { home = cards; } },
    broadcast: (ev, data) => broadcasts.push({ ev, data }),
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
    on: (ev, fn) => { handlers[ev] = fn; },
    log: () => {},
  };
  plugin.start(hark);
  const call = async (key, json, from = null) => (await routes[key]({ json, query: {}, from })).json;
  const badges = { modo: [{ set_id: "moderator" }], viewer: [] };
  const chat = (text, who = "modo", extra = {}) => handlers["twitch:channel.chat.message"]({
    message: { text }, chatter_user_name: who === "modo" ? "Modo" + Math.random().toString(36).slice(2, 5) : "Viewer", badges: badges[who] || [], ...extra,
  });
  const fire = (ev, data) => handlers["twitch:" + ev](data);
  const value = (id = "mort") => files["counters.json"].find((c) => c.id === id);
  return { sent, call, chat, fire, files, value, broadcasts, handlers, home: () => home };
}

(async () => {
  const base = { id: "mort", label: "Morts", command: "!mort", value: 10, session: 0, step: 1, permission: "moderator",
    reply: "Mort n°{value}{si session != value} ({session} ce live){fin} {delta}", antiDouble: 5 };

  // --- Ancien format (avant la valeur du live) : session à 0, réglages par défaut --------------------
  const old = plugin.sanitize([{ id: "x", label: "X", command: "x", value: 4, step: 0 }])[0];
  check("ancien compteur : valeurs par défaut", old.session === 0 && old.command === "!x" && old.step === 1 && old.antiDouble === 5 && old.resetOnLive && old.home && Array.isArray(old.auto), old);

  // --- Chat --------------------------------------------------------------------------------------
  let h = fakeHark([base]);
  await h.chat("!mort");
  check("!mort ajoute 1", h.value().value === 11 && h.value().session === 1);
  check("message avec condition et {delta}", h.sent[0] === "Mort n°11 (1 ce live) +1", h.sent);
  await h.chat("!mort");
  check("anti-doublon : un 2e !mort dans les 5 s est ignoré", h.value().value === 11 && h.sent.length === 1);
  await h.chat("!mort = 20");
  check("!mort = 20 passe malgré l'anti-doublon", h.value().value === 20 && h.value().session === 10);
  await h.chat("!mort annule");
  check("!mort annule revient à la valeur d'avant", h.value().value === 11 && h.value().session === 1 && /retour à 11/.test(h.sent.at(-1)), h.sent.at(-1));
  await h.chat("!mort", "viewer");
  check("un viewer ne peut pas changer le compteur", h.value().value === 11);
  await h.chat("!mort blabla");
  check("« !mort blabla » ne change rien", h.value().value === 11);
  await h.chat("!mort ?", "viewer");
  check("!mort ? pour tout le monde", h.sent.at(-1) === "Morts : 11 (1 ce live)", h.sent.at(-1));
  await h.chat("!mort", "modo", { _test: true });
  check("message de test : rien n'est compté", h.value().value === 11);

  h = fakeHark([{ ...base, antiDouble: 0 }]);
  await h.chat("!mort +5");
  await h.chat("!mort -2");
  await h.chat("!mort -");
  check("!mort +5 / -2 / - (anti-doublon désactivé)", h.value().value === 12, h.value());

  // --- Limites --------------------------------------------------------------------------------------
  h = fakeHark([{ ...base, value: 1, min: 0, max: 3, antiDouble: 0 }]);
  await h.chat("!mort -5");
  check("limite basse : s'arrête à 0", h.value().value === 0 && h.value().session === -1);
  const n = h.sent.length;
  await h.chat("!mort -");
  check("à la limite : rien ne change, rien dans le chat", h.value().value === 0 && h.sent.length === n);
  await h.chat("!mort = 99");
  check("limite haute avec « = »", h.value().value === 3);
  await h.chat("!mort annule");
  check("annuler après une limite", h.value().value === 0, h.value());
  await h.call("POST /counters", [{ ...h.value(), value: 0, min: 2, max: 1 }]);
  check("limites inversées remises dans l'ordre, valeur ramenée dedans", h.value().min === 1 && h.value().max === 2 && h.value().value === 1, h.value());
  await h.call("POST /counters", [{ ...h.value(), min: "", max: null }]);
  check("limites vides : aucune", h.value().min === null && h.value().max === null);

  // --- Événements Twitch ---------------------------------------------------------------------------
  h = fakeHark([{ ...base, id: "pompes", label: "Pompes", command: "!pompes", value: 0, autoReply: "💪 {delta} pompes ({user})",
    auto: [{ type: "reward", reward: "Fais 10 pompes", amount: 10 }, { type: "bits", amount: 5, per: 100 }, { type: "sub", amount: 1 }, { type: "raid", amount: 20 }] }]);
  const p = () => h.value("pompes");
  h.fire("channel.channel_points_custom_reward_redemption.add", { user_name: "Alice", reward: { title: "fais 10 POMPES" } });
  check("récompense (nom sans tenir compte des majuscules)", p().value === 10 && h.sent.at(-1) === "💪 +10 pompes (Alice)", h.sent.at(-1));
  h.fire("channel.channel_points_custom_reward_redemption.add", { user_name: "Alice", reward: { title: "Autre" } });
  check("autre récompense : rien", p().value === 10);
  h.fire("channel.cheer", { bits: 250, user_name: "Bob" });
  check("bits : 5 par tranche de 100 (250 → 10)", p().value === 20);
  h.fire("channel.cheer", { bits: 50, user_name: "Bob" });
  check("bits sous la tranche : rien", p().value === 20);
  h.fire("channel.subscribe", { user_name: "C", is_gift: true });
  check("sub offert : compté par « gift », pas en double", p().value === 20);
  h.fire("channel.subscription.gift", { user_name: "D", total: 5 });
  check("5 subs offerts → +5", p().value === 25);
  h.fire("channel.raid", { from_broadcaster_user_name: "E", viewers: 3 });
  check("raid → +20", p().value === 45 && p().session === 45);
  const sentBefore = h.sent.length;
  h.fire("channel.raid", { from_broadcaster_user_name: "E", _test: true });
  const prev = h.broadcasts.filter((b) => b.ev === "preview").at(-1);
  check("événement de test : aperçu seulement", p().value === 45 && prev?.data.value === 65 && h.sent.length === sentBefore, prev);

  // --- Début du live ---------------------------------------------------------------------------------
  h.fire("stream.online", { _test: true });
  check("début du live de test : rien", p().session === 45);
  h.fire("stream.online", {});
  check("début du live : valeur du live à 0, total gardé", p().session === 0 && p().value === 45);

  // --- Accueil et routes du panel ------------------------------------------------------------------
  const card = h.home()[0];
  check("carte d'accueil avec + / −", card?.buttons?.map((b) => b.action).join() === "pompes:-,pompes:+", card);
  h.handlers["home:action"]("pompes:+");
  h.handlers["home:action"]("pompes:x");
  h.handlers["home:action"]("inconnu:+");
  check("bouton + de l'accueil", p().value === 46);
  await h.call("POST /bump", { id: "pompes", undo: true });
  check("annuler depuis le panel", p().value === 45);
  await h.call("POST /bump", { id: "pompes", resetSession: true });
  check("live à 0 depuis le panel", p().session === 0 && p().value === 45);
  await h.call("POST /bump", { id: "pompes", delta: 3, set: 0, undo: true }, "points-de-chaine");
  check("autre plugin (Points de chaîne) : seulement ajouter, pas remettre à zéro ni annuler", p().value === 48 && p().session === 3);
  await h.call("POST /bump", { id: "pompes", delta: -3 }, "points-de-chaine");
  const saved = await h.call("POST /counters", [{ ...p(), value: 999, session: 999, label: "Pompes !" }]);
  check("enregistrer les réglages ne touche pas aux valeurs", saved[0].value === 45 && saved[0].label === "Pompes !");
  check("liste des récompenses", (await h.call("GET /rewards"))[0]?.title === "Fais 10 pompes");

  await wait(150); // fichier texte (100 ms)
  finish();
})().catch(interrupted);
