// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests des dépendances entre plugins (« dependencies » de plugin.json) : contrôle du manifeste, état de chaque
// dépendance (actif, en pause, pas installé), outils qui s'en servent, et prévenir le code et les pages d'un
// plugin quand une dépendance change. Vrais processus, données dans un dossier temporaire.
//   node tools/test-dependencies.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { createPluginManager } = require("../server/core/plugins");
const { createHttp } = require("../server/core/http");
const { check, finish, wait, until, interrupted } = require("./test-lib");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-deps-"));
const rootDir = path.join(tmp, "app"), dataDir = path.join(tmp, "data"), outputDir = path.join(tmp, "out");
const PLUGINS = path.join(rootDir, "plugins");
fs.mkdirSync(dataDir, { recursive: true });
function write(id, manifest, files = {}) {
  for (const [name, text] of Object.entries({ "plugin.json": JSON.stringify({ id, name: id, ...manifest }), ...files })) {
    const file = path.join(PLUGINS, id, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
}

// « outil » se sert de « base » (en partie) et de « absent » (pas installé).
const MAIN = `exports.start = (hark) => {
  const seen = [];
  hark.on("dependencies", (d) => seen.push(d.map((x) => x.id + ":" + x.state).join()));
  hark.http.get("/deps", () => ({ json: { now: hark.dependencies.get(), base: hark.dependencies.has("base"), absent: hark.dependencies.has("absent"), seen } }));
  const tryIt = (f) => f().then((r) => ({ ok: r }), (e) => ({ refus: e.message }));
  hark.http.get("/lire", async (r) => ({ json: {
    partage: await tryIt(() => hark.dependencies.read("base", "/compteur", { n: r.query.n })),
    texte: await tryIt(() => hark.dependencies.read("base", "texte")),
    prive: await tryIt(() => hark.dependencies.read("base", "/prive")),
    absent: await tryIt(() => hark.dependencies.read("absent", "/x")),
    pasDeclare: await tryIt(() => hark.dependencies.read("vital", "/x")),
    remonte: await tryIt(() => hark.dependencies.read("base", "../x")),
    action: await tryIt(() => hark.dependencies.call("base", "/ajoute", { n: 5 })),
    actionPrivee: await tryIt(() => hark.dependencies.call("base", "/efface", {})),
    actionGet: await tryIt(() => hark.dependencies.call("base", "/compteur", {})),
    commandes: await hark.chat.allCommands(),
  } }));
};\n`;
const BASE = `exports.start = (hark) => {
  hark.http.get("/compteur", (r) => ({ json: { valeur: 41 + Number(r.query.n || 0), qui: r.from } }), { shared: true });
  hark.http.get("/texte", () => ({ text: "salut" }), { shared: true });
  hark.http.get("/prive", () => ({ json: { secret: 1 } }));
  hark.http.post("/ajoute", (r) => ({ json: { total: 100 + Number(r.json?.n || 0), qui: r.from } }), { shared: true });
  hark.http.post("/efface", () => ({ json: { efface: true } }));
  hark.chat.commands([{ name: "mort", description: "Ajoute une mort", permission: "moderator" }, { name: "!mort" }, { name: "!" }, { name: "!vie extra", permission: "roi" }]);
};\n`;
write("base", { name: "Base", icon: "🧱", main: "main.js", panel: [{ label: "Base", page: "p.html" }] }, { "main.js": BASE, "public/p.html": "<p>base</p>" });
write("outil", {
  name: "Outil", main: "main.js", panel: [{ label: "Outil", page: "p.html" }],
  dependencies: [
    { plugin: "base", name: "Base", features: "Compteur dans l'overlay" },
    { plugin: "absent", name: "Absent", features: "Commande !absent", required: false },
    { plugin: "base", name: "Doublon" },
  ],
}, { "main.js": MAIN, "public/p.html": "<p>outil</p>" });
write("lui-meme", { dependencies: [{ plugin: "lui-meme" }] });
write("mauvais", { dependencies: [{ plugin: "../x" }] });
write("vital", { dependencies: [{ plugin: "absent", name: "Absent", required: true }] });

(async () => {
  let pm, changes = 0;
  const web = createHttp({ port: 0, home: "http://localhost", log: () => {} });
  const server = http.createServer(async (req, res) => {
    try { await pm.handleHttp(req, res, new URL(req.url, "http://localhost"), web); } catch (err) { web.send(res, 500, "text/plain", err.message); }
  });
  const port = await new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
  pm = createPluginManager({
    rootDir, dataDir, outputDir, port, log: () => {},
    helix: async () => null, sendChat: async () => true, obs: { status: () => ({ connected: false }) },
    onPluginsChanged: () => changes++,
  });
  const get = (p) => new Promise((resolve, reject) => http.get({ host: "127.0.0.1", port, path: p }, (res) => {
    let t = "";
    res.on("data", (c) => (t += c));
    res.on("end", () => { let json = null; try { json = JSON.parse(t); } catch {} resolve({ status: res.statusCode, json, text: t }); });
  }).on("error", reject));
  const one = (id) => pm.list().find((p) => p.id === id);
  const states = (id) => one(id).dependencies.map((d) => d.id + ":" + d.state).join();

  pm.scan();
  await until(() => one("outil")?.status === "active");

  // --- plugin.json
  check("dépendance de lui-même refusée", one("lui-meme").status === "invalid" && /lui-même/.test(one("lui-meme").error), one("lui-meme").error);
  check("dépendance à un identifiant invalide refusée", one("mauvais").status === "invalid" && /Dépendance invalide/.test(one("mauvais").error), one("mauvais").error);
  const o = one("outil");
  check("dépendances lues, doublon ignoré", o.dependencies.length === 2 && o.dependencies[0].features === "Compteur dans l'overlay" && o.dependencies[1].required === false, o.dependencies);

  // --- État
  check("état : base active, absent pas installé", states("outil") === "base:ok,absent:missing", states("outil"));
  check("nom d'un plugin installé lu dans son manifeste", o.dependencies[0].name === "Base" && o.dependencies[0].icon === "🧱");
  check("indispensable : signalé", one("vital").dependencies[0].required === true && one("vital").dependencies[0].ok === false);
  check("outils qui se servent de base", one("base").dependents.map((d) => d.id).join() === "outil" && one("base").dependents[0].features === "Compteur dans l'overlay", one("base").dependents);
  let r = await get("/plugins/outil/api/deps");
  check("code du plugin : état au démarrage", r.json?.base === true && r.json.absent === false && r.json.now.length === 2, r.text);
  await until(() => one("base")?.status === "active" && one("base").chatCommands.length);
  r = await get("/plugins/outil/api/lire?n=1");
  const l = r.json || {};
  check("lecture d'une route partagée d'une dépendance", l.partage?.ok?.valeur === 42 && l.partage.ok.qui === "outil" && l.texte?.ok === "salut", r.text);
  check("route non partagée : refusée", /non partagée/.test(l.prive?.refus), l.prive);
  check("action partagée d'une dépendance (corps JSON, appelant connu)", l.action?.ok?.total === 105 && l.action.ok.qui === "outil", JSON.stringify(l.action));
  check("action non partagée, ou route GET appelée en action : refusées", /non partagée/.test(l.actionPrivee?.refus) && /non partagée/.test(l.actionGet?.refus), JSON.stringify([l.actionPrivee, l.actionGet]));
  check("dépendance absente, non déclarée ou chemin douteux : refusés", /indisponible/.test(l.absent?.refus) && /pas dans les dépendances/.test(l.pasDeclare?.refus) && /invalide/.test(l.remonte?.refus), r.text);
  check("page du plugin : route partagée toujours lisible normalement", (await get("/plugins/base/api/prive")).json?.secret === 1);
  check("commandes publiées : nettoyées, sans doublon", JSON.stringify(one("base").chatCommands) === JSON.stringify([{ name: "!mort", description: "Ajoute une mort", permission: "moderator" }, { name: "!vie", description: "", permission: "everyone" }]), one("base").chatCommands);
  check("commandes des autres plugins", l.commandes?.length === 2 && l.commandes[0].plugin === "base" && l.commandes[0].pluginName === "Base" && l.commandes[0].icon === "🧱", l.commandes);
  r = await get("/plugins/outil/dependencies");
  check("pages du plugin : /dependencies", r.status === 200 && r.json.map((d) => d.id + ":" + d.state).join() === "base:ok,absent:missing", r.text);

  // --- Base mise en pause, puis réactivée : le code et les pages de l'outil sont prévenus.
  pm.disable("base");
  check("base en pause : état « paused »", states("outil") === "base:paused,absent:missing", states("outil"));
  r = await get("/plugins/outil/api/lire");
  check("base en pause : lecture refusée, plus de commandes", /indisponible/.test(r.json?.partage?.refus) && r.json.commandes.length === 0 && one("base").chatCommands.length === 0, r.text);
  await until(async () => (await get("/plugins/outil/api/deps")).json?.base === false);
  r = await get("/plugins/outil/api/deps");
  check("code prévenu (hark.on « dependencies »)", r.json.seen.at(-1) === "base:paused,absent:missing" && r.json.base === false, r.text);
  check("outil en pause : il ne compte plus parmi ceux qui se servent de base", (pm.disable("outil"), one("base").dependents.length === 0));
  pm.enable("outil");
  await until(() => one("outil")?.status === "active");
  pm.enable("base");
  await until(async () => (await get("/plugins/outil/api/deps")).json?.base === true);
  r = await get("/plugins/outil/api/deps");
  check("base réactivée : code prévenu", r.json.seen.at(-1) === "base:ok,absent:missing", r.text);

  // --- Désinstallation de base : « pas installé », nom gardé depuis la dépendance.
  pm.disable("base");
  await wait(1500); // Windows : le processus arrêté libère son dossier
  pm.uninstall("base", true);
  check("base désinstallée : « missing », nom de la dépendance", states("outil") === "base:missing,absent:missing" && one("outil").dependencies[0].name === "Base", one("outil").dependencies);
  await until(async () => (await get("/plugins/outil/api/deps")).json?.seen.at(-1) === "base:missing,absent:missing");
  check("accueil et panel prévenus de chaque changement", changes > 3);

  pm.stopAll();
  server.close();
  await wait(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  finish();
})().catch(interrupted);
