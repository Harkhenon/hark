// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Annonce Discord, avec un faux « hark » et un faux Discord : aucun message n'est envoyé.
// Une annonce par live (doublon, redémarrage, coupure), essais, mentions, pannes, et adresse secrète jamais divulguée.
//   node tools/test-annonce-discord.js

const plugin = require("../plugins/annonce-discord/main.js");
const manifest = require("../plugins/annonce-discord/plugin.json");
const template = require("../server/assets/core/template.js");
const { validateManifest } = require("../server/core/plugin-manifest");
const { check, finish, interrupted } = require("./test-lib");

const TOKEN = "jeton_prive-" + "x".repeat(56), URL_OK = "https://discord.com/api/webhooks/123456789012345678/" + TOKEN;
plugin.T.timeout = 60;
let asked = [], answer = null;
const reply = (status, json = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => json });
globalThis.fetch = async (url, o = {}) => {
  asked.push({ url, method: o.method || "GET", body: o.body ? JSON.parse(o.body) : null, redirect: o.redirect });
  return answer ? answer(url, o) : reply(200, { name: "Annonces", token: TOKEN });
};
const posts = () => asked.filter((a) => a.method === "POST");

function open({ files = {}, settings = {}, live = null, title = "Titre @everyone", game = "Celeste", twitchDown = false } = {}) {
  const S = { ...manifest.settings, ...settings }, on = {}, routes = {}, out = [];
  const write = (f, v) => { files[f] = structuredClone(v); };
  plugin.start({
    settings: { get: () => S },
    storage: { read: (f, d) => (f in files ? structuredClone(files[f]) : d), write },
    twitch: { broadcaster: { id: "100", login: "moi" }, helix: async (m, p) => {
      if (twitchDown) throw new Error("Twitch");
      return p.startsWith("/channels") ? { data: [{ broadcaster_name: "Moi", title, game_name: game }] } : { data: live ? [live] : [] };
    } },
    template, home: { set: (c) => out.push(c) }, broadcast: (...a) => out.push(a), log: (...a) => out.push(a),
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
    on: (ev, fn) => { on[ev] = fn; },
  });
  const ask = async (r, json) => { const x = await routes[r]({ json, query: {} }); out.push(x); return x; };
  return { S, files, out, ask, online: (id, at = new Date().toISOString(), extra = {}) => on["twitch:stream.online"]({ id, started_at: at, ...extra }), offline: () => on["twitch:stream.offline"]({}) };
}

