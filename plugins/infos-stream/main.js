// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Infos de stream » : lit et modifie les infos de la chaîne (titre, catégorie, tags, langue, classification
// du contenu, contenu promotionnel) avec l'API officielle de Twitch (Modify Channel Information).
// - Recherche de catégorie comme sur Twitch : jaquette et spectateurs (estimés : somme des 100 plus gros lives du jeu,
//   Twitch ne donne pas le total ; les followers d'un jeu ne sont pas disponibles du tout).
// - Tags populaires de la catégorie : les plus fréquents parmi ses plus gros lives.
// - Les changements faits ailleurs (site de Twitch, OBS…) arrivent en direct (événement channel.update).
// La notification de live, la rediffusion et le live réservé aux abonnés ne sont pas dans l'API : la page ouvre
// la page « Infos du stream » de Twitch pour eux.

const SCOPE = "channel:manage:broadcast";
const BASELINE_TTL = 30 * 60 * 1000;
// Tags de langue (tels que Twitch les écrit) : la langue se règle à part, ils ne disent rien du jeu.
const LANGUAGE_TAGS = new Set(["english", "français", "francais", "deutsch", "español", "espanol", "português", "portugues", "italiano",
  "русский", "polski", "türkçe", "turkce", "nederlands", "svenska", "norsk", "dansk", "suomi", "čeština", "cestina", "magyar",
  "română", "romana", "ελληνικά", "български", "українська", "català", "slovenčina", "日本語", "한국어", "中文", "粵語", "العربية",
  "ไทย", "tiếngviệt", "tiengviet", "bahasaindonesia", "bahasamelayu", "filipino", "tagalog", "हिन्दी", "hindi", "asl", "japanese",
  "korean", "chinese", "spanish", "french", "german", "portuguese", "russian", "brasil", "brazil", "ptbr", "pt", "es", "en", "fr", "de"]);
// Tags qui parlent du streameur ou de la chaîne, pas du jeu : jamais proposés.
const GENERIC_TAGS = new Set(["vtuber", "envtuber", "pngtuber", "vtuberfr", "vtuberen", "fsk18", "18plus", "18pluschannel", "18", "adult",
  "adhd", "autism", "autistic", "safespace", "lgbt", "lgbtq", "lgbtqia", "lgbtqiaplus", "lgbtqia2s", "trans", "queer", "girl", "girls",
  "gamer", "gaming", "game", "games", "gameplay", "live", "stream", "streamer", "streaming", "rerun", "new", "newstreamer",
  "smallstreamer", "familyfriendly", "family", "chill", "chilling", "talk", "chatting", "justchatting", "interactive", "fun", "funny",
  "community", "friendly", "artist", "music", "irl", "mature", "nsfw", "noswearing", "nobackseating", "backseatingallowed", "notwitchprime",
  // rediffusion (tag ajouté par Twitch selon la langue), discussion, multi-jeux, pays…
  "rediffusion", "wiederholung", "retransmision", "retransmissao", "replica", "replay", "повтор", "jeux", "jeu", "jeuxvideo", "videogames",
  "discussion", "multigaming", "multigame", "variety", "varietystreamer", "viral", "links", "lurkerfriendly", "lurk", "charity",
  "seasonofgive", "france", "belgique", "quebec", "suisse", "canada", "usa", "uk", "germany", "deutschland", "espana", "brasil",
  "lgbtqfriendly", "safeplace", "humour", "humor", "after", "react", "reaction", "drops", "giveaway", "sub", "subs", "follow",
  "furry", "femboy", "egirl", "girlgamer", "asian", "vtube", "vtubing", "streameuse", "streameur", "just", "chat", "cool", "casual", "entertainment", "vibes"]);

// Noms et sigles d'autres jeux (« CS2 », « dbd », « gta »…) : tags de streameurs qui changent de jeu, sans rapport
// avec celui choisi. topGames = noms des jeux les plus regardés.
function otherGameKeys(topGames, gameName) {
  const mine = norm(gameName);
  const keys = new Set();
  for (const name of topGames) {
    const n = norm(name);
    if (!n || n === mine) continue;
    keys.add(n);
    const words = String(name).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const initials = words.map((w) => (/^\d+$/.test(w) ? w : w[0])).join("");
    const letters = words.filter((w) => !/^\d+$/.test(w) && !/^[ivx]+$/.test(w)).map((w) => w[0]).join("");
    for (const k of [initials, letters]) if (k.length >= 2 && !mine.startsWith(k)) keys.add(k);
  }
  return keys;
}
const isDrops = (k) => /^drops/.test(k) || k.includes("掉宝") || k.includes("드롭");
// Langues écrites en alphabet latin : leurs streameurs n'ont que faire de tags en cyrillique, en chinois…
const LATIN_LANGS = new Set(["fr", "en", "es", "de", "it", "pt", "nl", "pl", "ro", "cs", "sk", "sv", "no", "da", "fi", "hu", "tr", "id", "ms", "tl", "vi", "ca"]);
const latinOnly = (t) => /^[\p{Script=Latin}\p{N}]+$/u.test(t);
// Forme comparable d'un tag : minuscules, sans accents ni symboles, lettres « pleine largeur » ramenées (ＶＡＬＯ → valo).
const norm = (t) => String(t).normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]/gu, "");

