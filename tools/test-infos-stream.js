// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin « Infos de stream » (plugins/infos-stream/main.js) avec une fausse API Twitch :
// lecture des infos, recherche (jaquette, spectateurs estimés), tags populaires sans doublons de majuscules,
// enregistrement (seuls les champs changés partent, saisies refusées avant Twitch), erreurs de Twitch en clair,
// autorisation manquante, et changement fait ailleurs relayé aux pages.
//   node tools/test-infos-stream.js

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "✓ " : "✗ ") + name + (ok || !detail ? "" : " — " + detail));
}

const SCOPE = "channel:manage:broadcast";
const channel = {
  broadcaster_id: "42", broadcaster_login: "streameur", broadcaster_language: "fr", game_id: "27471", game_name: "Minecraft",
  title: "Mon titre", tags: ["Français", "chill"], content_classification_labels: ["ProfanityVulgarity"], is_branded_content: false,
};
const calls = [];
let patchError = null;
async function helix(method, route, body) {
  calls.push({ method, route, body });
  const u = new URL("https://x" + route);
  if (method === "GET" && u.pathname === "/channels") return { data: [{ ...channel }] };
  if (method === "GET" && u.pathname === "/games/top") return { data: [{ name: "Counter-Strike" }, { name: "Minecraft" }, { name: "Dead by Daylight" }] };
  if (method === "GET" && u.pathname === "/games") return { data: [{ id: u.searchParams.get("id"), name: "Minecraft", box_art_url: "https://cdn/b/27471-{width}x{height}.jpg" }] };
  if (method === "GET" && u.pathname === "/content_classification_labels") {
    return { data: ["DebatedSocialIssuesAndPolitics", "MatureGame", "ProfanityVulgarity"].map((id) => ({ id, name: "N-" + id, description: "D" })) };
  }
  if (method === "GET" && u.pathname === "/search/categories") {
    return { data: [{ id: "9", name: "Petit jeu", box_art_url: "https://cdn/b/9-52x72.jpg" }, { id: "27471", name: "Minecraft", box_art_url: "https://cdn/b/27471-52x72.jpg" }] };
  }
  if (method === "GET" && u.pathname === "/streams") {
    const g = u.searchParams.get("game_id");
    if (g === "27471") {
      return { data: Array.from({ length: 100 }, (_, i) => ({ viewer_count: 10, tags: i % 3 ? ["minecraft", "English", "Vtuber", "SMP", "CS2"] : ["Minecraft", "chill", "Survie"] })), pagination: { cursor: "x" } };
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
let quickList = null;
let broadcaster = { id: "42", login: "streameur", scopes: [SCOPE] };
const hark = {
  id: "infos-stream",
  log: () => {},
  on: (n, fn) => { handlers[n] = fn; },
  broadcast: (e, d) => broadcasts.push({ e, d }),
  http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
  twitch: { get broadcaster() { return broadcaster; }, helix },
  home: { actions: (l) => { quickList = l; } },
  storage: { read: (n, d) => (n in files ? JSON.parse(files[n]) : d), write: (n, v) => { files[n] = JSON.stringify(v); } },
  obs: {
    status: async () => ({ connected: true, scene: obsNow }),
    scenes: async () => ({ current: obsNow, scenes: ["Jeu", "Discussion", "Pause"] }),
  },
};

const readProfilesForTest = () => JSON.parse(files["profils.json"] || "[]");
(async () => {
  require("../plugins/infos-stream/main.js").start(hark);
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

  // Actions rapides de l'accueil.
  r = await post("/profiles/save", { ...r.json.profile, quick: true });
  check("actions rapides : profil épinglé publié", quickList && quickList.length === 1 && quickList[0].id === jeu.id && quickList[0].label === "Jeu", JSON.stringify(quickList));
  calls.length = 0;
  await handlers["home:action"](jeu.id);
  check("actions rapides : clic = profil envoyé", calls.some((c) => c.method === "PATCH" && c.body.title === "On joue"), JSON.stringify(calls));
  for (let i = 0; i < 5; i++) await post("/profiles/save", { name: "Q" + i, title: "T" + i, quick: true });
  r = await post("/profiles/save", { name: "Q9", title: "T9", quick: true });
  check("actions rapides : 6 au plus", r.status === 400 && quickList.length === 6, JSON.stringify(r));
  for (const x of readProfilesForTest()) if (/^Q\d$/.test(x.name)) await post("/profiles/delete", { id: x.id });

  r = await post("/profiles/delete", { id: jeu.id });
  check("profils : suppression", r.json.profiles.length === 1 && r.json.profiles[0].id === disc.id);

  console.log(`\n${passed} réussi(s), ${failed} échec(s)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
