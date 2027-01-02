// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin « Infos de stream » (plugins/infos-stream/main.js) avec une fausse API Twitch :
// lecture des infos, recherche (jaquette, spectateurs estimés), tags populaires sans doublons de majuscules,
// enregistrement (seuls les champs changés partent, saisies refusées avant Twitch), erreurs de Twitch en clair,
// autorisation manquante, et changement fait ailleurs relayé aux pages.
//   node tools/test-infos-stream.js

const { check, finish, interrupted } = require("./test-lib");

const SCOPE = "channel:manage:broadcast";
const channel = {
  broadcaster_id: "42", broadcaster_login: "streameur", broadcaster_language: "fr", game_id: "27471", game_name: "Minecraft",
  title: "Mon titre", tags: ["Français", "chill"], content_classification_labels: ["ProfanityVulgarity"], is_branded_content: false,
};
const calls = [];
let patchError = null;
// Jeux de la fausse recherche, dans l'ordre où Twitch les donne. hidden : la recherche l'oublie, le nom exact le trouve.
let namesDown = false;
const catalog = [
  ...["Resident Evil 2", "RESIDENT EVIL: requiem", "Resident Evil Village", "Resident Evil 4", "Resident Evil 3: Nemesis", "RESIDENT EVIL 7 biohazard",
    "Resident Evil 4", "Resident Evil 2", "Resident Evil 5", "Resident Evil: Revelations"].map((name, i) => ({ name, v: 3000 - i * 100 })),
  ...Array.from({ length: 30 }, (_, i) => ({ name: "Autre jeu " + (i + 100), v: 9000 })),
  { name: "Resident Evil 6", v: 1 }, { name: "Resident Evil 64", v: 500 }, { name: "Pokémon Écarlate", v: 5 }, { name: "Le Cœur du Dragon", v: 2 },
  { name: "Assassin's Creed", v: 4 }, { name: "ELDEN RING™", v: 6 }, { name: "Fortnite", v: 8000 }, { name: "Fort Triumph", v: 1 },
  { name: "Final Fantasy VI", v: 3 }, { name: "Jeu Oublié IV", v: 0, hidden: true }, { name: "Jeu en Panne", broken: true }, { name: "C++", v: 700 }, { name: "C", v: 1 },
].map((g, i) => ({ id: String(5000 + i), box_art_url: "https://cdn/b/x-52x72.jpg", ...g }));
async function helix(method, route, body) {
  calls.push({ method, route, body });
  const u = new URL("https://x" + route);
  if (method === "GET" && u.pathname === "/channels") return { data: [{ ...channel }] };
  if (method === "GET" && u.pathname === "/games/top") return { data: [{ name: "Counter-Strike" }, { name: "Minecraft" }, { name: "Dead by Daylight" }] };
  if (method === "GET" && u.pathname === "/games" && u.searchParams.has("name")) {
    if (namesDown) throw new Error("Helix GET /games -> 500 : {}");
    const names = u.searchParams.getAll("name"); // Twitch : nom exact, majuscules comprises
    return { data: catalog.filter((g) => names.includes(g.name)) };
  }
  if (method === "GET" && u.pathname === "/games") return { data: [{ id: u.searchParams.get("id"), name: "Minecraft", box_art_url: "https://cdn/b/27471-{width}x{height}.jpg" }] };
  if (method === "GET" && u.pathname === "/content_classification_labels") {
    return { data: ["DebatedSocialIssuesAndPolitics", "MatureGame", "ProfanityVulgarity"].map((id) => ({ id, name: "N-" + id, description: "D" })) };
  }
  if (method === "GET" && u.pathname === "/search/categories" && u.searchParams.get("query") !== "mine") {
    return { data: catalog.filter((g) => !g.hidden).slice(0, Number(u.searchParams.get("first"))) };
  }
  if (method === "GET" && u.pathname === "/search/categories") {
    return { data: [{ id: "9", name: "Petit jeu", box_art_url: "https://cdn/b/9-52x72.jpg" }, { id: "27471", name: "Minecraft", box_art_url: "https://cdn/b/27471-52x72.jpg" }] };
  }
  if (method === "GET" && u.pathname === "/streams") {
    const g = u.searchParams.get("game_id");
    if (g === "27471") {
      return { data: Array.from({ length: 100 }, (_, i) => ({ viewer_count: 10, tags: i % 3 ? ["minecraft", "English", "Vtuber", "SMP", "CS2"] : ["Minecraft", "chill", "Survie"] })), pagination: { cursor: "x" } };
    }
    const known = catalog.find((x) => x.id === g);
    if (known) {
      if (known.broken) throw new Error("Helix GET /streams -> 500 : {}");
      return { data: [{ viewer_count: known.v, tags: [] }] };
    }
    if (g === "9") return { data: [{ viewer_count: 3, tags: [] }, { viewer_count: 4, tags: [] }], pagination: { cursor: "y" } };
    // Ensemble de Twitch : « chill » partout, « Survie » nulle part.
    return { data: Array.from({ length: 100 }, () => ({ viewer_count: 1, tags: ["chill", "English"] })) };
  }
  if (method === "PATCH" && u.pathname === "/channels") {
    if (patchError) throw new Error(patchError);
    if (body.title) channel.title = body.title;
    if (body.game_id !== undefined) channel.game_id = body.game_id;
    if (body.tags) channel.tags = body.tags;
    return null;
  }
  throw new Error(`Helix ${method} ${route} -> 404 : {}`);
}