(async () => {
  const m = validateManifest(manifest, require("path").join(__dirname, "../plugins/annonce-discord"));
  check("fiche : Discord est le seul site joint, rien n'est écrit dans le chat", m.permissions.network.join() === "discord.com" && !m.permissions.chat.length && m.permissions.helix.every((x) => x.startsWith("GET ")));

  // Les bloqueurs de publicité cachent les éléments nommés « ad-… » : le champ de l'adresse disparaissait.
  const page = ["panel.html", "panel.js"].map((f) => require("fs").readFileSync(require("path").join(__dirname, "../plugins/annonce-discord/public", f), "utf8")).join("");
  check("panneau : aucun nom pris pour une publicité par un bloqueur", !/["'\s.#](ads?|advert|banner|sponsor|promo)[-_"']/i.test(page));

  let h = open();
  await h.online("1");
  check("aucun salon relié : rien n'est envoyé", !asked.length);
  const wrong = ["", "https://evil.example/api/webhooks/123456789012345678/" + TOKEN, "http://discord.com/api/webhooks/123456789012345678/" + TOKEN,
    "https://discord.com.evil.example/api/webhooks/123456789012345678/" + TOKEN, "https://discord.com@evil.example/api/webhooks/123456789012345678/" + TOKEN, "https://discord.com/api/webhooks/123456789012345678/../../x", null];
  let refused = true;
  for (const url of wrong) refused &&= (await h.ask("POST /webhook", { url })).status === 400;
  check("adresse : seul un vrai webhook Discord est accepté, sans rien contacter sinon", refused && !asked.length);
  answer = () => reply(404);
  check("adresse supprimée côté Discord : refusée et pas gardée", (await h.ask("POST /webhook", { url: URL_OK })).status === 400 && !h.files["webhook.secret.json"]);
  answer = null; asked = [];
  let r = await h.ask("POST /webhook", { url: URL_OK.replace("discord.com/api", "canary.discord.com/api/v9") });
  check("adresse vérifiée par une simple lecture, puis gardée dans un fichier secret", r.json?.configured && r.json.name === "Annonces" && asked.length === 1 && asked[0].method === "GET" && asked[0].url.startsWith("https://discord.com/api/v10/") && h.files["webhook.secret.json"].token === TOKEN);

  asked = [];
  await h.online("10", undefined, { _test: true });
  check("événement de test : rien n'est envoyé", !asked.length);
  const reserved = [];
  answer = () => { reserved.push(h.files["annonces.json"]?.sent.at(-1)?.id); return reply(200); };
  await Promise.all([h.online("10"), h.online("10")]); await h.online("10");
  check("une seule annonce par live, retenue avant l'envoi", posts().length === 1 && reserved.join() === "10");
  let b = posts()[0].body;
  check("message : texte, carte avec titre, catégorie et lien", b.content === "🔴 Moi est en live ! On est sur Celeste." && b.embeds[0].title === "Titre @everyone" && b.embeds[0].description === "Celeste" && b.embeds[0].url === "https://www.twitch.tv/moi", JSON.stringify(b));
  check("sans mention choisie, personne n'est prévenu", JSON.stringify(b.allowed_mentions) === '{"parse":[]}' && posts()[0].redirect === "error");
  h = open({ files: h.files }); await h.online("10");
  check("redémarrage de Hark! : pas de seconde annonce", posts().length === 1);
  h.offline(); await h.online("11");
  check("coupure courte : pas de seconde annonce", posts().length === 1);
  await h.online("12", new Date(Date.now() + 45 * 60000).toISOString());
  check("nouveau live plus tard : annoncé", posts().length === 2);

  const files = () => ({ "webhook.secret.json": { id: "123456789012345678", token: TOKEN, name: "A" } });
  const sentWith = async (o) => { asked = []; answer = null; const x = open({ files: files(), ...o }); await x.online("20"); return posts()[0]?.body; };
  b = await sentWith({ settings: { mention: "everyone" } });
  check("mention @everyone", b.content.startsWith("@everyone ") && b.allowed_mentions.parse.join() === "everyone");
  b = await sentWith({ settings: { mention: "role", role: "987654321098765432" } });
  check("mention d'un rôle, lui seul", b.content.startsWith("<@&987654321098765432> ") && !b.allowed_mentions.parse.length && b.allowed_mentions.roles.join() === "987654321098765432");
  b = await sentWith({ settings: { mention: "role", role: "n'importe quoi" } });
  check("rôle invalide : annonce sans mention", b.content.startsWith("🔴") && !b.allowed_mentions.roles);
  b = await sentWith({ settings: { card: false } });
  check("sans carte : le lien est dans le message", b.content.endsWith("\nhttps://www.twitch.tv/moi") && !b.embeds);
  b = await sentWith({ settings: { text: "{titre}" }, title: "😀".repeat(3000), game: "" });
  check("textes trop longs coupés aux limites de Discord", [...b.content].length === 2000 && [...b.embeds[0].title].length === 256);
  b = await sentWith({ twitchDown: true });
  check("Twitch ne répond pas : annonce quand même, avec le lien", b?.content === "🔴 moi est en live !" && b.embeds[0].url.endsWith("/moi"));
  check("annonces désactivées : rien n'est envoyé", !(await sentWith({ settings: { enabled: false } })));

  // Pannes
  asked = []; h = open({ files: files(), settings: { mention: "everyone" }, live: { id: "30", started_at: new Date().toISOString() } });
  let n = 0; answer = () => (++n === 1 ? reply(429, { retry_after: 0.01 }) : reply(200)); await h.online("29");
  check("Discord demande d'attendre : un seul nouvel essai", posts().length === 2 && h.files["annonces.json"].sent.at(-1).state === "ok");
  asked = []; answer = (u) => { throw new Error("échec vers " + u); }; await h.online("30"); await h.online("30");
  check("Discord injoignable : pas de renvoi automatique, envoi dit incertain", posts().length === 1 && h.files["annonces.json"].sent.at(-1).state === "unsure");
  answer = () => reply(500); await h.ask("POST /essai"); answer = () => reply(404); await h.ask("POST /essai");
  asked = []; answer = null; r = await h.ask("POST /annoncer");
  check("envoi incertain : « Annoncer maintenant » demande d'abord de vérifier le salon", r.status === 409 && !posts().length);
  r = await h.ask("POST /annoncer", { confirm: true });
  check("« Annoncer maintenant » : rattrape l'annonce du live en cours", r.json?.last.state === "ok" && posts().length === 1 && posts()[0].body.content.startsWith("@everyone"));
  await h.online("30");
  check("annoncé à la main : l'événement de Twitch ne double pas", posts().length === 1);
  r = await h.ask("POST /annoncer", { confirm: true });
  check("live déjà annoncé : « Annoncer maintenant » refusé", r.status === 409 && posts().length === 1);
  for (const manualFirst of [false, true]) {
    asked = []; answer = () => new Promise((ok) => setTimeout(() => ok(reply(200)), 20));
    const x = open({ files: files(), live: { id: "31", started_at: new Date().toISOString() } });
    const go = [() => x.online("31"), () => x.ask("POST /annoncer", { confirm: true })];
    if (manualFirst) go.reverse();
    await Promise.all(go.map((f) => f()));
    check(`événement et bouton en même temps (${manualFirst ? "bouton" : "événement"} d'abord) : un seul envoi`, posts().length === 1);
  }
  asked = []; answer = () => reply(404); const ko = open({ files: files(), live: { id: "32", started_at: new Date().toISOString() } });
  await ko.online("32"); answer = null; r = await ko.ask("POST /annoncer");
  check("annonce en échec : rattrapée sans confirmation", r.json?.last.state === "ok" && posts().length === 2);
  asked = []; r = await h.ask("POST /essai");
  check("essai : marqué comme tel, sans mention", posts()[0].body.content.startsWith("Essai de Hark! :") && !posts()[0].body.content.includes("@everyone") && !posts()[0].body.allowed_mentions.parse.length);
  asked = []; const twice = await Promise.all([h.ask("POST /essai"), h.ask("POST /essai")]);
  check("double clic : un seul envoi", posts().length === 1 && twice.some((x) => x.status === 409));
  asked = []; const idle = open({ files: files() });
  check("« Annoncer maintenant » refusé hors live", (await idle.ask("POST /annoncer")).status === 409 && !asked.length);
  const prev = await idle.ask("GET /apercu");
  check("aperçu : message composé, rien n'est envoyé", prev.json.content.startsWith("🔴 Moi") && prev.json.embed.title && !asked.length);

  asked = []; const v = await idle.ask("POST /verifier"), bare = await open().ask("POST /verifier"), off = await open({ files: files(), settings: { enabled: false } }).ask("POST /verifier");
  check("répétition générale : salon vérifié par une simple lecture, message prévu donné", v.json.ok && v.json.text.includes("🔴 Moi est en live") && asked.length === 1 && asked[0].method === "GET");
  check("répétition générale : sans salon ou en pause, c'est dit", !bare.json.ok && !off.json.ok);
  answer = () => reply(404); const dead = await idle.ask("POST /verifier"); answer = null;
  check("répétition générale : webhook supprimé, c'est dit", !dead.json.ok && dead.json.text.includes("nouveau webhook"));

  const said = JSON.stringify([h.out, idle.out, h.files["annonces.json"]]);
  check("l'adresse secrète n'apparaît ni dans les réponses, ni au journal, ni sur l'accueil", !said.includes(TOKEN) && !said.includes("123456789012345678"));
  await h.ask("POST /webhook", { clear: true }); asked = []; await h.online("40");
  check("salon oublié : adresse effacée, plus d'envoi", !JSON.stringify(h.files["webhook.secret.json"]).includes(TOKEN) && !asked.length);
  finish();
})().catch(interrupted);
