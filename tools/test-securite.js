// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Sécurité du chat (avec un faux « hark » et un faux Twitch : personne n'est effacé, exclu ni banni sur
// la vraie chaîne) : reconnaissance des propos, sanctions, mode essai, fin du live, forteresse, attaques, confidentialité.
//   node tools/test-securite.js

const plugin = require("../plugins/securite/main.js");
const manifest = require("../plugins/securite/plugin.json");
const F = require("../plugins/securite/filtres.js");
const LISTS = require("../plugins/securite/listes.js");
const template = require("../server/assets/core/template.js");
const { check, finish, interrupted, wait, until } = require("./test-lib");

Object.assign(plugin.T, { second: 1000, minute: 400, lookup: 10, publish: 5, say: 0, retry: 60, save: 5 });
const ALL = ["moderator:manage:chat_settings", "moderator:manage:chat_messages", "moderator:manage:banned_users", "moderator:manage:warnings"];
const DAY = 86400000;
const OPEN = { follower_mode: false, follower_mode_duration: null, slow_mode: false, slow_mode_wait_time: null, subscriber_mode: false, emote_mode: false, unique_chat_mode: false };
const stops = [];
let msgId = 0;
function fakeHark({ settings = {}, files = {}, scopes = ALL, chat = {}, ages = {}, live = false, fail = {} } = {}) {
  const S = { ...manifest.settings, trial: false, ...settings }, routes = {}, handlers = {}, said = [], sent = [], helix = [], logs = [], home = [];
  const tw = { chat: { ...OPEN, ...chat }, live, fail };
  const hark = {
    settings: { get: () => S },
    storage: { read: (f, def) => (f in files ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    twitch: {
      broadcaster: { id: "100", login: "moi", scopes },
      helix: async (m, url, body) => {
        const path = url.split("?")[0], q = new URLSearchParams(url.split("?")[1] || "");
        if (!manifest.permissions.helix.includes(`${m} ${path}`)) throw new Error("Route non autorisée : " + m + " " + path);
        if (path !== "/streams" && m !== "GET") helix.push({ m, path, q: Object.fromEntries(q), body });
        const code = tw.fail[`${m} ${path}`];
        if (code) throw Object.assign(new Error("Helix -> " + code), { status: code });
        if (path === "/streams") return { data: tw.live ? [{}] : [] };
        if (path === "/users") return { data: q.getAll("id").map((id) => ({ id, created_at: new Date(Date.now() - (ages[id] ?? 900) * DAY).toISOString() })) };
        if (path === "/chat/settings") { if (m === "PATCH") Object.assign(tw.chat, body); return { data: [{ ...tw.chat }] }; }
        return null;
      },
    },
    chat: { send: async (t) => { said.push(t); }, commands: () => {} },
    template,
    home: { set: (c) => home.push(c) },
    broadcast: (ev, d) => sent.push([ev, d]),
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
    on: (ev, fn) => { handlers[ev] = fn; },
    log: (...a) => logs.push(a.join(" ")),
  };
  const started = plugin.start(hark);
  stops.push(started.stop);
  const emit = (ev, e = {}) => handlers["twitch:" + ev](e);
  const say = async (text, { id = "9", badges = [], test, ...extra } = {}) => {
    emit("channel.chat.message", { message_id: "m" + ++msgId, broadcaster_user_id: "100", chatter_user_id: id, chatter_user_login: "v" + id, chatter_user_name: "V" + id, message: { text }, badges: badges.map((b) => ({ set_id: b })), ...(test ? { _test: true } : {}), ...extra });
    await wait(1);
  };
  const post = async (r, json) => routes["POST " + r]({ json, query: {} });
  const state = async () => (await routes["GET /state"]({ query: {} })).json;
  const calls = (path, m) => helix.filter((x) => x.path === path && (!m || x.m === m));
  return { S, files, tw, said, sent, helix, logs, home, emit, say, post, state, calls, handlers, get: async (r) => (await routes["GET " + r]({ query: {} })).json, last: async () => (await state()).journal[0], stop: started.stop };
}

(async () => {
  // --- Reconnaissance ------------------------------------------------------------------------------------------
  const m = F.matcher(["patate", "con", "gros nul", "patat*"], ["patate douce"]);
  const hit = (...l) => l.filter((t) => !m.find(t)), miss = (...l) => l.filter((t) => m.find(t));
  const missed = hit("PATATE", "p4t4te !", "paaaatate", "p.a.t.a.t.e", "p a t a t e", "pàtâté", "рatate", "pa\u200btate", "patates", "gros    nul", "gros, nul", "patatoïde");
  check("mots : majuscules, accents, chiffres, lettres répétées, séparées, cachées ou d'un autre alphabet", !missed.length, missed);
  const wrong = miss("concon le lapin", "c'on y va", "connexion", "un icon", "gros. Il est nul", "patate douce", "content");
  check("mots : entiers seulement, et les mots permis ne comptent pas", !wrong.length, wrong);
  check("mots : « (hors jeu) », « .* » et une lettre seule ne cassent rien", F.matcher(["(", ".*", "a", "*"]).find("a ( b") === null);
  const t0 = Date.now(), all = F.matcher(Object.values(LISTS).flat());
  for (let i = 0; i < 100; i++) { all.find("a".repeat(250) + " b c d ".repeat(35)); all.find("pa ".repeat(160)); }
  check("mots : un message piégé est lu vite", Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
  const sane = ["Le Monténégro c'est beau", "je suis en pleine négociation", "bitcoin", "tu vas mourir au prochain boss", "pédestre", "un pédalo", "la suite demain", "best viewers ever", "je débute", "on dispute la finale", "réputé", "Pekin", "c'est incompétent"]
    .filter((t) => all.find(t));
  check("listes fournies : pas de fausse alerte sur des phrases banales", !sane.length, sane);
  const caught = ["Cheap viewers on site.com", "FDP", "kys", "espèce de c0nn4rd"].filter((t) => !all.find(t));
  check("listes fournies : les cas connus sont pris", !caught.length, caught);
  const links = { "va voir https://evil.ru/x": "evil.ru", "bit.ly/abc": "bit.ly", "evil(dot)com": "evil.com", "www.truc.de": "truc.de", "EVIL.COM": "evil.com", "oui.ca va": "", "merci.de rien": "", "ok...net": "", "node.js": "", "http://a@evil.ru:80/": "evil.ru" };
  const badLinks = Object.entries(links).filter(([t, h]) => (F.links(t)[0] || "") !== h).map(([t]) => `${t} → ${F.links(t)}`);
  check("liens : reconnus, sans confondre une phrase sans espace", !badLinks.length, badLinks);
  check("liens : un site permis vaut pour ses sous-domaines, pas pour ses imitations", F.allowedHost("clips.twitch.tv", ["twitch.tv"]) && !F.allowedHost("faketwitch.tv", ["twitch.tv"]) && !F.allowedHost("twitch.tv.evil.ru", ["twitch.tv"]));
  check("coordonnées : téléphone, e-mail et IP, pas un score ni une version", F.contact("06 12 34 56 78") && F.contact("+33612345678") && F.contact("a.b@mail.fr") && F.contact("82.64.1.2") && !F.contact("score 061234567890") && !F.contact("v1.2.3"));

  // --- Sanctions ---------------------------------------------------------------------------------------------------
  let h = fakeHark({ files: { "listes.json": { words: ["patate"] } } });
  await h.say("salut tout le monde");
  check("message normal : rien", !h.helix.length && !(await h.state()).journal.length);
  await h.say("sale PATATE");
  let del = h.calls("/moderation/chat")[0];
  check("mot interdit : ce message effacé, et lui seul", del?.m === "DELETE" && del.q.message_id === "m" + msgId && del.q.broadcaster_id === "100" && del.q.moderator_id === "100");
  check("mot interdit : noté dans le journal, streamer prévenu", (await h.last()).status === "effacé" && (await h.last()).label === "mot interdit" && !(await h.last()).seen && h.sent.some(([ev]) => ev === "alert"));
  check("mot interdit : expliqué dans le chat sans répéter le mot", h.said[0] === "@V9 message retiré (mot interdit).", h.said);
  await wait(20);
  check("accueil : carte d'alerte avec Vu et Exclure", h.home.at(-1)[1]?.buttons.map((b) => b.label).join() === "Vu,Exclure" && h.home.at(-1).every((c) => c.sub.length <= 80));
  check("confidentialité : rien du message dans le flux lisible par toutes les pages", !JSON.stringify(h.sent).includes("PATATE") && !JSON.stringify(h.S).includes("patate"));
  await h.say("patate"); await h.say("patate !");
  check("récidive : exclusion au bout de 3 messages retirés", h.calls("/moderation/bans", "POST")[0]?.body.data.duration === 600 && (await h.last()).escalated);
  const banned = (await h.last()).id;
  check("pardonner : exclusion levée", !(await h.post("/journal", { id: banned, what: "pardon" })).status && h.calls("/moderation/bans", "DELETE")[0]?.q.user_id === "9" && (await h.state()).journal[0].status === "pardonné");
  await h.post("/journal", { id: banned, what: "trust" });
  const before = h.helix.length;
  await h.say("patate"); await h.say("patate", { id: "5", badges: ["moderator"] }); await h.say("patate", { id: "100" });
  await h.say("patate", { id: "6", source_broadcaster_user_id: "777" });
  check("jamais filtrés : confiance, modérateurs, streamer, viewers d'une chaîne en chat partagé", h.helix.length === before);
  await h.say("patate", { id: "t", test: true });
  check("message de test : noté, mais rien sur Twitch ni dans le chat", h.helix.length === before && (await h.last()).status === "test" && (await h.post("/journal", { id: (await h.last()).id, what: "ban" })).status === 400 && h.helix.length === before);
  await h.say("voir evil.ru", { id: "20" }); await h.say("voir evil.ru", { id: "21", badges: ["vip"] }); await h.say("https://www.youtube.com/x", { id: "22" });
  check("liens : effacés, sauf VIP et sites permis", h.helix.length === before + 1 && (await h.last()).found === "evil.ru");
  await h.say("patate", { id: "21", badges: ["vip"] });
  check("propos interdits : comptent aussi pour un VIP", h.helix.length === before + 2);
  await h.say("!permettre @V20", { id: "5", badges: ["moderator"] }); await h.say("evil.ru/ok", { id: "20" });
  check("!permettre : le lien passe", h.helix.length === before + 2 && h.said.some((t) => t.includes("@v20")));
  await h.say("!permettre @V22", { id: "20" }); await h.say("evil.ru/ok", { id: "22" });
  check("!permettre : réservé aux modérateurs", h.helix.length === before + 3);

  h = fakeHark({ settings: { trial: true }, files: { "listes.json": { words: ["patate"] } } });
  await h.say("patate");
  check("mode essai : signalé, mais ni effacé ni annoncé", !h.helix.length && !h.said.length && (await h.last()).status === "essai");
  await h.post("/journal", { id: (await h.last()).id, what: "delete" });
  check("mode essai : le bouton Effacer agit", h.calls("/moderation/chat").length === 1 && (await h.last()).status === "effacé");
  check("mode essai : c'est le réglage de départ, et rien ne ferme le chat tout seul", manifest.settings.trial === true && manifest.settings.closeMode === "none");

  h = fakeHark({ settings: { wordsAction: "warn", insultAction: "ban" }, files: { "listes.json": { words: ["patate"] } } });
  await h.say("patate");
  check("avertir : message effacé et avertissement de Twitch", h.calls("/moderation/chat").length === 1 && h.calls("/moderation/warnings")[0]?.body.data.user_id === "9" && !!h.calls("/moderation/warnings")[0].body.data.reason);
  await h.say("connard", { id: "8" });
  check("bannir : sans durée", h.calls("/moderation/bans")[0]?.body.data.user_id === "8" && !("duration" in h.calls("/moderation/bans")[0].body.data));
  h.tw.fail["DELETE /moderation/chat"] = 403;
  await h.say("patate", { id: "7" });
  check("refus de Twitch : dit dans le journal", (await h.last()).status === "échec" && /reconnecte/.test((await h.last()).error));

  h = fakeHark({ scopes: [], files: { "listes.json": { words: ["patate"] } } });
  await h.say("patate");
  check("autorisation manquante : expliqué, sans appel à Twitch", !h.helix.length && (await h.last()).status === "échec" && (await h.state()).missing.length === 4);

  h = fakeHark();
  await h.say("patate");
  check("infos privées : pas encore là", !h.helix.length);
  const sec = await h.post("/secrets", { add: "12 rue des Lilas" });
  await h.say("il habite 12, RUE DES LILAS !");
  const line = await h.last();
  check("infos privées : message effacé", line.label === "info privée" && h.calls("/moderation/chat").length === 1);
  check("infos privées : jamais relues ni montrées nulle part", sec.json.secrets === 1 && !/lilas/i.test(JSON.stringify([sec, await h.get("/lists"), await h.state(), h.sent, h.home, h.logs, h.said, (await h.post("/try", { text: "12 rue des lilas" })).json])));
  await wait(20);
  check("infos privées : gardées dans un fichier hors des sauvegardes, pas dans le journal", "prive.secret.json" in h.files && !/lilas/i.test(JSON.stringify({ ...h.files, "prive.secret.json": 0 })));

  h = fakeHark({ settings: { capsAction: "delete", emotesAction: "delete", emotesMax: 3 } });
  for (let i = 0; i < 4; i++) await h.say("gg les amis");
  check("spam : 4 fois le même message", h.calls("/moderation/chat").length === 1 && (await h.last()).label === "message répété");
  for (let i = 0; i < 8; i++) await h.say("truc " + "abcdefgh"[i], { id: "3" });
  check("spam : plus de 7 messages en 10 s", h.calls("/moderation/chat").length === 2 && (await h.last()).label === "trop de messages");
  await h.say("POURQUOI TU CRIES COMME ÇA", { id: "4" }); await h.say("GG WP", { id: "4" });
  check("spam : majuscules, sauf les messages courts", h.calls("/moderation/chat").length === 3);
  await h.say("😂😂😂😂", { id: "2" });
  check("spam : emotes", h.calls("/moderation/chat").length === 4 && (await h.last()).label === "trop d'emotes");
  const tryIt = (text) => h.post("/try", { text }).then((r) => r.json);
  check("essayer un message : réponse sans rien noter", (await tryIt("va voir evil.ru")).label === "lien" && (await tryIt("bonjour")).hit === false && (await h.state()).journal.length === 4);

  plugin.T.second = 4;
  // --- Fin du live ------------------------------------------------------------------------------------------------------
  h = fakeHark({ settings: { closeMode: "follow", closeFollowMinutes: 30, closeDelay: 10, msgClosed: "À bientôt !" }, chat: { slow_mode: true, slow_mode_wait_time: 5 } });
  h.emit("stream.online");
  h.emit("stream.offline", { _test: true });
  await wait(80);
  check("fin de live de test : le chat ne change pas", !h.helix.length);
  h.emit("stream.offline"); await wait(15); h.emit("stream.online"); await wait(80);
  check("coupure courte : le chat reste ouvert", !h.helix.length);
  h.emit("stream.offline");
  await until(() => h.tw.chat.follower_mode, 2000);
  check("fin du live : followers seulement, le reste ne bouge pas", h.tw.chat.follower_mode_duration === 30 && Object.keys(h.calls("/chat/settings")[0].body).join() === "follower_mode,follower_mode_duration" && h.said.includes("À bientôt !"));
  h.emit("stream.online");
  await until(() => !h.tw.chat.follower_mode, 2000);
  check("live suivant : comme avant", !h.tw.chat.follower_mode && h.tw.chat.slow_mode && !(await h.state()).closed);

  h = fakeHark({ settings: { closeMode: "subs", closeDelay: 0 }, files: { "modes.json": { live: true } } });
  await until(() => h.tw.chat.subscriber_mode, 2000);
  check("live fini pendant que Hark! était fermé : chat fermé au retour", h.tw.chat.subscriber_mode);
  const files = h.files;
  h.stop();
  h = fakeHark({ settings: { closeMode: "subs" }, files, chat: h.tw.chat, live: true });
  await until(() => !h.tw.chat.subscriber_mode, 2000);
  check("live commencé pendant que Hark! était fermé : chat remis comme avant", !h.tw.chat.subscriber_mode);

  h = fakeHark({ settings: { closeMode: "follow", closeFollowMinutes: 0 }, chat: { follower_mode: true, follower_mode_duration: 60 } });
  await h.post("/action", { action: "close" }); await h.post("/action", { action: "reopen" });
  check("mode déjà plus strict : jamais assoupli, gardé ensuite", h.tw.chat.follower_mode && h.tw.chat.follower_mode_duration === 60 && !h.calls("/chat/settings").length);

  // --- Forteresse et attaques ---------------------------------------------------------------------------------------------
  h = fakeHark({ settings: { closeMode: "follow" }, chat: { emote_mode: true } });
  await h.post("/action", { action: "fort" });
  check("forteresse : followers depuis 10 min, mode lent, messages uniques", h.tw.chat.follower_mode_duration === 10 && h.tw.chat.slow_mode_wait_time === 10 && h.tw.chat.unique_chat_mode && h.tw.chat.emote_mode && h.said.length === 1);
  await h.post("/action", { action: "close" }); await h.post("/action", { action: "peace" });
  check("forteresse levée pendant que le chat est fermé : reste followers seulement", h.tw.chat.follower_mode && h.tw.chat.follower_mode_duration === 0 && !h.tw.chat.slow_mode && !h.tw.chat.unique_chat_mode);
  h.tw.chat.slow_mode = true; h.tw.chat.slow_mode_wait_time = 7;
  await h.post("/action", { action: "reopen" });
  check("tout levé : modes d'avant, et un changement fait à la main est gardé", !h.tw.chat.follower_mode && h.tw.chat.slow_mode_wait_time === 7 && h.tw.chat.emote_mode);
  await h.say("!forteresse 1", { id: "9" });
  check("!forteresse : pas pour un viewer", !(await h.state()).fort);
  await h.say("!forteresse 1", { id: "5", badges: ["moderator"] });
  check("!forteresse : pour un modérateur", !!(await h.state()).fort);
  await until(async () => !(await h.state()).fort, 3000); await wait(20);
  check("forteresse : finit toute seule", !(await h.state()).fort && !h.tw.chat.unique_chat_mode);
  h.tw.fail["GET /chat/settings"] = 500;
  await h.post("/action", { action: "fort" });
  check("panne de Twitch : expliquée", !!(await h.state()).modeError);
  delete h.tw.fail["GET /chat/settings"];
  await until(() => h.tw.chat.unique_chat_mode, 2000);
  check("panne de Twitch : nouvel essai tout seul", h.tw.chat.unique_chat_mode && !(await h.state()).modeError);

  h = fakeHark({ ages: { a1: 0, a2: 1, a3: 2, a4: 0, a5: 3 } });
  for (const id of ["a1", "a2"]) await h.say("coucou de " + id, { id });
  await until(async () => (await h.state()).journal.length === 2, 2000);
  check("compte récent : signalé au premier message, rien de plus", (await h.state()).journal.every((e) => e.label === "compte récent" && e.status === "signalé") && !h.helix.length);
  for (const id of ["a3", "a4", "a5", "vieux"]) await h.say("coucou de " + id, { id });
  await until(() => h.tw.chat.follower_mode, 2000);
  check("5 comptes récents en même temps : attaque, forteresse", h.tw.chat.follower_mode && (await h.state()).journal.some((e) => e.kind === "attack" && e.level === "high"));

  h = fakeHark({ settings: { trial: true, followBurst: 10 } });
  for (let i = 0; i < 10; i++) h.emit("channel.follow", { _test: true });
  check("follows de test : pas une attaque", !(await h.state()).journal.length);
  for (let i = 0; i < 25; i++) h.emit("channel.follow", { user_id: String(i) });
  await wait(30);
  check("vague de follows : une seule alerte, et pas de forteresse en mode essai", (await h.state()).journal.length === 1 && !h.helix.length);

  // --- Accueil, panel -----------------------------------------------------------------------------------------------------------
  await h.handlers["home:action"]("fort");
  await wait(20);
  check("accueil : bouton Forteresse", h.tw.chat.follower_mode && h.home.at(-1)[0].value === "Forteresse");
  await h.post("/action", { action: "clear" });
  check("vider le chat : demandé sans identifiant de message, une seule fois", h.calls("/moderation/chat").length === 1 && !("message_id" in h.calls("/moderation/chat")[0].q));
  const saved = (await h.post("/lists", { words: "a b\n\na b\n  truc  " })).json.words;
  check("listes : lignes vides et doublons retirés", saved.join("|") === "a b|truc", saved);
  check("réglages : chaque filtre a son action", Object.keys(plugin.FILTERS).every((k) => manifest.settings[k + "Action"]));
  for (const s of stops) s();
  finish();
})().catch(interrupted);
