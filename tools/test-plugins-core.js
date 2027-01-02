// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du gestionnaire de plugins (server/core/plugins.js et plugin-*.js) : contrôle de plugin.json, accord de
// l'utilisateur, installation, renommage, autorisations de chaque demande d'un plugin, pages, réglages et plantages.
// Vrais processus de plugins, données dans un dossier temporaire, rien ne sort de l'ordinateur.
//   node tools/test-plugins-core.js
// HARK_TEST_DUMP=<fichier> : écrit aussi les résumés et les réponses, pour comparer deux versions.

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { createPluginManager } = require("../server/core/plugins");
const { createHttp } = require("../server/core/http");
const { makeZip } = require("./test-update-lib");
const { check, finish, wait, until, refusal, readJson, writeJson, interrupted } = require("./test-lib");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-plugins-"));
const rootDir = path.join(tmp, "app"), dataDir = path.join(tmp, "data"), outputDir = path.join(tmp, "out");
const PLUGINS = path.join(rootDir, "plugins"), BUNDLED = path.join(rootDir, "server", "plugins-officiels");
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(rootDir, "..", "dehors.txt"), "secret");

const state = () => readJson(path.join(dataDir, "plugins.json"), { plugins: {} }).plugins;
function write(base, id, manifest, files = {}) {
  for (const [name, text] of Object.entries({ "plugin.json": typeof manifest === "string" ? manifest : JSON.stringify({ id, name: id, ...manifest }), ...files })) {
    const file = path.join(base, id, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
}

const logs = [], calls = [], dump = {};
let changes = 0, uncaught = null, scene = "Jeu";
process.on("uncaughtException", (err) => { uncaught = err; });

const ECHO = `exports.start = (hark) => {
  const seen = [];
  const env = () => { try { return Object.keys(process.env).filter((k) => /TOKEN|SECRET/.test(k)); } catch { return []; } }; // (Deno refuse)
  hark.on("twitch:channel.follow", (e) => seen.push(["follow", e.user_name]));
  hark.on("connected", (b) => seen.push(["connected", b && b.login]));
  hark.on("settings", (s) => seen.push(["settings", s.texte]));
  hark.on("obs:game", (g) => seen.push(["game", g && g.exe]));
  hark.on("home:action", (a) => seen.push(["home", a]));
  hark.http.get("/vu", () => ({ json: { seen, broadcaster: hark.twitch.broadcaster, env: env() } }));
  hark.http.get("/texte", (r) => ({ text: "bonjour " + r.query.nom }));
  hark.http.get("/bizarre", () => ({ status: 9999, contentType: "text/html<script>", body: "x" }));
  hark.http.get("/erreur", () => { throw new Error("raté"); });
  hark.http.get("/jamais", () => new Promise(() => {}));
  hark.http.get("/plante", () => { setTimeout(() => process.exit(7), 50); return new Promise(() => {}); });
  hark.http.post("/json", (r) => ({ json: { recu: r.json ?? null } }));
  const tries = {
    helixOk: () => hark.twitch.helix("get", "/users?id=1"), helixNon: () => hark.twitch.helix("POST", "/users"),
    chat: () => hark.chat.send("x".repeat(600), 12), sortie: () => hark.output.write("ok.txt", "salut"), sortieNon: () => hark.output.write("../x.txt", "non"),
    obsEtat: () => hark.obs.status(), obsJeu: () => hark.obs.game(), obsSon: () => hark.obs.setMute("Micro", true), obsScene: () => hark.obs.setScene("B"),
    reglage: () => hark.settings.set({ texte: "nouveau", taille: "44", inconnu: 1 }),
    accueil: async () => { hark.home.set([{ icon: "🎉", label: "L".repeat(99), value: 12, highlight: 1, buttons: [{ label: "+", action: "plus" }, { label: "", action: "vide" }, { label: "x" }, 1, 2, 3, 4] }, null, {}, {}, {}, {}]); },
    diffuse: async () => { hark.broadcast("essai", { a: 1 }); },
  };
  hark.http.post("/essai", async (r) => { try { return { json: { ok: (await tries[r.json.quoi]()) ?? null } }; } catch (e) { return { json: { refus: e.message } }; } });
};\n`;

const PAGE = { "public/page.html": "<p>page</p>" };
const FULL = {
  name: "Écho", version: "1.2.3", author: "Test", license: "MIT", licenseUrl: "https://example.com/l", icon: "🧪", category: "chat", main: "main.js", description: "d".repeat(400),
  permissions: { events: ["channel.follow", "channel.follow"], helix: ["GET /users"], chat: ["send"], output: ["ok.txt"], media: true, obs: ["watch", "game", "audio"], network: ["Api.Example.com", "api.example.com"] },
  panel: [{ id: "reglages", label: "Écho", page: "page.html" }], homePanel: { title: "Boîte", page: "page.html", height: 5000 },
  sources: [{ label: "Page", page: "page.html", width: 300, height: 200 }, { page: "sous/../page.html" }],
  settings: { texte: "a", taille: 20, commun: "c", couleur: "#ffffff", couleurMode: "solid" }, sharedSettings: ["commun", "absent", "commun", 3],
};

// --- Manifestes refusés ou nettoyés : un dossier par cas ---------------------------------------------------------------
const bad = {
  "m-json": ["{pas du json", /illisible/], "m-liste": ["[]", /Identifiant/], "m-nom": [{ name: " " }, /Nom manquant/],
  "m-autre": [{ id: "ailleurs" }, /doit s'appeler/], "m-main": [{ main: "../dehors.js" }, /« main »/], "m-txt": [{ main: "main.txt" }, /« main »/], "m-absent": [{ main: "absent.js" }, /Fichier introuvable/],
  "m-event": [{ permissions: { events: ["channel.ban"] } }, /Événement Twitch inconnu/], "m-helix": [{ permissions: { helix: ["GET /eventsub/subscriptions"] } }, /API Twitch refusée/],
  "m-helix2": [{ permissions: { helix: ["GET https://x"] } }, /API Twitch refusée/], "m-chat": [{ permissions: { chat: ["read"] } }, /chat inconnue/], "m-output": [{ permissions: { output: ["../x.txt"] } }, /output refusé/],
  "m-local": [{ permissions: { network: ["localhost"] } }, /Site refusé/], "m-local2": [{ permissions: { network: ["chat.localhost"] } }, /Site refusé/], "m-ip": [{ permissions: { network: ["127.0.0.1"] } }, /Site refusé/],
  "m-port": [{ permissions: { network: ["example.com:80"] } }, /Site refusé/], "m-obs": [{ permissions: { obs: ["stream"] } }, /Permission OBS inconnue/], "m-page": [{ sources: [{ page: "../main.js" }] }, /Page invalide/],
  "m-page2": [{ panel: [{ label: "x" }] }, /Page invalide/], "M-Maj": [{}, /Identifiant invalide/],
};
for (const [id, [m]] of Object.entries(bad)) write(PLUGINS, id, m);
write(PLUGINS, "echo", FULL, { "main.js": ECHO, ...PAGE, "public/style.css": "p{}", "public/secret.bak": "x", "public/sous/a.js": "1" });
write(PLUGINS, "pages", { name: "Pages", category: "inconnue", licenseUrl: "javascript:alert(1)", sources: [{ page: "page.html" }] }, PAGE);
write(PLUGINS, "boucle", { name: "Boucle", main: "main.js" }, { "main.js": "exports.start = () => { throw new Error('cassé'); };\n" });
// Copies officielles : « echo » et « pages » identiques ; « boucle » n'en a pas, il attend donc un accord.
write(BUNDLED, "echo", FULL, { "main.js": ECHO, ...PAGE, "public/style.css": "p{}", "public/secret.bak": "x", "public/sous/a.js": "1" });
write(BUNDLED, "pages", { name: "Pages", category: "inconnue", licenseUrl: "javascript:alert(1)", sources: [{ page: "page.html" }] }, PAGE);
write(BUNDLED, "reserve", { name: "Réserve", icon: "📦" }, PAGE);
// Renommage : anciennes données et ancien état.
write(PLUGINS, "badges-twitch", { name: "Badges", settings: { labelPosition: "left" } });
write(PLUGINS, "dernier-follow-sub", { name: "Ancien" });
fs.mkdirSync(path.join(dataDir, "plugins", "dernier-follow-sub"), { recursive: true });
writeJson(path.join(dataDir, "plugins", "dernier-follow-sub", "settings.json"), { followerLabelPosition: "right", subscriberLabelPosition: "top" });
fs.mkdirSync(path.join(PLUGINS, ".install-reste"), { recursive: true });

(async () => {
  let pm;
  const web = createHttp({ port: 0, home: "http://localhost", log: () => {} });
  const server = http.createServer(async (req, res) => {
    try { await pm.handleHttp(req, res, new URL(req.url, "http://localhost"), web); } catch (err) { web.send(res, 500, "text/plain", err.message); }
  });
  const port = await new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
  pm = createPluginManager({
    rootDir, dataDir, outputDir, port, log: (...a) => logs.push(a.join(" ")),
    helix: async (...a) => { calls.push(["helix", ...a]); return { data: [1] }; }, sendChat: async (...a) => { calls.push(["chat", ...a]); return true; },
    obs: { status: () => ({ connected: true, scene }), control: async (...a) => { calls.push(["obs", ...a]); return { fait: true }; } },
    onPluginsChanged: () => changes++, currentGame: () => ({ exe: "jeu.exe" }),
  });
  const agent = new http.Agent({ keepAlive: false });
  function ask(method, p, { type = "application/json", body, headers = {}, until: stop = null, hold = null } = {}) {
    return new Promise((resolve, reject) => {
      const data = body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body);
      const req = http.request({ host: "127.0.0.1", port, method, path: p, agent, headers: { ...(data !== null ? { "Content-Type": type, "Content-Length": Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
        let text = "";
        const end = () => {
          const { date, connection, "keep-alive": _, "transfer-encoding": __, ...h } = res.headers;
          const r = { status: res.statusCode, headers: h, text, json: null };
          try { r.json = JSON.parse(text); } catch {}
          (dump.http ??= []).push({ ask: `${method} ${p}`, body: data, status: r.status, headers: h, text });
          resolve(r);
        };
        res.on("data", (c) => { text += c; if (stop && text.includes(stop)) { res.destroy(); end(); } });
        res.on("end", end);
        res.on("error", () => {});
      });
      req.on("error", reject);
      if (hold) { req.write(data.slice(0, 1)); hold().then(() => req.end(data.slice(1))); } else req.end(data ?? undefined);
    });
  }
  const get = (p, o) => ask("GET", p, o);
  const post = (p, body, o = {}) => ask("POST", p, { body, ...o });
  const one = (id) => pm.list().find((p) => p.id === id);
  const active = (id) => until(() => one(id)?.status === "active");

  pm.scan();
  await active("echo");

  // --- plugin.json
  for (const [id, [, re]] of Object.entries(bad)) { const p = one(id); check(`plugin.json refusé : ${id}`, p?.status === "invalid" && re.test(p.error) && !p.enabled, p); }
  check("plugin invalide : impossible à activer", /invalide/.test(refusal(() => pm.enable("m-nom"))));
  const e = one("echo");
  check("plugin.json nettoyé", e.description.length === 300 && e.category === "chat" && e.homePanel.height === 1200 && e.sources[1].page === "page.html" && e.sources[1].width === 800 && e.sources[1].label === "Écho", e);
  check("adresses sur l'origine du plugin", e.origin === `http://echo.localhost:${port}` && e.sources[0].url === `${e.origin}/plugins/echo/page.html` && e.panel[0].url === e.sources[0].url && e.homePanel.url === e.sources[0].url);
  const perms = e.permissions.map((p) => p.text).join(" | ");
  check("autorisations en clair", /nouveaux follows/.test(perms) && /GET \/users/.test(perms) && /ok\.txt/.test(perms) && /Pilote OBS.*couper/.test(perms) && /api\.example\.com$/.test(perms) && e.permissions.filter((p) => p.warn).length === 3, perms);
  check("rayon inconnu et licence douteuse écartés", one("pages").category === "autre" && one("pages").licenseUrl === "" && one("pages").hasCode === false);
  dump.list = pm.list().map((p) => ({ ...p, memory: 0 }));

  // --- Accord de l'utilisateur
  check("premier lancement : plugins officiels acceptés", e.enabled && state().echo.enabled && typeof state().echo.approved === "string");
  check("premier lancement : plugin ajouté à la main en attente", one("boucle").status === "pending" && !one("boucle").enabled);
  check("restes d'une installation interrompue effacés", !fs.existsSync(path.join(PLUGINS, ".install-reste")));
  check("renommage : données et réglages suivent", !fs.existsSync(path.join(PLUGINS, "dernier-follow-sub")) && readJson(path.join(dataDir, "plugins", "badges-twitch", "settings.json")).labelPosition === "right" && !fs.existsSync(path.join(dataDir, "plugins", "dernier-follow-sub")));
  write(PLUGINS, "pages", { name: "Pages", permissions: { media: true } }, PAGE);
  pm.scan();
  check("nouvelles autorisations : nouvel accord demandé", one("pages").status === "pending");
  check("plugin en attente : page vide, réglages fermés", (await get("/plugins/pages/page.html")).text.includes("<title></title>") && (await get("/plugins/pages/settings")).status === 503 && (await get("/plugins/pages/api/x")).status === 503);
  pm.enable("pages");
  check("accord donné", one("pages").status === "active" && (await get("/plugins/pages/page.html")).text === "<p>page</p>");
  const child = pm.get("echo").child;
  pm.scan();
  check("nouvelle recherche : un plugin inchangé n'est pas relancé", pm.get("echo").child === child);

  // --- Événements Twitch
  check("événements voulus", [...pm.wantedEvents()].join() === "channel.follow");
  check("événement : envoyé à ceux qui l'écoutent", pm.dispatchEvent("channel.follow", { user_name: "Zoé" }).join() === "Écho" && pm.dispatchEvent("channel.raid", {}).length === 0 && pm.dispatchEvent("channel.follow", {}, "pages").length === 0);
  pm.setBroadcaster({ id: "1", login: "zoe", scopes: ["a"], token: "SECRET" });
  let r = await get("/plugins/echo/api/vu");
  check("compte Twitch : identité seulement, jamais le jeton", r.json.broadcaster.login === "zoe" && !r.text.includes("SECRET") && r.json.seen[0][1] === "Zoé" && r.json.env.length === 0, r.text);

  // --- Demandes d'un plugin
  const tryIt = async (quoi) => (await post("/plugins/echo/api/essai", { quoi })).json;
  check("API Twitch : route déclarée seulement", (await tryIt("helixOk")).ok?.data && /Route non autorisée/.test((await tryIt("helixNon")).refus) && calls.filter((c) => c[0] === "helix").length === 1);
  await tryIt("chat");
  check("chat : message raccourci", calls.find((c) => c[0] === "chat")[1].length === 500 && calls.find((c) => c[0] === "chat")[2] === "12");
  check("fichier output déclaré seulement", (await tryIt("sortie")).ok === true && fs.readFileSync(path.join(outputDir, "ok.txt"), "utf8") === "salut" && /non autorisé/.test((await tryIt("sortieNon")).refus));
  check("OBS : seulement ce qui est déclaré", (await tryIt("obsEtat")).ok?.connected && (await tryIt("obsSon")).ok?.fait && /piloter OBS \(scene\)/.test((await tryIt("obsScene")).refus));
  pm.gameChanged({ exe: "jeu.exe" }); pm.gameChanged(null);
  await until(async () => (await get("/plugins/echo/api/vu")).json.seen.filter((s) => s[0] === "game").length === 2);
  check("jeu lancé : dit au plugin qui a la permission « game »", JSON.stringify((await get("/plugins/echo/api/vu")).json.seen.filter((s) => s[0] === "game")) === '[["game","jeu.exe"],["game",null]]' && (await tryIt("obsJeu")).ok?.exe === "jeu.exe");
  const noGame = await require("../server/core/plugin-rpc").createRpc({ currentGame: () => ({ exe: "x" }) })({ id: "x", manifest: { name: "X", permissions: { obs: ["watch"] } } }, "obs.game", {}).catch((e) => e.message);
  check("jeu lancé : refusé avec « watch » seul", /pas le droit/.test(noGame), noGame);
  r = await tryIt("reglage");
  check("réglages écrits par le plugin : nettoyés et gardés", r.ok?.texte === "nouveau" && r.ok.taille === 44 && !("inconnu" in r.ok) && readJson(path.join(dataDir, "plugins", "echo", "settings.json")).texte === "nouveau", r);
  await tryIt("accueil");
  check("cartes de l'accueil : 4 au plus, textes raccourcis", one("echo").home.length === 4 && one("echo").home[0].label.length === 40 && one("echo").home[0].value === "12" && one("echo").home[0].highlight === true, one("echo").home);
  check("boutons de l'accueil : avec texte et action seulement", JSON.stringify(one("echo").home[0].buttons) === '[{"label":"+","title":"","action":"plus"}]', one("echo").home[0].buttons);
  pm.homeAction("echo", "plus");
  check("bouton de l'accueil : action inconnue refusée", /Action inconnue/.test(refusal(() => pm.homeAction("echo", "vide"))) && /introuvable/.test(refusal(() => pm.homeAction("nope", "plus"))));
  await wait(150);
  check("bouton de l'accueil : le plugin est prévenu", (await get("/plugins/echo/api/vu")).json.seen.some((x) => x[0] === "home" && x[1] === "plus"));
  const live = get("/plugins/echo/events", { until: "direct" });
  await wait(200);
  await tryIt("diffuse");
  for (let i = 0; i < 6; i++) pm.sceneChanged("S" + i);
  await post("/plugins/echo/settings", { texte: "direct" });
  r = await live;
  check("événements en direct : versions, réglages puis messages du plugin", /^retry: 3000\nevent: versions\ndata: \{"versions":\{\},"auto":null,"build":"[^"]+"\}\n\nevent: settings\n/.test(r.text) && r.text.includes('event: essai\ndata: {"a":1}') && r.text.includes('"texte":"direct"') && r.headers["access-control-allow-origin"] === "*", r.text);

  // --- Pages, réglages, versions
  r = await get("/plugins/echo/settings");
  check("réglages : lus avec les valeurs par défaut", r.json.settings.texte === "direct" && r.json.defaults.texte === "a" && r.json.version === null);
  check("réglages : mauvais format refusé", (await post("/plugins/echo/settings", "x", { type: "text/plain" })).status === 415 && (await post("/plugins/echo/versions", "x", { type: "text/plain" })).status === 415);
  r = await post("/plugins/echo/versions", { action: "create", name: "Début de live", overrides: { texte: "v", commun: "non", couleurMode: "gradient", inconnu: 1 } });
  check("version : créée, réglages communs écartés", r.json.version?.id === "debut-de-live" && r.json.version.overrides.texte === "v" && !("commun" in r.json.version.overrides) && !("inconnu" in r.json.version.overrides), r.text);
  check("version : réglages de la page ?v=", (await get("/plugins/echo/settings?v=debut-de-live")).json.settings.texte === "v" && (await get("/plugins/echo/settings?v=rien")).json.version === null);
  pm.setVersionScenes("echo", { version: "debut-de-live", scenes: ["Jeu", "Jeu", 3], follow: true });
  check("version : suit la scène d'OBS", (await get("/plugins/echo/settings?v=auto")).json.version === "debut-de-live" && (await get("/plugins/echo/versions")).json.auto === "debut-de-live" && pm.catalog().find((p) => p.id === "echo").versions[0].scenes.join() === "Jeu");
  scene = "Autre";
  check("version : autre scène, réglages principaux", (await get("/plugins/echo/settings?v=auto")).json.version === null);
  check("version : action inconnue refusée", (await post("/plugins/echo/versions", { action: "rien" })).status === 400 && (await post("/plugins/echo/versions", { action: "delete", id: "rien" })).text === "Version introuvable");
  dump.catalog = pm.catalog();

  for (const [p, type] of Object.entries({ "page.html": "text/html; charset=utf-8", "style.css": "text/css; charset=utf-8", "sous/a.js": "application/javascript; charset=utf-8" })) {
    r = await get("/plugins/echo/" + p); check(`page : ${p}`, r.status === 200 && r.headers["content-type"] === type, r.headers);
  }
  for (const p of ["", "secret.bak", "absent.html", "..%2fmain.js", "..%2fplugin.json", "..%2f..%2f..%2f..%2fdehors.txt", "sous"]) check(`page introuvable : « ${p} »`, (await get("/plugins/echo/" + p)).status === 404);
  check("plugin inconnu ou invalide : introuvable", (await get("/plugins/rien/page.html")).status === 404 && (await get("/plugins/m-nom/page.html")).status === 404);
  r = await ask("POST", "/plugins/echo/media", { type: "application/octet-stream", body: "<svg/>", headers: { "X-Filename": "a.svg" } });
  check("média : envoyé, listé, servi sans pouvoir agir", r.json?.name === "a.svg" && (await get("/plugins/echo/media")).json.join() === "/plugins/echo/media/a.svg" && /^sandbox/.test((await get("/plugins/echo/media/a.svg")).headers["content-security-policy"]));
  pm.enable("badges-twitch");
  check("média : pas d'autre dossier, ni sans autorisation", (await get("/plugins/echo/media/..%2fsettings.json")).status === 404 && (await get("/plugins/badges-twitch/media")).status === 403);

  // --- API du plugin
  check("API : texte et JSON", (await get("/plugins/echo/api/texte?nom=Zo%C3%A9")).text === "bonjour Zoé" && (await post("/plugins/echo/api/json", { a: 1 })).json.recu.a === 1);
  r = await get("/plugins/echo/api/bizarre");
  check("API : code et type douteux corrigés", r.status === 200 && r.headers["content-type"] === "text/htmlscript; charset=utf-8", r.headers);
  check("API : erreurs", (await get("/plugins/echo/api/rien")).status === 404 && (await get("/plugins/echo/api/erreur")).status === 500 && (await ask("PUT", "/plugins/echo/api/json", { body: {} })).status === 405 && (await post("/plugins/echo/api/json", "x", { type: "text/plain" })).status === 415 && (await get("/plugins/pages/api/x")).status === 503);

  // --- Installation
  const zip = (files, prefix = "") => makeZip(Object.entries(files).map(([name, data]) => ({ name: prefix + name, data: Buffer.from(typeof data === "string" ? data : JSON.stringify(data)) })));
  check("installation : archives refusées", /plugin\.json introuvable/.test(refusal(() => pm.prepareInstall(zip({ "a.txt": "x" })))) && /Fichier introuvable/.test(refusal(() => pm.prepareInstall(zip({ "plugin.json": { id: "neuf", name: "Neuf", main: "main.js" } })))) && /Chemin refusé/.test(refusal(() => pm.prepareInstall(zip({ "plugin.json": { id: "neuf", name: "Neuf" }, "../x.txt": "x" })))));
  check("installation refusée : rien ne reste", !fs.readdirSync(PLUGINS).some((f) => f.startsWith(".install-")));
  let inst = pm.prepareInstall(zip({ "plugin.json": { id: "neuf", name: "Neuf", version: "1", settings: { a: "x" } }, "public/page.html": "v1" }, "Neuf-main/"));
  check("installation : rien avant la confirmation", inst.update === false && inst.plugin.name === "Neuf" && !pm.get("neuf"));
  pm.cancelInstall(inst.token);
  check("installation : annulée", !fs.readdirSync(PLUGINS).some((f) => f.startsWith(".install-")) && /expirée/.test(refusal(() => pm.confirmInstall(inst.token))));
  inst = pm.prepareInstall(zip({ "plugin.json": { id: "neuf", name: "Neuf", version: "1", settings: { a: "x" } }, "public/page.html": "v1", "public/vieux.html": "v1" }));
  check("installation : confirmée et lancée", pm.confirmInstall(inst.token).status === "active" && one("neuf").enabled && (await get("/plugins/neuf/page.html")).text === "v1");
  await post("/plugins/neuf/settings", { a: "gardé" });
  inst = pm.prepareInstall(zip({ "plugin.json": { id: "neuf", name: "Neuf", version: "2", settings: { a: "x" } }, "public/page.html": "v2" }));
  pm.confirmInstall(inst.token);
  check("mise à jour : code remplacé, réglages gardés", inst.update === true && one("neuf").version === "2" && (await get("/plugins/neuf/page.html")).text === "v2" && (await get("/plugins/neuf/vieux.html")).status === 404 && (await get("/plugins/neuf/settings")).json.settings.a === "gardé");
  check("plugins officiels pas installés", pm.bundled().map((p) => p.id).join() === "reserve" && /introuvable/.test(refusal(() => pm.prepareBundled("../echo"))) && /introuvable/.test(refusal(() => pm.prepareBundled("rien"))));
  pm.confirmInstall(pm.prepareBundled("reserve").token);
  check("plugin officiel installé", one("reserve").status === "active" && pm.bundled().length === 0);
  pm.uninstall("neuf", true);
  const kept = fs.existsSync(path.join(dataDir, "plugins", "neuf", "settings.json"));
  pm.uninstall("reserve", false);
  check("désinstallation : données gardées ou effacées selon le choix", kept && !pm.get("neuf") && !state().neuf && !fs.existsSync(path.join(dataDir, "plugins", "reserve")) && /introuvable/.test(refusal(() => pm.uninstall("neuf"))));

  // --- Plantages
  pm.enable("boucle");
  check("plugin qui plante en boucle : arrêté après 3 fois", !!(await until(() => one("boucle").status === "error", 25000)) && /planté plusieurs fois/.test(one("boucle").error) && !pm.wantedEvents().has("x"), one("boucle"));
  const t0 = Date.now();
  r = await get("/plugins/echo/api/plante");
  check("plugin qui plante pendant une demande : réponse immédiate", r.status === 504 && r.text === "L'outil s'est arrêté" && Date.now() - t0 < 5000, r.text);
  check("plugin planté : relancé tout seul", !!(await active("echo")) && pm.get("echo").child !== child);
  check("consommation : plugins lancés seulement", pm.stats().map((s) => s.id).join() === "echo");

  // Plugin mis en pause pendant que sa page envoie des données, ou attend une réponse : une seule réponse, Hark! continue.
  const late = get("/plugins/echo/api/jamais");
  await wait(200);
  const cutOff = await post("/plugins/echo/api/json", { a: 1 }, { hold: async () => { await wait(200); pm.disable("echo"); await wait(200); } });
  check("mis en pause pendant un envoi : refus propre", cutOff.status === 503, cutOff.status + " " + cutOff.text);
  r = await late;
  check("mis en pause pendant une demande : réponse à la page", r.status === 504, r.status);
  await wait(16000);
  check("Hark! n'a pas planté", !uncaught, uncaught?.stack);
  check("plugin en pause", one("echo").status === "disabled" && !one("echo").enabled && one("echo").home.length === 0 && changes > 5);

  // Relance de Hark! : état relu.
  pm.enable("echo");
  await active("echo");
  pm.stopAll();
  check("arrêt : plus aucun processus", !pm.get("echo").child);
  dump.logs = logs.filter((l) => !/Installation|\[boucle\]/.test(l)).sort();
  dump.calls = calls;

  if (process.env.HARK_TEST_DUMP) fs.writeFileSync(process.env.HARK_TEST_DUMP, JSON.stringify(dump, null, 1).split(String(port)).join("<port>").split(JSON.stringify(tmp).slice(1, -1)).join("<tmp>"));
  server.close();
  await wait(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} // Windows : dossier parfois encore ouvert
  finish();
})().catch(interrupted);