const routes = {};
const handlers = {};
const broadcasts = [];
const files = {};
let obsNow = "Jeu";
let gameNow = null;
let broadcaster = { id: "42", login: "streameur", scopes: [SCOPE] };
const hark = {
  id: "infos-stream",
  log: () => {},
  on: (n, fn) => { handlers[n] = fn; },
  broadcast: (e, d) => broadcasts.push({ e, d }),
  http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
  twitch: { get broadcaster() { return broadcaster; }, helix },
  storage: { read: (n, d) => (n in files ? JSON.parse(files[n]) : d), write: (n, v) => { files[n] = JSON.stringify(v); } },
  obs: {
    game: async () => gameNow,
    status: async () => ({ connected: true, scene: obsNow }),
    scenes: async () => ({ current: obsNow, scenes: ["Jeu", "Discussion", "Pause"] }),
  },
};

(async () => {
  require("../plugins/infos-stream/main.js").start(hark);
  const { gameNames, gameKey } = require("../plugins/infos-stream/main.js");
  for (const [exe, title, want] of [["javaw.exe", "Minecraft* 1.21.4 - Solo", "Minecraft"], ["Cyberpunk2077.exe", "Cyberpunk 2077 (C) 2020 by CD Projekt RED", "Cyberpunk 2077"],
    ["League of Legends.exe", "League of Legends (TM) Client", "League of Legends"], ["eldenring.exe", "ELDEN RING™", "ELDEN RING"], ["cs2.exe", "Counter-Strike 2", "Counter-Strike 2"],
    ["bg3_dx11.exe", "Baldur's Gate 3 (1920x1080) - (DX11) - (6 + 6 WT)", "Baldur's Gate 3"], ["HogwartsLegacy-Win64-Shipping.exe", "", "Hogwarts Legacy"]]) {
    check(`jeu lancé : « ${title || exe} » donne « ${want} »`, gameNames({ exe, title }).includes(want), gameNames({ exe, title }));
  }
  check("jeu lancé : « Portal 2 » n'est jamais réduit à « Portal »", !gameNames({ exe: "portal2.exe", title: "Portal 2" }).includes("Portal"));
  check("jeu lancé : un programme commun à plusieurs jeux se reconnaît au titre", gameKey({ exe: "javaw.exe", title: "Minecraft 1.21 - Solo" }) === gameKey({ exe: "javaw.exe", title: "Minecraft* 1.20.1 - Multi" })
    && gameKey({ exe: "javaw.exe", title: "Autre jeu" }) !== gameKey({ exe: "javaw.exe", title: "Minecraft" }) && gameKey({ exe: "Jeu.exe", title: "a" }) === gameKey({ exe: "jeu.EXE", title: "b" }));
  const get = (r, query = {}) => routes["GET " + r]({ query });
  const post = (r, json) => routes["POST " + r]({ json });

  let r = await get("/state");
  check("état : connecté et modifiable", r.json.connected && r.json.canEdit === true);
  check("état : titre, catégorie avec jaquette, tags, classification", r.json.info.title === "Mon titre" && r.json.info.game.name === "Minecraft"
    && r.json.info.game.boxArt === "https://cdn/b/27471-{width}x{height}.jpg" && r.json.info.tags.length === 2 && r.json.info.labels[0] === "ProfanityVulgarity");
  check("état : noms des classifications en français demandés", calls.some((c) => c.route === "/content_classification_labels?locale=fr-FR"));

  r = await get("/search", { q: "mine" });
  const [mc, small] = r.json.results;
  check("recherche : les plus regardées d'abord", r.json.results[0].name === "Minecraft" && !("rank" in mc));
  check("recherche : jaquette au format commun", mc.boxArt === "https://cdn/b/27471-{width}x{height}.jpg", mc.boxArt);
  check("recherche : spectateurs estimés, « plus de » à 100 lives", mc.viewers === 1000 && mc.capped === true, JSON.stringify(mc));
  check("recherche : petit jeu exact malgré un curseur de page", small.viewers === 7 && small.capped === false, JSON.stringify(small));
  const names = async (q) => (await get("/search", { q })).json.results.map((g) => g.name);
  let found = await names("Resident Evil 6");
  check("recherche : jeu exact en premier, même peu regardé", found[0] === "Resident Evil 6", found);
  check("recherche : les suites ensuite, sans doublon ni coupure à 8", found[1] === "Resident Evil 64" && found.length === 20, found);
  check("recherche : majuscules sans importance", (await names("resident evil 6"))[0] === "Resident Evil 6");
  found = await names("Resident Ev");
  check("recherche : frappe en cours, toute la série par spectateurs", found[0] === "Resident Evil 2" && found.slice(0, 12).every((n) => /^resident evil/i.test(n)) && found.includes("Resident Evil 6"), found);
  check("recherche : deux jeux du même nom gardés", (await names("Resident Evil 4")).slice(0, 2).join() === "Resident Evil 4,Resident Evil 4");
  for (const [q, want] of [["pokemon ecarlate", "Pokémon Écarlate"], ["coeur du dragon", "Le Cœur du Dragon"], ["assassins creed", "Assassin's Creed"], ["assassin’s creed", "Assassin's Creed"], ["elden ring", "ELDEN RING™"], ["residentevil6", "Resident Evil 6"]]) {
    found = await names(q);
    check(`recherche : « ${q} » trouve « ${want} »`, found[0] === want, found);
  }
  check("recherche : « fort » garde le plus regardé devant", (await names("fort"))[0] === "Fortnite");
  check("recherche : nom oublié par Twitch retrouvé, même en minuscules", (await names("jeu oublié iv"))[0] === "Jeu Oublié IV");
  check("recherche : spectateurs indisponibles, le jeu reste premier", (await names("Jeu en panne"))[0] === "Jeu en Panne");
  check("recherche : « 6 » n'est pas pris pour « VI »", (await names("Final Fantasy 6"))[0] !== "Final Fantasy VI");
  check("recherche : « C » et « C++ » ne sont pas confondus", (await names("c"))[0] === "C" && (await names("c++"))[0] === "C++");
  namesDown = true;
  check("recherche : nom exact en panne chez Twitch, la liste arrive quand même", (await names("Resident  Evil 6 "))[0] === "Resident Evil 6" && (await names("Resident Evil 5"))[0] === "Resident Evil 5");
  namesDown = false;
  const before = calls.length;
  await names("Resident Evil");
  check("recherche : 22 demandes à Twitch au plus", calls.length - before <= 22, String(calls.length - before));
  check("recherche déjà faite : aucune nouvelle demande", await (async () => { const n = calls.length; await names("resident evil"); return calls.length === n; })());
  r = await get("/search", { q: "" });
  check("recherche vide : aucun appel", r.json.results.length === 0);

  r = await get("/tags", { game: "27471", name: "Minecraft", lang: "fr" });
  const tg = r.json.tags;
  check("tags populaires : nom du jeu en premier, sans doublon de majuscules", tg[0] === "minecraft" && tg.filter((x) => x.toLowerCase() === "minecraft").length === 1, JSON.stringify(tg));
  check("tags populaires : tags propres au jeu gardés", tg.includes("SMP") && tg.includes("Survie"), JSON.stringify(tg));
  check("tags populaires : langue, profil, tag courant partout et autre jeu écartés", !tg.some((x) => ["English", "Vtuber", "chill", "CS2"].includes(x)), JSON.stringify(tg));
  r = await get("/tags", { game: "../x" });
  check("tags populaires : identifiant de jeu refusé", r.json.tags.length === 0);

  calls.length = 0;
  r = await post("/save", { title: "Mon titre", gameId: "27471", tags: ["Français", "chill"], language: "fr", branded: false, labels: { ProfanityVulgarity: true, MatureGame: false } });
  check("rien de changé : aucun envoi à Twitch", r.json && r.json.changed === false && !calls.some((c) => c.method === "PATCH"));

  calls.length = 0;
  r = await post("/save", { title: "  Nouveau   titre ", gameId: "9", tags: ["Français", "chill"], language: "fr", branded: false,
    labels: { ProfanityVulgarity: false, DebatedSocialIssuesAndPolitics: true, MatureGame: true, Inconnu: true } });
  const patch = calls.find((c) => c.method === "PATCH");
  check("envoi : seuls les champs changés", patch && JSON.stringify(Object.keys(patch.body).sort()) === JSON.stringify(["content_classification_labels", "game_id", "title"]), JSON.stringify(patch && patch.body));
  check("envoi : titre nettoyé", patch && patch.body.title === "Nouveau titre");
  check("envoi : classification (MatureGame et inconnues ignorées)", patch && JSON.stringify([...patch.body.content_classification_labels].sort((a, b) => a.id.localeCompare(b.id)))
    === JSON.stringify([{ id: "DebatedSocialIssuesAndPolitics", is_enabled: true }, { id: "ProfanityVulgarity", is_enabled: false }]), JSON.stringify(patch && patch.body.content_classification_labels));
  check("envoi : route avec l'identifiant de la chaîne", patch && patch.route === "/channels?broadcaster_id=42");
  check("envoi : pages prévenues", r.json.changed === true && broadcasts.some((b) => b.e === "info"));

  const bad = async (json, re, name) => {
    calls.length = 0;
    const x = await post("/save", json);
    check(name, x.status === 400 && re.test(x.text) && !calls.some((c) => c.method === "PATCH"), JSON.stringify(x));
  };
  await bad({ title: "   " }, /vide/, "refus : titre vide");
  await bad({ title: "x".repeat(141) }, /140/, "refus : titre trop long");
  await bad({ tags: ["un tag"] }, /refusé/, "refus : tag avec espace");
  await bad({ tags: ["a".repeat(26)] }, /refusé/, "refus : tag trop long");
  await bad({ tags: Array.from({ length: 11 }, (_, i) => "t" + i) }, /10 tags/, "refus : plus de 10 tags");
  await bad({ gameId: "12; DROP" }, /Catégorie/, "refus : catégorie invalide");
  await bad({ language: "../fr" }, /Langue/, "refus : langue invalide");

  patchError = 'Helix PATCH /channels?broadcaster_id=42 -> 400 : {"message":"tag is invalid"}';
  r = await post("/save", { title: "Encore" });
  check("erreur 400 de Twitch : message de Twitch", r.status === 400 && /tag is invalid/.test(r.text), JSON.stringify(r));
  patchError = "Helix PATCH /channels?broadcaster_id=42 -> 401 : {\"message\":\"Missing scope\"}";
  r = await post("/save", { title: "Encore" });
  check("erreur 401 : reconnecter Twitch", r.status === 403 && /reconnecte/i.test(r.text));
  patchError = "Helix PATCH /channels?broadcaster_id=42 -> 409 : {}";
  r = await post("/save", { branded: true });
  check("erreur 409 : contenu promotionnel bloqué", r.status === 409 && /promotionnel/.test(r.text));
  patchError = null;

  broadcaster = { id: "42", login: "streameur", scopes: [] };
  calls.length = 0;
  r = await post("/save", { title: "Sans droit" });
  check("autorisation manquante : refus sans appeler Twitch", r.status === 403 && !calls.some((c) => c.method === "PATCH"));
  r = await get("/state");
  check("autorisation manquante : état « non modifiable »", r.json.canEdit === false);
  broadcaster = null;
  r = await get("/state");
  check("pas connecté : état « non connecté »", r.json.connected === false);
  broadcaster = { id: "42", login: "streameur", scopes: [SCOPE] };

  broadcasts.length = 0;
  await handlers["twitch:channel.update"]({ title: "x", _test: true });
  check("événement de test ignoré", broadcasts.length === 0);
  await handlers["twitch:channel.update"]({ title: "Changé ailleurs" });
  check("changement fait ailleurs : pages prévenues", broadcasts.length === 1 && broadcasts[0].d.info.title === channel.title);

  // Classement seul : petites catégories, alphabet, variantes du nom.
  const { rankTags, countTags, otherGameKeys } = require("../plugins/infos-stream/main.js");
  const k = otherGameKeys(["Counter-Strike", "Grand Theft Auto V", "Dead by Daylight", "VALORANT"], "VALORANT");
  check("autres jeux : noms et sigles", k.has("counterstrike") && k.has("cs") && k.has("gta") && k.has("dbd") && !k.has("valorant"), [...k].join(" "));
  const few = countTags([{ tags: ["MonJeu", "общение", "coop"] }, { tags: ["coop", "ＶＡＬＯ"] }, { tags: ["coop"] }]);
  const rk = rankTags(few, null, "Mon jeu", null, "fr", []);
  check("petite catégorie : un tag sur 1 live suffit, cyrillique écarté pour un streameur francophone", rk.includes("coop") && rk.includes("MonJeu") && !rk.includes("общение"), JSON.stringify(rk));
  check("lettres pleine largeur ramenées", few.tags.has("valo"));
  const variants = countTags(Array.from({ length: 10 }, () => ({ tags: ["monjeu", "monjeugame", "monjeusolo", "monjeustream", "puzzle"] })));
  const rv = rankTags(variants, null, "Mon Jeu", null, "fr", []);
  check("au plus 3 variantes du nom du jeu", rv.filter((x) => x.startsWith("monjeu")).length === 3 && rv.includes("puzzle"), JSON.stringify(rv));
  const ru = rankTags(countTags([{ tags: ["общение"] }]), null, "Игра", null, "ru", []);
  check("streameur russophone : tags cyrilliques gardés", ru.includes("общение"), JSON.stringify(ru));

  // Complétion des tags pendant la frappe.
  const { completeTags } = require("../plugins/infos-stream/main.js");
  const pool = countTags([{ tags: ["Speedrun", "Survie"] }, { tags: ["speedrun", "PvP", "NoSpeed"] }, { tags: ["Esport", "Speedrunner"] }]);
  const ct = completeTags("spe", [pool], ["SpeedRunFR"]);
  check("complétion : tes tags d'abord, puis le début du mot, puis le reste", JSON.stringify(ct) === JSON.stringify(["SpeedRunFR", "Speedrun", "Speedrunner", "NoSpeed"]), JSON.stringify(ct));
  check("complétion : une seule lettre = début du tag seulement", JSON.stringify(completeTags("e", [pool])) === JSON.stringify(["Esport"]));
  check("complétion : accents et majuscules ignorés", completeTags("SÛR", [pool]).includes("Survie"));
  check("complétion : rien pour un texte vide", completeTags("  ", [pool]).length === 0);
  r = await get("/tag-complete", { q: "smp", game: "27471", lang: "fr" });
  check("complétion (route) : tags de la catégorie", r.json.tags.includes("SMP"), JSON.stringify(r.json));
  r = await get("/tag-complete", { q: "x", game: "../27471" });
  check("complétion (route) : identifiant de jeu invalide ignoré", Array.isArray(r.json.tags));

  // --- Profils -----------------------------------------------------------------------------
  const { cleanProfile, profileToInfo } = require("../plugins/infos-stream/main.js");
  check("profil : nom et titre obligatoires", !cleanProfile({ id: "p1", name: " ", title: "x" }) && !cleanProfile({ id: "p1", name: "a", title: "" }));
  const cp = cleanProfile({ id: "p1", name: "  Mon   jeu ", title: "Titre", game: { id: "27471", name: "Minecraft", boxArt: "javascript:alert(1)" },
    tags: ["ok", "pas bien", "ok", "x".repeat(30)], language: "zz-zzz", labels: ["Gambling", "<b>"], scene: "Jeu" });
  check("profil : nettoyé (espaces, tags invalides et doublons, jaquette non https, langue inconnue)", cp && cp.name === "Mon jeu"
    && JSON.stringify(cp.tags) === '["ok"]' && cp.game.boxArt === "" && cp.language === "" && JSON.stringify(cp.labels) === '["Gambling"]', JSON.stringify(cp));
  const pi = profileToInfo(cp, ["ProfanityVulgarity", "NouvelleDeTwitch"]);
  check("profil → infos : classifications de Twitch absentes du profil décochées, langue vide non envoyée", pi.labels.Gambling === true && pi.labels.ProfanityVulgarity === false && pi.labels.NouvelleDeTwitch === false
    && !("language" in pi) && pi.gameId === "27471", JSON.stringify(pi));

  r = await get("/profiles");
  check("profils : liste vide et scènes d'OBS", r.json.profiles.length === 0 && r.json.obs.connected && r.json.obs.scenes.includes("Discussion"), JSON.stringify(r.json));
  r = await post("/profiles/save", { name: "Discussion", title: "On papote", game: null, tags: ["papote"], language: "fr", labels: [], branded: false, scene: "Discussion" });
  const disc = r.json && r.json.profile;
  check("profils : ajout", disc && /^p[a-z0-9]+$/.test(disc.id) && files["profils.json"] && broadcasts.some((b) => b.e === "profiles"), JSON.stringify(r));
  r = await post("/profiles/save", { name: "discussion", title: "Autre" });
  check("profils : nom déjà pris refusé", r.status === 409, JSON.stringify(r));
  r = await post("/profiles/save", { name: "Jeu", title: "On joue", game: { id: "27471", name: "Minecraft" }, tags: ["SMP"], language: "fr", labels: [], branded: false, scene: "Discussion" });
  const jeu = r.json.profile;
  check("profils : une scène ne sert qu'à un profil", r.json.profiles.find((x) => x.id === disc.id).scene === "" && jeu.scene === "Discussion", JSON.stringify(r.json.profiles));
  r = await post("/profiles/save", { ...jeu, scene: "Pause" });
  check("profils : modification gardée à sa place", r.json.profiles.length === 2 && r.json.profiles[1].scene === "Pause");
  r = await post("/profiles/save", { name: "x", title: "" });
  check("profils : profil invalide refusé", r.status === 400);

  calls.length = 0;
  r = await post("/profiles/apply", { id: disc.id });
  const pp = calls.find((c) => c.method === "PATCH");
  check("profils : appliquer envoie titre, catégorie retirée et tags", r.json && r.json.changed && pp && pp.body.title === "On papote" && pp.body.game_id === "" && JSON.stringify(pp.body.tags) === '["papote"]', JSON.stringify(pp));
  check("profils : classification du profil (aucune) appliquée", pp && JSON.stringify(pp.body.content_classification_labels) === '[{"id":"ProfanityVulgarity","is_enabled":false}]', JSON.stringify(pp && pp.body));
  r = await post("/profiles/apply", { id: "inconnu" });
  check("profils : profil inconnu", r.status === 404);

  // Changement de scène dans OBS.
  calls.length = 0; broadcasts.length = 0;
  await handlers["obs:scene"]("Jeu"); // première scène vue après le démarrage = déjà connue (« Jeu ») : rien
  await handlers["obs:scene"]("Pause");
  const sp = calls.find((c) => c.method === "PATCH");
  check("scène liée : le profil part sur Twitch", sp && sp.body.title === "On joue" && sp.body.game_id === "27471", JSON.stringify(calls));
  check("scène liée : les pages sont prévenues", broadcasts.some((b) => b.e === "profile-applied" && b.d.ok && b.d.name === "Jeu"));
  calls.length = 0;
  await handlers["obs:scene"]("Pause");
  await handlers["obs:scene"]("Discussion");
  check("scène liée : même scène ou scène sans profil = rien", !calls.some((c) => c.method === "PATCH"), JSON.stringify(calls));
  patchError = "Helix PATCH /channels -> 429 : {}";
  broadcasts.length = 0;
  await handlers["obs:scene"]("Pause");
  check("scène liée : refus de Twitch signalé aux pages", broadcasts.some((b) => b.e === "profile-applied" && !b.d.ok && /attendre/.test(b.d.error)), JSON.stringify(broadcasts));
  patchError = null;
  // Début / fin du live.
  r = await post("/profiles/save", { ...disc, scene: "", live: "offline" });
  check("fin du live : profil lié (scène retirée)", r.json.profile.live === "offline" && r.json.profile.scene === "", JSON.stringify(r));
  calls.length = 0;
  await handlers["twitch:stream.offline"]({ _test: true });
  check("fin du live : test de l'accueil = rien envoyé", !calls.some((c) => c.method === "PATCH"));
  await handlers["twitch:stream.online"]({});
  check("début du live sans profil lié = rien", !calls.some((c) => c.method === "PATCH"));
  broadcasts.length = 0;
  await handlers["twitch:stream.offline"]({});
  const op = calls.find((c) => c.method === "PATCH");
  check("fin du live : le profil part sur Twitch", op && op.body.title === "On papote" && broadcasts.some((b) => b.e === "profile-applied" && b.d.when === "fin du live"), JSON.stringify(calls));
  r = await post("/profiles/save", { ...jeu, scene: "", live: "offline" });
  check("fin du live : un seul profil", r.json.profiles.find((x) => x.id === disc.id).live === "" && r.json.profile.live === "offline");
  r = await post("/profiles/save", { ...jeu, scene: "Pause", live: "online" });
  check("live et scène exclusifs (le live l'emporte)", r.json.profile.live === "online" && r.json.profile.scene === "");

  // Ancien réglage « épinglé » (actions rapides, retirées en 0.7.6) : oublié sans abîmer le profil.
  r = await post("/profiles/save", { ...r.json.profile, quick: true });
  check("profils : ancien réglage « épinglé » oublié", r.json.profile.id === jeu.id && !("quick" in r.json.profile), JSON.stringify(r));

  r = await post("/profiles/delete", { id: jeu.id });
  check("profils : suppression", r.json.profiles.length === 1 && r.json.profiles[0].id === disc.id);

  // Jeu lancé : catégorie proposée, jamais envoyée sans clic.
  const patches = () => calls.filter((c) => c.method === "PATCH");
  const play = async (exe, title, since = 1, known = true) => { gameNow = exe ? { exe, title, since, known } : null; await handlers["obs:game"](gameNow); return (await get("/game")).json.proposal; };
  calls.length = 0;
  for (const p of (await get("/profiles")).json.profiles) await post("/profiles/delete", { id: p.id });
  let g = await play("eldenring.exe", "ELDEN RING™");
  check("jeu lancé : sa catégorie est proposée", g?.category?.name === "ELDEN RING™" && g.profile === null, JSON.stringify(g));
  check("jeu lancé : rien n'est envoyé à Twitch sans clic", patches().length === 0);
  const elden = g.category.id;
  await post("/profiles/save", { name: "Elden", title: "On meurt", game: g.category, tags: [], labels: [] });
  check("jeu lancé : le pré-réglage de cette catégorie est proposé", (await get("/game")).json.proposal.profile?.name === "Elden");
  r = await post("/game/apply", { id: "1", gameId: "1", title: "x" });
  check("jeu lancé : un clic n'envoie que la catégorie proposée", patches().length === 1 && JSON.stringify(patches()[0].body) === JSON.stringify({ game_id: elden }) && !r.status, JSON.stringify(patches()));
  check("jeu lancé : bonne catégorie en place, plus de proposition", (await get("/game")).json.proposal === null);
  g = await play("re.exe", "Resident Evil 64");
  check("jeu lancé : autre jeu, autre proposition", g?.category?.name === "Resident Evil 64", JSON.stringify(g));
  check("jeu lancé : deux catégories du même nom, la plus regardée", (await play("re2.exe", "Resident Evil 2"))?.category?.id === "5000");
  await post("/game/later", {});
  check("jeu lancé : « Pas maintenant » la cache, jusqu'au prochain lancement", (await get("/game")).json.proposal === null && (await play("re2.exe", "Resident Evil 2", 1)) === null && !!(await play("re2.exe", "Resident Evil 2", 2)));
  g = await play("inconnu.exe", "Mon petit jeu");
  check("jeu lancé : catégorie introuvable, le dire sans rien inventer", g?.category === null && g.game === "Mon petit jeu" && (await post("/game/apply", {})).status === 409, JSON.stringify(g));
  const sent = patches().length;
  r = await post("/game/choose", { id: "27471" });
  check("jeu lancé : catégorie choisie à la main, retenue sans être envoyée", r.json?.proposal?.category?.id === "27471" && patches().length === sent, JSON.stringify(r));
  await play(null);
  check("jeu lancé : jeu fermé, plus rien", (await get("/game")).json.proposal === null && (await post("/game/choose", { id: "9" })).status === 409);
  check("jeu lancé : choix retrouvé la fois suivante", (await play("INCONNU.exe", "Mon petit jeu v2", 9))?.category?.id === "27471");
  check("jeu lancé : choix invalide refusé", (await post("/game/choose", { id: "../x" })).status === 400);
  check("jeu lancé : capture d'écran, rien n'est deviné", (await play("Écran", "Écran", 3, false)) === null);
  broadcaster = { ...broadcaster, scopes: [] };
  const n0 = calls.length;
  check("jeu lancé : sans le droit de modifier les infos, rien n'est cherché ni proposé", (await play("eldenring.exe", "ELDEN RING™", 4)) === null && calls.length === n0);
  await play(null);

  finish();
})().catch(interrupted);
