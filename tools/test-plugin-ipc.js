// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests de l'arrêt d'un plugin (server/core/plugin-process.js) : une erreur émise par le processus d'un plugin ne doit jamais
// arrêter Hark!. Deno en émet une (ERR_IPC_DISCONNECTED) quand le canal de messages se ferme des deux côtés à la fois,
// par exemple à la désinstallation d'un plugin qui tourne.
//   node tools/test-plugin-ipc.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createPluginManager } = require("../server/core/plugins");
const { sanitizeSettings } = require("../server/core/settings");

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "✓" : "✗"} ${name}${!ok && detail ? " — " + detail : ""}`);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-ipc-"));
const rootDir = path.join(tmp, "app");
const dataDir = path.join(tmp, "data");
fs.mkdirSync(dataDir, { recursive: true });
const dir = path.join(rootDir, "plugins", "essai");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify({ id: "essai", name: "Essai", main: "main.js" }));
fs.writeFileSync(path.join(dir, "main.js"), "exports.start = () => {};\n");
// Plugin qui propose des boutons « Actions rapides » et note les clics.
const quickDir = path.join(rootDir, "plugins", "rapide");
fs.mkdirSync(quickDir, { recursive: true });
fs.writeFileSync(path.join(quickDir, "plugin.json"), JSON.stringify({ id: "rapide", name: "Rapide", main: "main.js" }));
fs.writeFileSync(path.join(quickDir, "main.js"), `exports.start = (hark) => {
  hark.home.actions([{ id: "go", icon: "⚡", label: "Go" }, { id: "mauvais id!", label: "x" }, { id: "sans-nom" }]);
  hark.on("home:action", (id) => hark.log("clic : " + id));
};\n`);
// Plugin qui demande un plantage d'essai du cœur (tools/test-plugins/plantage-hark), sur commande.
const crashDir = path.join(rootDir, "plugins", "crash");
fs.mkdirSync(crashDir, { recursive: true });
fs.writeFileSync(path.join(crashDir, "plugin.json"), JSON.stringify({ id: "crash", name: "Crash", main: "main.js" }));
fs.writeFileSync(path.join(crashDir, "main.js"), `exports.start = async (hark) => {
  await hark._testCrashHark().then(() => hark.log("essai : accepté"), (e) => hark.log("essai : refusé : " + e.message));
};\n`);
// Plugin qui suit la scène d'OBS (permission « watch ») : note les scènes reçues et ce qu'il a le droit de faire.
const sceneDir = path.join(rootDir, "plugins", "scene");
fs.mkdirSync(sceneDir, { recursive: true });
fs.writeFileSync(path.join(sceneDir, "plugin.json"), JSON.stringify({ id: "scene", name: "Scène", main: "main.js", permissions: { obs: ["watch"] } }));
fs.writeFileSync(path.join(sceneDir, "main.js"), `exports.start = async (hark) => {
  hark.on("obs:scene", (s) => hark.log("scène reçue : " + s));
  const l = await hark.obs.scenes().catch((e) => ({ error: e.message }));
  hark.log("liste : " + JSON.stringify(l));
  await hark.obs.setScene("B").then(() => hark.log("changement : permis"), (e) => hark.log("changement : refusé"));
};\n`);

const logs = [];
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));
const pm = createPluginManager({
  rootDir, dataDir, outputDir: path.join(tmp, "out"), port: 3000, log: (...a) => logs.push(a.join(" ")),
  readJson, writeJson, sanitizeSettings, obs: { status: () => ({ connected: true, scene: "A" }), control: async (kind, op) => (op === "list" ? { current: "A", scenes: ["A", "B"] } : { scene: "B" }) },
  onPluginsChanged: () => {},
});

let uncaught = null;
process.on("uncaughtException", (err) => { uncaught = err; });

(async () => {
  pm.scan();
  if (!pm.get("essai").child) pm.enable("essai");
  await wait(1500);
  const child = pm.get("essai").child;
  check("le plugin tourne", !!child);

  const ipcErr = Object.assign(new Error("IPC channel is already disconnected"), { code: "ERR_IPC_DISCONNECTED" });
  let threw = null;
  try { child.emit("error", ipcErr); } catch (err) { threw = err; }
  check("canal déjà fermé : pas d'erreur fatale", !threw, threw?.message);
  check("canal déjà fermé : rien dans le journal", !logs.some((l) => l.includes("erreur du processus")), logs.join(" | "));

  threw = null;
  try { child.emit("error", new Error("autre souci")); } catch (err) { threw = err; }
  check("autre erreur du processus : notée sans arrêter Hark!", !threw && logs.some((l) => l.includes("autre souci")));

  // Permission OBS « watch » : liste des scènes permise, changement de scène refusé, événement obs:scene reçu.
  if (!pm.get("scene").child) pm.enable("scene");
  await wait(1500);
  pm.sceneChanged("B");
  await wait(500);
  const sl = logs.filter((l) => l.includes("[scene]") || l.includes("scène reçue") || l.includes("liste :") || l.includes("changement :")).join(" | ");
  check("watch : liste des scènes lue", sl.includes('liste : {"current":"A","scenes":["A","B"]}'), sl);
  check("watch : changer de scène refusé", sl.includes("changement : refusé") && !sl.includes("changement : permis"), sl);
  check("watch : événement obs:scene reçu par le plugin", sl.includes("scène reçue : B"), sl);
  pm.disable("scene");

  // Désinstallation pendant que le plugin tourne, puis le canal qui se ferme en double comme sous Deno.
  pm.uninstall("essai", true);
  try { child.emit("error", ipcErr); } catch (err) { threw = err; }
  await wait(1500);
  check("désinstallation d'un plugin qui tourne : Hark! continue", !threw && !uncaught, (threw || uncaught)?.message);
  check("plugin retiré", !pm.get("essai") && !fs.existsSync(dir));

  // Actions rapides : boutons publiés (nettoyés), clic transmis, action inconnue refusée.
  if (!pm.get("rapide").child) pm.enable("rapide");
  await wait(1500);
  const q = pm.list().find((x) => x.id === "rapide").quick;
  check("actions rapides : boutons valides seulement", q.length === 1 && q[0].id === "go" && q[0].label === "Go", JSON.stringify(q));
  pm.quickAction("rapide", "go");
  await wait(500);
  check("actions rapides : clic reçu par le plugin", logs.some((l) => l.includes("clic : go")), logs.slice(-3).join(" | "));
  let refusedQuick = null;
  try { pm.quickAction("rapide", "autre"); } catch (e) { refusedQuick = e.message; }
  check("actions rapides : action inconnue refusée", /inconnue/.test(refusedQuick || ""));
  pm.disable("rapide");

  // Plantage d'essai du cœur : refusé sans le fichier « autoriser-test-plantage », accepté avec.
  uncaught = null;
  if (!pm.get("crash").child) pm.enable("crash");
  await wait(1500);
  const said = () => logs.filter((l) => l.includes("essai :")).join(" | ");
  check("plantage d'essai : refusé sans le fichier d'autorisation", /refusé.*autoriser-test-plantage/.test(said()) && !uncaught, said());
  pm.disable("crash");
  fs.writeFileSync(path.join(dataDir, "autoriser-test-plantage"), "");
  await wait(300);
  pm.enable("crash");
  await wait(1800);
  check("plantage d'essai : accepté avec le fichier, erreur fatale levée", said().includes("accepté") && !!uncaught && /Plantage d'essai/.test(uncaught.message), said() + " / " + uncaught?.message);
  pm.disable("crash");

  await wait(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} // Windows : dossier parfois encore ouvert
  console.log(`\n${passed} réussi(s), ${failed} échec(s)`);
  process.exit(failed ? 1 : 0);
})();
