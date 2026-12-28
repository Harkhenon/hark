// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests des versions d'affichage des plugins (server/core/plugin-versions.js) : création, identifiant fixe au renommage,
// nettoyage des différences (réglages inconnus et communs écartés), fusion ?v=, ordre des événements en direct,
// version selon la scène d'OBS (?v=auto, interrupteur, une scène pour une version), ancien format de versions.json.
// Avec un petit plugin sans code dans un dossier temporaire : pas besoin de Deno.
//   node tools/test-versions.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const { EventEmitter } = require("events");
const { createPluginManager } = require("../server/core/plugins");
const { check, finish, readJson, interrupted } = require("./test-lib");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-versions-"));
const rootDir = path.join(tmp, "app");
const dataDir = path.join(tmp, "data");
const pluginDir = path.join(rootDir, "plugins", "test-versions");
fs.mkdirSync(path.join(pluginDir, "public"), { recursive: true });
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(pluginDir, "public", "page.html"), "<!DOCTYPE html>");
fs.writeFileSync(path.join(pluginDir, "plugin.json"), JSON.stringify({
  id: "test-versions",
  name: "Test versions",
  sources: [{ label: "Page", page: "page.html", width: 400, height: 200 }],
  sharedSettings: ["command", "inconnu"],
  settings: { command: "!go", size: 40, color: "#ffffff", title: "Titre", show: true },
}));

let scene = "Jeu"; // scène d'OBS simulée
const obs = { status: () => ({ connected: true, scene }) };
const pm = createPluginManager({ rootDir, dataDir, outputDir: path.join(tmp, "out"), port: 3000, log: () => {}, obs, onPluginsChanged: () => {} });
pm.scan();

// Requête simulée vers /plugins/test-versions/<rest>.
async function call(method, rest, body) {
  const url = new URL(`http://test-versions.localhost:3000/plugins/test-versions/${rest}`);
  const req = new EventEmitter();
  req.method = method;
  req.headers = { "content-type": body === undefined ? "" : "application/json" };
  const out = { status: 200, body: "" };
  const res = new EventEmitter();
  res.writeHead = (status) => { out.status = status; };
  res.write = (chunk) => { out.body += chunk; };
  res.end = () => {};
  const helpers = {
    send: (r, status, type, text) => { out.status = status; out.body = text; },
    sendJson: (r, value) => { out.body = value; },
    readBody: async () => JSON.stringify(body),
  };
  await pm.handleHttp(req, res, url, helpers);
  return Object.assign(out, { req, res }); // le même objet : le flux en direct continue d'y écrire
}
const act = (body) => call("POST", "versions", body);