// Recherche de jeu : mots d'un nom, sans majuscules, accents, apostrophes ni ™. Les lettres que Unicode ne décompose
// pas (œ, æ, ß, ø, ł…) sont écrites comme on les tape.
const LETTERS = { œ: "oe", æ: "ae", ß: "ss", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i" };
const gameWords = (s) => String(s).replace(/[™®©℠'’‘`´]/g, "").normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "")
  .replace(/[œæßøłđðþı]/g, (c) => LETTERS[c]).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Ressemblance entre le texte tapé et un nom de jeu : 5 = même nom, ponctuation comprise (« C » et
// « C++ » sont deux catégories), 4 = même nom sans elle, 3 = tous les mots tapés y sont (le dernier peut être
// en cours de frappe), 2 = pareil avec un nombre inachevé (« 6 » pour « 64 »), 1 = même suite de lettres, 0 = le reste.
function gameMatch(query, name) {
  if (query.toLowerCase() === String(name).trim().toLowerCase()) return 5;
  const q = gameWords(query), n = gameWords(name);
  if (!q.length) return 0;
  const typed = q.join(""), full = n.join("");
  if (typed === full) return 4;
  const last = q[q.length - 1];
  if (q.slice(0, -1).every((w) => n.includes(w))) {
    if (n.includes(last)) return 3;
    if (n.some((w) => w.startsWith(last))) return /^\d+$/.test(last) ? 2 : 3;
  }
  return full.includes(typed) ? 1 : 0;
}

// Écritures essayées pour demander un jeu par son nom exact : Twitch y tient compte des majuscules.
function nameForms(q) {
  const title = q.toLowerCase().split(" ").map((w) => (/^[ivx]+$/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
  return [...new Set([q, title, q.toUpperCase()])];
}

// --- Jeu que montre OBS → catégorie de Twitch --------------------------------------------------------------------
// Programmes qui ne disent rien du jeu : seul le titre de la fenêtre compte.
const GENERIC_EXE = /^(javaw?|game|app|main|launcher|client|start|play|run|nw|electron|love|unity|unityplayer|godot|python\w*|wine\w*|dosbox\w*|scummvm|retroarch|applicationframehost)$/i;
const exeName = (exe) => String(exe).split(/[\\/]/).pop().replace(/\.(exe|x86_64|x86|appimage)$/i, "");

// Titre sans ce qui suit le nom du jeu : version, précisions entre parenthèses, « Client »…
const ownTitle = (title) => String(title).split(/\(c\)|©/i)[0];
const bareTitle = (s) => s.replace(/\((?:tm|r)\)|[™®*]/gi, " ").replace(/\s*[([][^()[\]]*[)\]]\s*$/, "").replace(/\s+v?\.?\d+(\.\d+)+.*$/i, "").replace(/\s+(client|launcher|demo|démo)\s*$/i, "");
const SEPARATOR = /\s+[-–—|]\s+/;

// Noms à essayer pour un jeu, du plus sûr au moins sûr : titre de la fenêtre, puis sans ce que les jeux y ajoutent
// (« Minecraft 1.21.4 - Solo », « Cyberpunk 2077 (C) 2020 by… », « League of Legends (TM) Client »), puis le programme.
function gameNames({ exe = "", title = "" } = {}) {
  const out = [];
  const add = (s) => {
    const name = String(s).replace(/[™®©*]|\((?:tm|r|c)\)/gi, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    if (norm(name).length >= 2 && !out.some((x) => x.toLowerCase() === name.toLowerCase())) out.push(name);
  };
  add(title);
  const own = ownTitle(title);
  for (const part of [own, ...own.split(SEPARATOR)]) {
    add(part);
    add(bareTitle(part));
  }
  const base = exeName(exe).replace(/[-_. ]*(win(64|32|gdk)?|x64|x86|linux|shipping|dx1[12]|vulkan|eac|be)(?=$|[-_. ])/gi, "");
  if (base && !GENERIC_EXE.test(base)) add(base.replace(/[-_.]+/g, " ").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2"));
  return out.slice(0, 6);
}
// Ce qui identifie un jeu pour s'en souvenir : son programme, ou le titre si plusieurs jeux ont le même (javaw…).
const gameKey = (g) => (GENERIC_EXE.test(exeName(g.exe)) ? "titre:" + norm(bareTitle(ownTitle(g.title).split(SEPARATOR)[0])) : String(g.exe).toLowerCase()).slice(0, 200);

const SEARCH_STATS = 20; // jeux dont on demande les spectateurs, et longueur de la liste

// Tags les plus propres à une catégorie : fréquents dans ses lives, mais rares sur l'ensemble de Twitch (les tags
// « Vtuber », « chill »… qu'on voit partout descendent). Les tags de langue sont écartés, ceux qui reprennent le nom
// du jeu passent devant. game = { streams, tags: Map(minuscules → { n, forms }) }, base = idem pour tout Twitch.
// local = lives du jeu dans la langue du streameur (comptent double), lang = cette langue.
const LANGUAGE_KEYS = new Set([...LANGUAGE_TAGS].map(norm));
const GENERIC_KEYS = new Set([...GENERIC_TAGS, "wiederholen"].map(norm));

function rankTags(game, base, gameName, local, lang, topGames = []) {
  const name = norm(gameName);
  const others = otherGameKeys(topGames, gameName);
  const minCount = game.streams >= 8 ? 2 : 1; // un tag porté par un seul live (sur beaucoup) ne compte pas
  const out = [];
  const keys = new Set([...game.tags.keys(), ...(local ? local.tags.keys() : [])]);
  for (const k of keys) {
    const c = game.tags.get(k) || { n: 0, forms: new Map() };
    const l = local && local.tags.get(k);
    const key = k; // déjà sous forme comparable (countTags)
    const shown = [...c.forms.keys(), ...(l ? l.forms.keys() : [])][0] || k;
    if (!key || LANGUAGE_KEYS.has(key) || GENERIC_KEYS.has(key) || isDrops(key)) continue;
    if (LATIN_LANGS.has(lang) && !latinOnly(shown.normalize("NFKC"))) continue;
    // Autre jeu : son nom, son sigle, ou son sigle suivi d'un numéro (« cs2 » pour Counter-Strike).
    const other = others.has(key) || others.has(key.replace(/\d+$/, ""));
    if (other && !name.includes(key)) continue;
    const inName = name.length >= 3 && key.length >= 3 && (name.includes(key) || key.includes(name));
    // Les lives dans la langue du streameur sont déjà dans l'échantillon général : le minimum se compte une seule fois.
    if (Math.max(c.n, l ? l.n : 0) < minCount && !inName) continue;
    const hereAll = game.streams ? c.n / game.streams : 0;
    const hereLocal = local && local.streams ? (l ? l.n : 0) / local.streams : 0;
    // Poids des lives dans sa langue : jusqu'au double, selon leur nombre (2 lives ne doivent pas tout décider).
    const w = local && local.streams >= 3 ? 2 * Math.min(1, local.streams / 15) : 0;
    const here = (hereAll + w * hereLocal) / (1 + w);
    const there = base && base.streams ? (base.tags.get(k)?.n || 0) / base.streams : 0;
    const lift = Math.min(8, (here + 0.02) / (there + 0.02));
    if (lift < 1.3 && !inName) continue; // aussi courant partout qu'ici : pas propre au jeu
    const score = here * lift * (inName ? 4 : 1);
    const forms = new Map(c.forms);
    if (l) for (const [t, n] of l.forms) forms.set(t, (forms.get(t) || 0) + n);
    out.push({ tag: [...forms.entries()].sort((a, b) => b[1] - a[1])[0][0], score, inName });
  }
  // Au plus 3 variantes du nom du jeu (« moonsweepers », « moonsweepersgame »…), pour laisser la place aux autres.
  let names = 0;
  return out.sort((a, b) => b.score - a.score).filter((x) => !x.inName || ++names <= 3).slice(0, 12).map((x) => x.tag);
}

// Complétion des tags pendant la frappe : tags connus qui commencent par le texte tapé, puis ceux qui le contiennent,
// les plus utilisés d'abord (tes tags déjà utilisés passent devant). pools = comptes (countTags) ; mine = tes tags.
function completeTags(q, pools, mine = []) {
  const k = norm(q);
  if (!k) return [];
  const found = new Map(); // forme comparable → { tag, score, forms }
  const add = (key, forms, weight) => {
    if (k.length < 2 ? !key.startsWith(k) : !key.includes(k)) return; // une seule lettre : début du tag seulement
    const f = found.get(key) || { forms: new Map(), score: 0 };
    for (const [t, n] of forms) f.forms.set(t, (f.forms.get(t) || 0) + n);
    f.score += weight;
    found.set(key, f);
  };
  for (const p of pools) if (p) for (const [key, c] of p.tags) add(key, c.forms, c.n / Math.max(1, p.streams));
  for (const t of mine) add(norm(t), new Map([[t, 1000]]), 10); // ta propre écriture d'abord
  return [...found.entries()]
    .map(([key, f]) => ({ tag: [...f.forms.entries()].sort((a, b) => b[1] - a[1])[0][0], prefix: key.startsWith(k), score: f.score }))
    .filter((x) => /^[\p{L}\p{N}]{1,25}$/u.test(x.tag))
    .sort((a, b) => Number(b.prefix) - Number(a.prefix) || b.score - a.score || a.tag.length - b.tag.length)
    .slice(0, 8)
    .map((x) => x.tag);
}

// Compte les tags de lives, regroupés sous leur forme comparable (« minecraft » = « Minecraft » = « MINECRAFT »).
function countTags(list) {
  const tags = new Map();
  for (const s of list) for (const t of new Set(s.tags || [])) {
    const k = norm(t);
    if (!k) continue;
    const c = tags.get(k) || { n: 0, forms: new Map() };
    c.n++; c.forms.set(t, (c.forms.get(t) || 0) + 1);
    tags.set(k, c);
  }
  return { streams: list.length, tags };
}
const VIEWERS_TTL = 3 * 60 * 1000;
const TAG_RE = /^[\p{L}\p{N}]{1,25}$/u;

// Jaquette : adresse avec {width}x{height} (Get Games) ou une taille fixe (Search Categories) → modèle commun.
const boxArt = (url) => String(url || "").replace(/\{width\}x\{height\}|-\d+x\d+(?=\.\w+$)/, (m) => (m.startsWith("-") ? "-{width}x{height}" : "{width}x{height}"));

// Message lisible pour une erreur Helix (« Helix PATCH /channels?… -> 400 : {json} »).
function twitchError(err) {
  const m = /-> (\d{3}) : (.*)$/s.exec(String(err && err.message || err));
  if (!m) return { status: 502, text: "Twitch ne répond pas : " + String(err && err.message || err).slice(0, 200) };
  const code = Number(m[1]);
  let detail = "";
  try { detail = JSON.parse(m[2]).message || ""; } catch { detail = m[2].slice(0, 200); }
  if (code === 401 || code === 403) return { status: 403, text: "Twitch refuse : reconnecte ton compte Twitch pour donner à Hark! le droit de modifier tes infos de stream." };
  if (code === 409) return { status: 409, text: "Twitch ne permet pas de changer « contenu promotionnel » pour l'instant. Réessaie plus tard." };
  if (code === 429) return { status: 429, text: "Trop de changements d'affilée : Twitch demande d'attendre un peu." };
  if (code === 400) return { status: 400, text: "Twitch refuse ces infos" + (detail ? " : " + detail : ".") };
  return { status: 502, text: `Erreur de Twitch (${code})` + (detail ? " : " + detail : "") };
}

const LANG_RE = /^([a-z]{2}(-[a-z]{2})?|asl|other)$/;
const MAX_PROFILES = 20;
const newId = (list) => { let id; do id = "p" + Math.random().toString(36).slice(2, 8); while (list.some((x) => x.id === id)); return id; };
// Pré-réglage nettoyé (ou null) : { id, name, title, game: { id, name, boxArt } | null, tags, language, labels: [ids], branded, scene }.
function cleanProfile(p) {
  if (!p || typeof p !== "object") return null;
  const id = String(p.id || "");
  const name = String(p.name || "").replace(/\s+/g, " ").trim().slice(0, 40);
  const title = String(p.title || "").replace(/\s+/g, " ").trim().slice(0, 140);
  if (!/^[a-z0-9]{2,12}$/.test(id) || !name || !title) return null;
  const g = p.game && typeof p.game === "object" && /^\d{1,20}$/.test(String(p.game.id || ""))
    ? { id: String(p.game.id), name: String(p.game.name || "").slice(0, 100), boxArt: /^https:\/\//.test(p.game.boxArt || "") ? String(p.game.boxArt).slice(0, 300) : "" }
    : null;
  const tags = [...new Set((Array.isArray(p.tags) ? p.tags : []).map((t) => String(t).trim()).filter((t) => TAG_RE.test(t)))].slice(0, 10);
  const language = LANG_RE.test(p.language || "") ? p.language : "";
  const labels = [...new Set((Array.isArray(p.labels) ? p.labels : []).map(String).filter((l) => /^[A-Za-z]{1,40}$/.test(l)))].sort();
  // live : pré-réglage envoyé au début (online) ou à la fin (offline) du live ; exclusif avec la scène.
  const live = ["online", "offline"].includes(p.live) ? p.live : "";
  return { id, name, title, game: g, tags, language, labels, branded: !!p.branded, scene: live ? "" : String(p.scene || "").slice(0, 200), live };
}
const cleanProfiles = (list) => (Array.isArray(list) ? list.map(cleanProfile).filter(Boolean).slice(0, MAX_PROFILES) : []);
// Pré-réglage → corps de applyInfo. known = identifiants des classifications telles que Twitch les donne
// (GET /content_classification_labels) : celles absentes du pré-réglage sont décochées (sauf MatureGame, réglée par Twitch).
const profileToInfo = (p, known) => ({
  title: p.title, gameId: p.game ? p.game.id : null, tags: p.tags, ...(p.language ? { language: p.language } : {}), branded: p.branded,
  labels: Object.fromEntries([...new Set([...known, ...p.labels])].map((id) => [id, p.labels.includes(id)])),
});

module.exports = {
  start(hark) {
    const me = () => hark.twitch.broadcaster;
    const canEdit = () => !!me()?.scopes?.includes(SCOPE);
    let labels = null; // classification du contenu, en français
    let current = null; // dernières infos lues
    const viewers = new Map(); // id du jeu → { at, total, capped, tags }

    async function loadLabels() {
      if (labels) return labels;
      const r = await hark.twitch.helix("GET", "/content_classification_labels?locale=fr-FR");
      labels = (r?.data || []).map((l) => ({ id: l.id, name: l.name, description: l.description }));
      return labels;
    }

    async function gameInfo(id) {
      if (!id) return null;
      const r = await hark.twitch.helix("GET", "/games?id=" + encodeURIComponent(id));
      const g = r?.data?.[0];
      return g ? { id: g.id, name: g.name, boxArt: boxArt(g.box_art_url) } : null;
    }

    async function readInfo() {
      const b = me();
      if (!b) return null;
      // Gardées 10 s : une page web qui appellerait /state en boucle n'use pas le quota de l'API Twitch.
      // (channel.update, « connected » et applyInfo les oublient : un vrai changement est relu tout de suite.)
      if (current && Date.now() - current.at < 10000) return current;
      const r = await hark.twitch.helix("GET", "/channels?broadcaster_id=" + encodeURIComponent(b.id));
      const c = r?.data?.[0];
      if (!c) return null;
      current = {
        at: Date.now(),
        login: c.broadcaster_login,
        title: c.title || "",
        game: c.game_id ? (await gameInfo(c.game_id).catch(() => null)) || { id: c.game_id, name: c.game_name, boxArt: "" } : null,
        tags: Array.isArray(c.tags) ? c.tags : [],
        language: c.broadcaster_language || "fr",
        labels: Array.isArray(c.content_classification_labels) ? c.content_classification_labels : [],
        branded: !!c.is_branded_content,
      };
      return current;
    }

    // Spectateurs d'une catégorie (somme des 100 plus gros lives).
    async function stats(gameId) {
      const hit = viewers.get(gameId);
      if (hit && Date.now() - hit.at < VIEWERS_TTL) return hit;
      const r = await hark.twitch.helix("GET", "/streams?first=100&game_id=" + encodeURIComponent(gameId));
      const list = r?.data || [];
      const out = { at: Date.now(), total: list.reduce((n, s) => n + (s.viewer_count || 0), 0), capped: list.length >= 100 };
      viewers.set(gameId, out);
      if (viewers.size > 300) viewers.delete(viewers.keys().next().value);
      return out;
    }

    // Tags d'une catégorie : jusqu'à 300 lives du jeu, et ses lives dans la langue du streameur (relus toutes les 10 min).
    const samples = new Map();
    async function tagSample(gameId, lang) {
      const key = gameId + ":" + lang;
      const hit = samples.get(key);
      if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit;
      const all = [];
      let after = "";
      for (let page = 0; page < 3; page++) {
        const r = await hark.twitch.helix("GET", "/streams?first=100&game_id=" + encodeURIComponent(gameId) + (after ? "&after=" + encodeURIComponent(after) : ""));
        all.push(...(r?.data || []));
        after = r?.pagination?.cursor || "";
        if (!after || (r?.data || []).length < 100) break;
      }
      let local = null;
      if (lang && lang !== "other") {
        const r = await hark.twitch.helix("GET", "/streams?first=100&game_id=" + encodeURIComponent(gameId) + "&language=" + encodeURIComponent(lang)).catch(() => null);
        if (r?.data?.length) local = countTags(r.data);
      }
      const out = { at: Date.now(), all: countTags(all), local };
      samples.set(key, out);
      if (samples.size > 100) samples.delete(samples.keys().next().value);
      return out;
    }

    // Référence : tags des 100 plus gros lives de Twitch, toutes catégories (relue toutes les 30 min).
    let baseline = null;
    async function base() {
      if (baseline && Date.now() - baseline.at < BASELINE_TTL) return baseline.counts;
      const r = await hark.twitch.helix("GET", "/streams?first=100");
      baseline = { at: Date.now(), counts: countTags(r?.data || []) };
      return baseline.counts;
    }

    // Jeux les plus regardés (pour écarter les tags qui en parlent), relus toutes les heures.
    let top = null;
    async function topGames() {
      if (top && Date.now() - top.at < 60 * 60 * 1000) return top.names;
      const r = await hark.twitch.helix("GET", "/games/top?first=100");
      top = { at: Date.now(), names: (r?.data || []).map((g) => g.name) };
      return top.names;
    }

    // Plusieurs pages de lives (100 par page) : un plus grand vocabulaire de tags pour la complétion.
    async function streamPages(route, pages) {
      const all = [];
      let after = "";
      for (let i = 0; i < pages; i++) {
        const r = await hark.twitch.helix("GET", route + (after ? "&after=" + encodeURIComponent(after) : ""));
        all.push(...(r?.data || []));
        after = r?.pagination?.cursor || "";
        if (!after || (r?.data || []).length < 100) break;
      }
      return all;
    }
    // Vocabulaire de tags pour la complétion : 500 lives de Twitch, relus toutes les 30 min.
    let wide = null;
    async function baseWide() {
      if (wide && Date.now() - wide.at < BASELINE_TTL) return wide.counts;
      wide = { at: Date.now(), counts: countTags(await streamPages("/streams?first=100", 5)) };
      return wide.counts;
    }
    // Lives dans la langue du streameur, toutes catégories (300), relus toutes les 30 min.
    const langBase = new Map();
    async function baseLang(lang) {
      if (!lang || lang === "other") return null;
      const hit = langBase.get(lang);
      if (hit && Date.now() - hit.at < BASELINE_TTL) return hit.counts;
      const counts = countTags(await streamPages("/streams?first=100&language=" + encodeURIComponent(lang), 3));
      langBase.set(lang, { at: Date.now(), counts });
      return counts;
    }
    // Tags déjà utilisés par le streameur (enregistrés par Hark!, et ceux de sa chaîne).
    const usedTags = () => [...new Set([...(hark.storage?.read("tags-utilises.json", []) || []), ...(current?.tags || [])])];

    const state = async () => {
      const b = me();
      if (!b) return { connected: false };
      const [info, l] = await Promise.all([readInfo(), loadLabels().catch(() => [])]);
      // Vocabulaire de la complétion des tags préparé dès l'ouverture de la page (sans la faire attendre).
      if (info) { baseWide().catch(() => {}); baseLang(info.language).catch(() => {}); }
      return { connected: true, canEdit: canEdit(), info, labels: l };
    };

    hark.http.get("/state", async () => {
      try { return { json: await state() }; } catch (err) { return twitchError(err); }
    });

    // Recherches : 30 par minute au plus (jusqu'à 22 appels à l'API Twitch chacune), et le même mot
    // n'est pas recherché deux fois en une minute. Quelqu'un qui tape n'atteint jamais la limite ;
    // une page web qui appellerait /search en boucle n'use pas le quota de l'API Twitch.
    // Catégories qui ressemblent à ce nom. Le nom tapé d'abord, puis, à ressemblance égale, les catégories les plus regardées.
    // Sans cela, un jeu peu regardé d'une grande série (Resident Evil 6) n'apparaissait pas, même écrit en entier. Le nom
    // exact est aussi demandé à part : la recherche de Twitch peut l'oublier.
    async function findGames(q) {
      const [r, named] = await Promise.all([
        hark.twitch.helix("GET", "/search/categories?first=100&query=" + encodeURIComponent(q)),
        hark.twitch.helix("GET", "/games?" + nameForms(q).map((n) => "name=" + encodeURIComponent(n)).join("&")).catch(() => null),
      ]);
      const byId = new Map(); // deux jeux différents peuvent avoir le même nom (Resident Evil 4) : les deux restent
      for (const g of [...(named?.data || []), ...(r?.data || [])]) {
        if (!byId.has(g.id)) byId.set(g.id, { id: g.id, name: g.name, boxArt: boxArt(g.box_art_url), rank: byId.size, match: gameMatch(q, g.name) });
      }
      return [...byId.values()].sort((a, b) => b.match - a.match || a.rank - b.rank);
    }
    const searches = new Map(); // mot -> { at, results }
    let searchTimes = [];
    hark.http.get("/search", async ({ query }) => {
      const q = String(query.q || "").replace(/\s+/g, " ").trim().slice(0, 100);
      if (!q || !me()) return { json: { results: [] } };
      const now = Date.now();
      const key = q.toLowerCase();
      const known = searches.get(key);
      if (known && now - known.at < 60000) return { json: { results: known.results } };
      searchTimes = searchTimes.filter((t) => now - t < 60000);
      if (searchTimes.length >= 30) return { status: 429, text: "Trop de recherches : attends un instant." };
      searchTimes.push(now);
      try {
        const games = (await findGames(q)).slice(0, SEARCH_STATS);
        await Promise.all(games.map(async (g) => {
          try { const s = await stats(g.id); g.viewers = s.total; g.capped = s.capped; } catch {}
        }));
        games.sort((a, b) => b.match - a.match || (b.viewers || 0) - (a.viewers || 0) || a.rank - b.rank);
        const results = games.map(({ rank, match, ...g }) => g);
        if (searches.size >= 200) searches.clear();
        searches.set(key, { at: now, results });
        return { json: { results } };
      } catch (err) { return twitchError(err); }
    });

    hark.http.get("/tags", async ({ query }) => {
      const id = String(query.game || "");
      if (!/^\d{1,20}$/.test(id) || !me()) return { json: { tags: [] } };
      try {
        const lang = LANG_RE.test(query.lang || "") ? query.lang : (current?.language || "");
        const [s, b, t] = await Promise.all([tagSample(id, lang), base().catch(() => null), topGames().catch(() => [])]);
        return { json: { tags: rankTags(s.all, b, String(query.name || "").slice(0, 100), s.local, lang, t) } };
      } catch { return { json: { tags: [] } }; }
    });

    hark.http.get("/tag-complete", async ({ query }) => {
      const q = String(query.q || "").slice(0, 25);
      if (!norm(q) || !me()) return { json: { tags: [] } };
      const lang = LANG_RE.test(query.lang || "") ? query.lang : (current?.language || "");
      const id = /^\d{1,20}$/.test(query.game || "") ? query.game : "";
      const [sample, b, bl] = await Promise.all([
        id ? tagSample(id, lang).catch(() => null) : null, baseWide().catch(() => null), baseLang(lang).catch(() => null),
      ]);
      // La catégorie choisie compte le plus, puis ta langue, puis l'ensemble de Twitch.
      const weigh = (p, w) => (p ? { streams: p.streams / w, tags: p.tags } : null);
      return { json: { tags: completeTags(q, [weigh(sample?.all, 3), weigh(sample?.local, 3), weigh(bl, 2), b], usedTags()) } };
    });

    // Envoie à Twitch ce qui diffère des infos actuelles. json = { title, gameId, tags, language, labels: { id: bool }, branded }
    // (chaque clé facultative). Renvoie { status, text } en cas de refus, sinon { changed, ...état }.
    async function applyInfo(json, why = "") {
      const b = me();
      if (!b) return { status: 409, text: "Connecte d'abord ton compte Twitch." };
      if (!canEdit()) return { status: 403, text: "Reconnecte ton compte Twitch pour donner à Hark! le droit de modifier tes infos de stream." };
      if (!json || typeof json !== "object") return { status: 400, text: "Infos manquantes." };
      const before = current || (await readInfo());
      const body = {};
      if (typeof json.title === "string") {
        const title = json.title.replace(/\s+/g, " ").trim();
        if (!title) return { status: 400, text: "Le titre ne peut pas être vide." };
        if (title.length > 140) return { status: 400, text: "Le titre fait plus de 140 caractères." };
        if (title !== before?.title) body.title = title;
      }
      if (json.gameId !== undefined) {
        const id = json.gameId === null ? "" : String(json.gameId);
        if (id && !/^\d{1,20}$/.test(id)) return { status: 400, text: "Catégorie invalide." };
        if (id !== (before?.game?.id || "")) body.game_id = id; // "" : retire la catégorie
      }
      if (Array.isArray(json.tags)) {
        const tags = [...new Set(json.tags.map((t) => String(t).trim()).filter(Boolean))];
        if (tags.length > 10) return { status: 400, text: "10 tags au maximum." };
        const bad = tags.find((t) => !TAG_RE.test(t));
        if (bad) return { status: 400, text: `Tag « ${bad.slice(0, 30)} » refusé : 25 caractères au plus, lettres et chiffres seulement (pas d'espace ni de symbole).` };
        if (JSON.stringify(tags) !== JSON.stringify(before?.tags || [])) body.tags = tags;
      }
      if (typeof json.language === "string") {
        if (!LANG_RE.test(json.language)) return { status: 400, text: "Langue invalide." };
        if (json.language !== before?.language) body.broadcaster_language = json.language;
      }
      if (json.labels && typeof json.labels === "object") {
        const known = new Set((await loadLabels().catch(() => [])).map((l) => l.id));
        const changes = Object.entries(json.labels)
          .filter(([id, on]) => known.has(id) && id !== "MatureGame" && (before?.labels || []).includes(id) !== !!on)
          .map(([id, on]) => ({ id, is_enabled: !!on }));
        if (changes.length) body.content_classification_labels = changes;
      }
      if (typeof json.branded === "boolean" && json.branded !== before?.branded) body.is_branded_content = json.branded;
      if (!Object.keys(body).length) return { changed: false, ...(await state()) };
      try {
        await hark.twitch.helix("PATCH", "/channels?broadcaster_id=" + encodeURIComponent(b.id), body);
      } catch (err) {
        hark.log("Infos non enregistrées" + why + " :", err.message);
        return twitchError(err);
      }
      hark.log("Infos de stream mises à jour" + why + " :", Object.keys(body).join(", "));
      if (body.tags && hark.storage) {
        const used = [...new Set([...body.tags, ...(hark.storage.read("tags-utilises.json", []) || [])])].slice(0, 100);
        hark.storage.write("tags-utilises.json", used);
      }
      current = null; // relu sur Twitch juste après
      const s = await state();
      hark.broadcast("info", s);
      return { changed: true, ...s };
    }
    const reply = (r) => (r.status ? r : { json: r });
    const knownLabels = async () => (await loadLabels().catch(() => [])).map((l) => l.id);

    hark.http.post("/save", async ({ json }) => reply(await applyInfo(json)));

    // --- Pré-réglages : jeux d'infos enregistrés, appliqués en un clic ou au passage sur une scène d'OBS -----------------
    const PROFILES = "profils.json";
    const readProfiles = () => cleanProfiles(hark.storage?.read(PROFILES, []));
    const writeProfiles = (list) => { hark.storage.write(PROFILES, list); hark.broadcast("profiles", list); return list; };
    let obsScene = null;
    let obsScenes = [];

    async function sceneList() {
      try {
        const st = await hark.obs.status();
        if (!st.connected) return { connected: false, scenes: [], current: null };
        const r = await hark.obs.scenes();
        obsScenes = r.scenes || [];
        return { connected: true, scenes: obsScenes, current: r.current || st.scene || null };
      } catch { return { connected: false, scenes: [], current: null }; }
    }

    hark.http.get("/profiles", async () => ({ json: { profiles: readProfiles(), obs: await sceneList() } }));

    // Ajoute (sans id) ou remplace (avec id) un pré-réglage.
    hark.http.post("/profiles/save", async ({ json }) => {
      const list = readProfiles();
      const p = cleanProfile({ ...json, id: json?.id || newId(list) });
      if (!p) return { status: 400, text: "Pré-réglage invalide : il faut au moins un nom et un titre." };
      const clash = list.find((x) => x.id !== p.id && x.name.toLowerCase() === p.name.toLowerCase());
      if (clash) return { status: 409, text: `Un pré-réglage s'appelle déjà « ${p.name} ».` };
      if (p.scene) for (const x of list) if (x.id !== p.id && x.scene === p.scene) x.scene = ""; // une scène = un pré-réglage
      if (p.live) for (const x of list) if (x.id !== p.id && x.live === p.live) x.live = ""; // début / fin du live : un pré-réglage
      const i = list.findIndex((x) => x.id === p.id);
      if (i < 0 && list.length >= MAX_PROFILES) return { status: 400, text: MAX_PROFILES + " pré-réglages au maximum." };
      if (i < 0) list.push(p); else list[i] = p;
      return { json: { profiles: writeProfiles(list), profile: p } };
    });

    hark.http.post("/profiles/delete", async ({ json }) => {
      const list = readProfiles();
      return { json: { profiles: writeProfiles(list.filter((x) => x.id !== String(json?.id || ""))) } };
    });

    hark.http.post("/profiles/apply", async ({ json }) => {
      const p = readProfiles().find((x) => x.id === String(json?.id || ""));
      if (!p) return { status: 404, text: "Pré-réglage introuvable." };
      return reply(await applyInfo(profileToInfo(p, await knownLabels()), ` (pré-réglage « ${p.name} »)`));
    });

    // Passage sur une scène d'OBS liée à un pré-réglage : ses infos partent sur Twitch. La première scène connue (démarrage
    // de Hark!, connexion d'OBS) ne déclenche rien : seulement un vrai changement de scène.
    hark.on("obs:scene", async (scene) => {
      const prev = obsScene;
      obsScene = scene;
      if (!scene || prev === null || prev === scene) return;
      const p = readProfiles().find((x) => x.scene === scene);
      if (!p || !me()) return;
      const r = await applyInfo(profileToInfo(p, await knownLabels()), ` (scène « ${scene} »)`);
      hark.broadcast("profile-applied", { id: p.id, name: p.name, scene, ok: !r.status, changed: !!r.changed, error: r.status ? r.text : "" });
    });
    Promise.resolve().then(() => hark.obs.status()).then((st) => { if (obsScene === null) obsScene = st.scene || null; }).catch(() => {});

    // Début ou fin du live : le pré-réglage choisi pour ce moment part sur Twitch (par exemple un titre « hors live »).
    for (const [event, live, label] of [["twitch:stream.online", "online", "début du live"], ["twitch:stream.offline", "offline", "fin du live"]]) {
      hark.on(event, async (e) => {
        if (e && e._test) return; // « Tester » de l'accueil : ne change pas la vraie chaîne
        const p = readProfiles().find((x) => x.live === live);
        if (!p || !me()) return;
        const r = await applyInfo(profileToInfo(p, await knownLabels()), ` (${label})`);
        hark.broadcast("profile-applied", { id: p.id, name: p.name, when: label, ok: !r.status, changed: !!r.changed, error: r.status ? r.text : "" });
      });
    }

    // --- Jeu lancé : sa catégorie est proposée, jamais envoyée sans un clic ---------------------------------------
    const GAMES = "jeux.json"; // { jeu : { id, name, boxArt } } : catégories choisies à la main
    let game = null; // jeu que montre OBS ; une capture sans programme connu (écran) ne dit pas lequel
    let category = null; // sa catégorie, ou null
    let later = ""; // jeu dont la proposition a été repoussée, jusqu'à ce qu'il soit relancé
    let gameSeq = 0, retry = null;
    const sameStart = (g) => gameKey(g) + ":" + g.since;

    async function guess(g) {
      const kept = hark.storage?.read(GAMES, {})?.[gameKey(g)];
      if (kept?.id) return kept;
      for (const name of gameNames(g)) {
        const same = (await findGames(name)).filter((x) => x.match >= 4); // le même nom, pas seulement un nom qui ressemble
        const best = same.filter((x) => x.match === same[0].match);
        if (best.length > 1) await Promise.all(best.slice(0, 5).map(async (x) => { x.viewers = (await stats(x.id).catch(() => null))?.total || 0; }));
        if (best.length) { const [{ id, name: n, boxArt: art }] = best.sort((a, b) => (b.viewers || 0) - (a.viewers || 0)); return { id, name: n, boxArt: art }; }
      }
      return null;
    }

    async function gameIs(g, again = false) {
      const my = ++gameSeq;
      clearTimeout(retry);
      game = g && g.known ? g : null;
      category = null;
      if (game && canEdit()) {
        let found = null;
        try { found = await guess(game); } catch (err) { hark.log("Catégorie du jeu introuvable :", err.message); }
        if (my !== gameSeq) return;
        category = found;
        // Pendant son chargement, un jeu n'a pas toujours encore son vrai titre : un second essai.
        if (!found && !again) {
          retry = setTimeout(async () => {
            const now = await hark.obs.game().catch(() => null);
            if (my === gameSeq && now && sameStart(now) === sameStart(g)) gameIs(now, true);
          }, 20000);
          retry.unref?.();
        }
      }
      hark.broadcast("game", null); // les pages relisent /game
    }

    // Ce que les pages montrent : null s'il n'y a rien à proposer (pas de jeu, déjà la bonne catégorie, repoussé).
    async function proposal() {
      if (!game || !canEdit() || later === sameStart(game)) return null;
      const info = await readInfo();
      if (!info || (category && info.game?.id === category.id)) return null;
      const p = category && readProfiles().find((x) => x.game?.id === category.id);
      return { game: gameNames(game)[0] || game.exe, category, profile: p ? { id: p.id, name: p.name } : null };
    }
    hark.http.get("/game", async () => {
      try { return { json: { proposal: await proposal() } }; } catch (err) { return twitchError(err); }
    });
    hark.http.post("/game/apply", async () => {
      if (!game || !category) return { status: 409, text: "Ce jeu n'est plus lancé." };
      return reply(await applyInfo({ gameId: category.id }, " (jeu lancé)"));
    });
    hark.http.post("/game/later", async () => {
      if (game) later = sameStart(game);
      hark.broadcast("game", null);
      return { json: { proposal: null } };
    });
    // Catégorie choisie à la main pour ce jeu : retenue pour les prochaines fois. Rien n'est envoyé à Twitch.
    hark.http.post("/game/choose", async ({ json }) => {
      const id = String(json?.id || "");
      if (!/^\d{1,20}$/.test(id)) return { status: 400, text: "Catégorie invalide." };
      if (!game) return { status: 409, text: "Ce jeu n'est plus lancé." };
      const key = gameKey(game);
      let chosen;
      try { chosen = await gameInfo(id); } catch (err) { return twitchError(err); }
      if (!chosen) return { status: 404, text: "Catégorie introuvable sur Twitch." };
      const { [key]: _, ...others } = hark.storage.read(GAMES, {}) || {};
      hark.storage.write(GAMES, Object.fromEntries([...Object.entries(others).slice(-199), [key, chosen]]));
      if (game && gameKey(game) === key) { gameSeq++; clearTimeout(retry); category = chosen; }
      hark.broadcast("game", null);
      return { json: { proposal: await proposal().catch(() => null) } };
    });
    hark.on("obs:game", (g) => gameIs(g));
    const readGame = () => Promise.resolve().then(() => hark.obs.game()).then((g) => (g ? gameIs(g) : null)).catch(() => {});
    readGame();

    // Changement fait ailleurs (Twitch, OBS, autre outil) : toutes les pages ouvertes se mettent à jour.
    hark.on("twitch:channel.update", async (e) => {
      if (e && e._test) return;
      current = null;
      try { hark.broadcast("info", await state()); } catch (err) { hark.log("Relecture des infos impossible :", err.message); }
    });
    hark.on("connected", async () => {
      current = null;
      try { hark.broadcast("info", await state()); } catch {}
      readGame();
    });
  },
};
module.exports.rankTags = rankTags; // pour tools/test-infos-stream.js
module.exports.countTags = countTags;
module.exports.gameNames = gameNames;
module.exports.gameKey = gameKey;
module.exports.otherGameKeys = otherGameKeys;
module.exports.completeTags = completeTags;
module.exports.cleanProfile = cleanProfile;
module.exports.profileToInfo = profileToInfo;
