// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Raids (avec un faux « hark » et un faux Twitch : aucun raid, shoutout ni mode du chat n'est envoyé
// à la vraie chaîne) : messages selon la taille et la fidélité, grande carte, historique, file des shoutouts, !so,
// raid lancé et annulé, suggestions, mode protection.
//   node tools/test-raids.js

const plugin = require("../plugins/raids/main.js");
const manifest = require("../plugins/raids/plugin.json");
const template = require("../server/assets/core/template.js");
const { check, finish, wait } = require("./test-lib");

Object.assign(plugin.T, { soGap: 150, soSame: 5000, raidWait: 300, watch: 80, minute: 100 });
const ALL = ["moderator:manage:shoutouts", "channel:manage:raids", "moderator:manage:chat_settings"];
const stops = [];
const DAY = 86400000;
function fakeHark({ settings = {}, files: init = {}, scopes = ALL, users = {}, streams = [], chatSettings = { follower_mode: false }, soFail = null, raidFail = null } = {}) {
  const files = structuredClone(init), routes = {}, handlers = {}, said = [], sent = [], helix = [], logs = [], home = [], commands = [];
  const S = { ...manifest.settings, ...settings };
  const old = new Date(Date.now() - 900 * DAY).toISOString();
  const user = (id) => users[id] || { id, login: "u" + id, display_name: "U" + id, profile_image_url: "https://static-cdn.jtvnw.net/" + id + ".png", created_at: old };
  const hark = {
    settings: { get: () => S },
    storage: { read: (f, def) => (f in files ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    twitch: {
      broadcaster: { id: "100", login: "moi", scopes },
      helix: async (m, url, body) => {
        helix.push([m, url, body]);
        const q = new URLSearchParams(url.split("?")[1] || "");
        const path = url.split("?")[0];
        if (path === "/users") {
          if (q.get("login")) { const u = Object.values(users).find((x) => x.login === q.get("login")); return { data: u ? [u] : [] }; }
          return { data: q.getAll("id").map(user) };
        }
        if (path === "/channels") return { data: [{ broadcaster_id: q.get("broadcaster_id"), game_name: "Celeste", game_id: "77", title: "Speedrun chill", broadcaster_language: "fr" }] };
        if (path === "/clips") return { data: [{ title: "Vieux clip", created_at: "2025-01-01T00:00:00Z", thumbnail_url: "https://clips-media-assets2.twitch.tv/a.jpg" }, { title: "Clip récent", created_at: "2026-11-01T00:00:00Z", thumbnail_url: "https://clips-media-assets2.twitch.tv/b.jpg" }] };
        if (path === "/streams") return { data: streams.filter((x) => (!q.getAll("user_id").length || q.getAll("user_id").includes(x.user_id)) && (!q.get("game_id") || x.game_id === q.get("game_id"))) };
        if (path === "/search/channels") return { data: [{ id: "100", broadcaster_login: "moi", display_name: "Moi", is_live: true }, { id: "7", broadcaster_login: "amie", display_name: "Amie", game_name: "Celeste", title: "Live", is_live: true }] };
        if (path === "/chat/shoutouts") { if (soFail) throw Object.assign(new Error("Helix -> " + soFail), { status: soFail }); return null; }
        if (path === "/raids") { if (m === "POST" && raidFail) throw Object.assign(new Error("Helix -> " + raidFail), { status: raidFail }); return { data: [{ created_at: new Date().toISOString() }] }; }
        if (path === "/chat/settings") { if (m === "PATCH") Object.assign(chatSettings, body); return { data: [chatSettings] }; }
        throw new Error("route inattendue " + url);
      },
    },
    chat: { send: async (t) => { said.push(t); }, commands: (c) => commands.push(c) },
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
  const raid = (id, viewers, extra = {}) => emit("channel.raid", { from_broadcaster_user_id: id, from_broadcaster_user_login: "u" + id, from_broadcaster_user_name: "U" + id, viewers, ...extra });
  const chat = (text, id = "9", badges = []) => emit("channel.chat.message", { chatter_user_id: id, chatter_user_name: "V" + id, message: { text }, badges: badges.map((b) => ({ set_id: b })) });
  const get = async (r) => (await routes["GET " + r]({ query: {} })).json;
  const getq = async (r, query) => routes["GET " + r]({ query });
  const post = async (r, json) => routes["POST " + r]({ json });
  const so = () => helix.filter(([m, u]) => m === "POST" && u.startsWith("/chat/shoutouts")).map(([, u]) => new URLSearchParams(u.split("?")[1]).get("to_broadcaster_id"));
  return { S, files, handlers, said, sent, helix, logs, home, commands, chatSettings, emit, raid, chat, get, getq, post, so };
}

(async () => {
  check("autorisations : raids lancés, clips, recherche, shoutouts, modes du chat, sons",
    ["POST /raids", "DELETE /raids", "GET /clips", "GET /search/channels", "GET /streams", "PATCH /chat/settings", "POST /chat/shoutouts"].every((x) => manifest.permissions.helix.includes(x))
    && manifest.permissions.events.includes("channel.raid.out") && manifest.permissions.media === true);

  // --- Raid reçu : messages, carte ------------------------------------------------------------------
  let h = fakeHark({ settings: { shoutoutEnabled: false, welcomeText: "{si viewers >= 50}Énorme raid de {raider} !{sinon}Merci {raider}{fin}{si fois > 1} ({fois}e fois){fin} — {game}" },
    files: { "history.json": [{ raider: "U5", login: "u5", viewers: 3, at: "2026-01-01T00:00:00Z" }] } });
  await h.raid("5", 12);
  check("message : condition selon la taille, fidélité (ancien historique sans identifiant)", h.said[0] === "Merci U5 (2e fois) — Celeste", h.said[0]);
  await h.raid("6", 80);
  check("message : grand raid", h.said[1] === "Énorme raid de U6 ! — Celeste", h.said[1]);
  const cards = h.sent.filter(([ev]) => ev === "raid").map(([, d]) => d);
  check("carte : avatar, jeu, titre du live, clip le plus récent", cards[0].avatar.includes("5.png") && cards[0].title === "Speedrun chill" && cards[0].clip.title === "Clip récent", JSON.stringify(cards[0]));
  check("petite / grande carte : titre, texte et son différents", !cards[0].big && cards[1].big && cards[1].heading === "ÉNORME RAID !" && cards[1].text === "U6 débarque avec 80 viewers !" && cards[0].text === "U5 arrive avec 12 viewers");
  h.S.bigSound = "/media/gros.mp3"; h.S.smallSound = "/media/petit.mp3";
  await h.raid("7", 2); await h.raid("8", 60);
  const cur = await h.get("/card");
  check("overlay rechargé : la dernière carte et le temps écoulé", cur.card?.at === h.sent.filter(([ev]) => ev === "raid").at(-1)[1].at && cur.from >= 0 && cur.from < 3000, JSON.stringify(cur));
  h.S.cardSeconds = 3;
  const real = Date.now;
  Date.now = () => real() + 3500;
  const over = await h.get("/card");
  Date.now = real;
  check("carte finie : rien à reprendre", over.card === null);
  const c2 = h.sent.filter(([ev]) => ev === "raid").slice(-2).map(([, d]) => d.sound);
  check("son selon la taille du raid", c2.join() === "/media/petit.mp3,/media/gros.mp3", c2);
  h.S.minViewers = 5;
  await h.raid("9", 3);
  check("petit raid sous le minimum : ignoré", h.files["history.json"].length === 5);
  await h.emit("channel.raid", { _test: true, from_broadcaster_user_id: "1", from_broadcaster_user_name: "Test", from_broadcaster_user_login: "test", viewers: 10 });
  check("raid de test : carte, pas de message ni d'historique", h.sent.at(-1)[0] === "raid" && h.said.length === 4 && h.files["history.json"].length === 5);
  const hist = await h.get("/history");
  check("historique : raids reçus avec le nombre de fois, fidèles", hist.received[0].raider === "U8" && hist.received.find((x) => x.raider === "U5").fois === 2 && hist.fideles[0].raider === "U5" && hist.fideles[0].fois === 2, JSON.stringify(hist.fideles));

  // --- Shoutouts : file, limite de Twitch ----------------------------------------------------------------
  h = fakeHark({ settings: { shoutoutDelay: 0 } });
  await h.raid("11", 10); await h.raid("12", 10); await h.raid("13", 10);
  await wait(30);
  check("trois raids proches : un seul shoutout tout de suite, les autres attendent", h.so().join() === "11" && (await h.get("/state")).soQueue.length === 2, h.so());
  check("accueil : shoutouts en attente", h.home.at(-1).some((c) => c.label === "Shoutouts en attente" && c.value === "2"));
  await wait(400);
  check("puis un toutes les « 2 minutes », aucun perdu", h.so().join() === "11,12,13", h.so());
  check("même chaîne dans l'heure : refusée", (await h.post("/shoutout", { id: "11" })).status === 409);
  h = fakeHark({ settings: { shoutoutDelay: 0, soText: "Allez voir {raider} ({game})" }, soFail: 403 });
  await h.raid("21", 10);
  await wait(30);
  check("shoutout officiel refusé : message à la place", h.said.includes("Allez voir U21 (Celeste)"), h.said);
  h = fakeHark({ settings: { shoutoutDelay: 0 }, soFail: 429 });
  await h.raid("22", 10);
  await wait(30);
  check("Twitch demande d'attendre (429) : remis en tête de file", (await h.get("/state")).soQueue[0]?.id === "22");

  // --- !so ------------------------------------------------------------------------------------------------------
  h = fakeHark({ settings: { shoutoutEnabled: false }, users: { 31: { id: "31", login: "amie", display_name: "Amie", created_at: "2020-01-01T00:00:00Z" }, 32: { id: "32", login: "pote", display_name: "Pote", created_at: "2020-01-01T00:00:00Z" } } });
  check("commande !so annoncée au plugin Commandes", h.commands.at(-1)[0]?.name === "!so" && h.commands.at(-1)[0].permission === "moderator");
  await h.chat("!so @amie");
  check("!so d'un viewer : ignoré", h.so().length === 0);
  await h.chat("!so @amie", "9", ["moderator"]);
  await wait(20);
  await h.chat("!so pote", "9", ["moderator"]);
  await wait(20);
  check("!so d'un modo : shoutout, le suivant attend son tour avec un message", h.so().join() === "31" && /Pote dans 1 min/.test(h.said.at(-1)), JSON.stringify([h.said, h.logs, h.so()]));
  await h.chat("!so inconnu", "9", ["moderator"]);
  check("!so chaîne introuvable : message", /introuvable/.test(h.said.at(-1)));

  // --- Raid lancé depuis Hark! -----------------------------------------------------------------------------------
  h = fakeHark({ settings: { raidOutText: "On part chez {cible} !" } });
  let r = await h.post("/raid", { id: "41" });
  const post = h.helix.find(([m, u]) => m === "POST" && u.startsWith("/raids"));
  check("raid lancé : bonne chaîne, message, compte à rebours", post?.[1] === "/raids?from_broadcaster_id=100&to_broadcaster_id=41" && h.said[0] === "On part chez U41 !" && h.sent.some(([ev, d]) => ev === "countdown" && d.name === "U41"));
  check("accueil : raid en préparation avec Annuler", r.json.pending.name === "U41" && h.home.at(-1)[0].buttons[0].action === "cancel");
  await h.handlers["home:action"]("cancel");
  await wait(10);
  check("annulé depuis l'accueil", h.helix.some(([m, u]) => m === "DELETE" && u === "/raids?broadcaster_id=100") && !(await h.get("/state")).pending && h.sent.filter(([ev]) => ev === "countdown").at(-1)[1] === null);
  await h.post("/raid", { id: "41" });
  h.emit("channel.raid.out", { to_broadcaster_user_id: "41", to_broadcaster_user_login: "u41", to_broadcaster_user_name: "U41", viewers: 20 });
  check("raid parti : compte à rebours caché, raid gardé dans l'historique", !(await h.get("/state")).pending && h.files["out.json"][0].name === "U41");
  check("chaîne invalide : refusée", (await h.post("/raid", { id: "x; rm" })).status === 400);
  h = fakeHark({ raidFail: 400 });
  r = await h.post("/raid", { id: "41" });
  check("Twitch refuse le raid : message clair, rien dans le chat", r.status === 409 && /pas en live/.test(r.text) && !h.said.length);
  h = fakeHark({ scopes: [] });
  r = await h.post("/raid", { id: "41" });
  check("sans l'autorisation : rien n'est tenté", r.status === 409 && /reconnecte/.test(r.text) && !h.helix.some(([m]) => m === "POST"));

  // --- Suggestions --------------------------------------------------------------------------------------------------
  h = fakeHark({ streams: [{ user_id: "5", user_login: "u5", user_name: "U5", game_id: "77", viewer_count: 30 }, { user_id: "100", user_login: "moi", user_name: "Moi", game_id: "77" }, { user_id: "6", user_login: "u6", user_name: "U6", game_id: "77" }],
    files: { "history.json": [{ id: "5", raider: "U5", login: "u5", viewers: 1, at: "x" }, { id: "5", raider: "U5", login: "u5", viewers: 1, at: "x" }, { id: "6", raider: "U6", login: "u6", viewers: 1, at: "x" }] } });
  let s = (await h.getq("/suggest", { kind: "habitues" })).json;
  check("habitués en live, du plus fidèle au moins fidèle", s.map((x) => x.name + x.raids).join() === "U52,U61", JSON.stringify(s));
  s = (await h.getq("/suggest", { kind: "jeu" })).json;
  check("même jeu et même langue, sans moi", s.map((x) => x.name).join() === "U5,U6" && h.helix.some(([, u]) => u.includes("game_id=77&language=fr")));
  s = (await h.getq("/suggest", { kind: "recherche", q: "amie" })).json;
  check("recherche de chaînes en live, sans moi", s.map((x) => x.name).join() === "Amie" && h.helix.some(([, u]) => u.includes("query=amie&live_only=true")));

  // --- Mode protection ------------------------------------------------------------------------------------------------
  const young = new Date(Date.now() - 2 * DAY).toISOString();
  h = fakeHark({ settings: { protectEnabled: true, shoutoutEnabled: false, welcomeEnabled: false, protectMinutes: 1 }, users: { 51: { id: "51", login: "neuf", display_name: "Neuf", created_at: young } } });
  await h.raid("51", 20);
  await wait(20);
  check("raideur au compte tout neuf : mode followers et message", h.chatSettings.follower_mode === true && h.said.at(-1).startsWith("🛡️") && (await h.get("/state")).protection);
  await wait(500);
  check("au bout de la durée : mode followers retiré", h.chatSettings.follower_mode === false && !(await h.get("/state")).protection);

  const users = {};
  for (let i = 60; i < 70; i++) users[i] = { id: String(i), login: "c" + i, display_name: "C" + i, created_at: i < 67 ? young : "2019-01-01T00:00:00Z" };
  h = fakeHark({ settings: { protectEnabled: true, shoutoutEnabled: false, welcomeEnabled: false }, users });
  await h.raid("52", 20);
  for (let i = 60; i < 70; i++) await h.chat("salut", String(i));
  await wait(150);
  check("premiers messages surtout de comptes neufs (7 sur 10) : protection", h.chatSettings.follower_mode === true);
  h = fakeHark({ settings: { protectEnabled: true, shoutoutEnabled: false, welcomeEnabled: false, protectShare: 80 }, users });
  await h.raid("52", 20);
  for (let i = 60; i < 70; i++) await h.chat("salut", String(i));
  await wait(150);
  check("sous le seuil choisi (80 %) : rien", h.chatSettings.follower_mode === false);
  h = fakeHark({ settings: { protectEnabled: true, shoutoutEnabled: false, welcomeEnabled: false }, users, chatSettings: { follower_mode: true } });
  await h.raid("51", 20).catch(() => {});
  await h.raid("52", 20);
  for (let i = 60; i < 70; i++) await h.chat("salut", String(i));
  await wait(150);
  check("chat déjà en mode followers : Hark! n'y touche pas", !h.helix.some(([m]) => m === "PATCH") && h.logs.some((l) => l.includes("déjà en mode followers")));
  h = fakeHark({ settings: { protectEnabled: false, shoutoutEnabled: false, welcomeEnabled: false }, users: { 51: { id: "51", login: "neuf", display_name: "Neuf", created_at: young } } });
  await h.raid("51", 20);
  check("protection coupée : rien", !h.helix.some(([m]) => m === "PATCH"));

  // --- Pages -----------------------------------------------------------------------------------------------------------
  const fs = require("fs");
  const icons = fs.readFileSync(require.resolve("../server/assets/core/icons.css"), "utf8");
  const page = fs.readFileSync(require.resolve("../plugins/raids/public/panel.js"), "utf8") + fs.readFileSync(require.resolve("../plugins/raids/public/panel.html"), "utf8");
  const used = [...page.matchAll(/data-icon(?:": |=)"([\w-]+)"/g)].map((m) => m[1]);
  check("icônes du panel présentes dans le cœur", used.length >= 3 && used.every((i) => icons.includes(`"${i}"`)), used.filter((i) => !icons.includes(`"${i}"`)).join());

  stops.forEach((x) => x());
  finish();
})();