(async () => {
  const p = pm.get("test-versions");
  check("plugin actif", p && p.status === "active", p && p.status);
  check("réglages communs du manifeste (clés connues seulement)", JSON.stringify(p.manifest.shared) === '["command"]', JSON.stringify(p.manifest.shared));

  let r = await act({ action: "create", name: "Début de live" });
  check("identifiant tiré du nom (accents retirés)", r.body.version?.id === "debut-de-live", JSON.stringify(r.body));

  r = await act({ action: "save", id: "debut-de-live", overrides: { size: "22", command: "!autre", inconnu: 1, colorMode: "gradient", color2: "#ff0000", show: false } });
  const o = r.body.version?.overrides || {};
  check("différences gardées et converties", o.size === 22 && o.show === false && o.colorMode === "gradient" && o.color2 === "#ff0000", JSON.stringify(o));
  check("réglage commun et réglage inconnu écartés", !("command" in o) && !("inconnu" in o), JSON.stringify(o));

  r = await call("GET", "settings?v=debut-de-live");
  check("GET /settings?v= : Principale + différences", r.body.version === "debut-de-live" && r.body.settings.size === 22 && r.body.settings.title === "Titre" && r.body.settings.command === "!go", JSON.stringify(r.body));
  r = await call("GET", "settings?v=inconnue");
  check("version inconnue : la Principale", r.body.version === null && r.body.settings.size === 40, JSON.stringify(r.body));

  r = await act({ action: "rename", id: "debut-de-live", name: "Intro" });
  check("renommer garde l'identifiant (le lien ne change pas)", r.body.version?.id === "debut-de-live" && r.body.version?.name === "Intro", JSON.stringify(r.body));

  r = await act({ action: "create", name: "Début de live", from: "debut-de-live" });
  check("identifiant déjà pris : suffixe", r.body.version?.id === "debut-de-live-2", r.body.version?.id);
  check("créer depuis une version copie ses différences", r.body.version?.overrides?.size === 22, JSON.stringify(r.body.version));

  r = await act({ action: "create", name: "   " });
  check("nom vide refusé", r.status === 400, String(r.status));
  r = await act({ action: "delete", id: "nope" });
  check("version inconnue refusée", r.status === 400, String(r.status));

  const saved = readJson(path.join(dataDir, "plugins", "test-versions", "versions.json"), null);
  check("enregistré dans versions.json", saved && saved.follow === false && saved.versions.length === 2, JSON.stringify(saved));

  // Événements en direct : les versions arrivent avant les réglages.
  r = await call("GET", "events");
  const first = r.body.indexOf("event: versions"), second = r.body.indexOf("event: settings");
  check("flux en direct : versions puis réglages", first >= 0 && second > first, r.body.slice(0, 120));
  const live = r;

  // Version selon la scène.
  pm.setVersionScenes("test-versions", { version: "debut-de-live", scenes: ["Jeu", "Pause"] });
  r = await call("GET", "settings?v=auto");
  check("interrupteur éteint : ?v=auto donne la Principale", r.body.settings.size === 40 && r.body.version === null, JSON.stringify(r.body));
  pm.setVersionScenes("test-versions", { follow: true });
  r = await call("GET", "settings?v=auto");
  check("interrupteur allumé : ?v=auto donne la version de la scène", r.body.settings.size === 22 && r.body.version === "debut-de-live", JSON.stringify(r.body));
  live.body = "";
  scene = "Discussion";
  pm.sceneChanged(scene);
  r = await call("GET", "settings?v=auto");
  check("scène sans version : la Principale", r.body.settings.size === 40, JSON.stringify(r.body.settings.size));
  check("changement de scène envoyé aux pages", /"auto":null/.test(live.body), live.body.slice(0, 160));
  const res2 = pm.setVersionScenes("test-versions", { version: "debut-de-live-2", scenes: ["Pause"] });
  const s1 = res2.versions.find((v) => v.id === "debut-de-live"), s2 = res2.versions.find((v) => v.id === "debut-de-live-2");
  check("une scène ne mène qu'à une version", JSON.stringify(s1.scenes) === '["Jeu"]' && JSON.stringify(s2.scenes) === '["Pause"]', JSON.stringify(res2));
  r = await call("GET", "settings?v=debut-de-live");
  check("un lien ?v= reste fixe", r.body.settings.size === 22, String(r.body.settings.size));
  pm.setVersionScenes("test-versions", { follow: false });
  live.req.emit("close");

  r = await act({ action: "delete", id: "debut-de-live-2" });
  check("supprimer", r.body.versions?.length === 1, JSON.stringify(r.body.versions));

  // Rechargement depuis le disque (redémarrage de Hark!) : versions relues et nettoyées (ancien format : la liste).
  fs.writeFileSync(path.join(dataDir, "plugins", "test-versions", "versions.json"), JSON.stringify([
    { id: "intro", name: "Intro", overrides: { size: 30, command: "!x" } },
    { id: "intro", name: "Doublon" },
    { id: "principale", name: "Interdit" },
    { id: "../x", name: "Mauvais identifiant" },
  ]));
  const pm2 = createPluginManager({ rootDir, dataDir, outputDir: path.join(tmp, "out"), port: 3000, log: () => {}, obs, onPluginsChanged: () => {} });
  pm2.scan();
  const v2 = pm2.get("test-versions").versions;
  check("relu au démarrage : doublons, « principale » et identifiants invalides écartés", v2.length === 1 && v2[0].id === "intro" && v2[0].overrides.size === 30 && !("command" in v2[0].overrides), JSON.stringify(v2));

  // Outils livrés : un réglage lu seulement par le code (jamais par l'overlay) doit être commun, sinon le changer dans une
  // version ne ferait rien, sans le dire. « endScene » : envoyé par la page. « sections », « loop » : reprise d'anciens réglages.
  const known = { "fin-de-live": ["sections", "loop"] };
  const official = path.join(__dirname, "..", "plugins");
  const ignored = [];
  for (const id of fs.readdirSync(official)) {
    const file = path.join(official, id, "plugin.json");
    if (!fs.existsSync(file)) continue;
    const m = readJson(file);
    if (!m.main || !m.settings || !m.sources?.length) continue;
    const code = fs.readFileSync(path.join(official, id, m.main), "utf8"), pub = path.join(official, id, "public");
    const page = fs.readdirSync(pub).filter((n) => /\.(js|html)$/.test(n) && !n.startsWith("panel")).map((n) => fs.readFileSync(path.join(pub, n), "utf8")).join("\n")
      + (m.sources.some((x) => fs.readFileSync(path.join(pub, x.page.split("?")[0]), "utf8").includes("/core/alerts.js")) ? fs.readFileSync(path.join(__dirname, "..", "server", "assets", "core", "alerts.js"), "utf8") : "");
    for (const k of Object.keys(m.settings)) {
      const read = new RegExp(`\\b(S\\(\\)|s)\\.${k}\\b`), shown = new RegExp(`\\b[sS]\\.${k}\\b|"${k}"`);
      if (read.test(code) && !shown.test(page) && !(m.sharedSettings || []).includes(k) && !known[id]?.includes(k)) ignored.push(id + "." + k);
    }
  }
  check("outils livrés : aucun réglage ignoré dans une version", !ignored.length, ignored.join(", "));

  pm.stopAll();
  pm2.stopAll();
  fs.rmSync(tmp, { recursive: true, force: true });
  finish();
})().catch(interrupted);
