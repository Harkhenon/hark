// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests de la remise à jour des plugins officiels installés depuis l'accueil (server/core/plugin-official.js) :
// une copie de plugins/ restée telle qu'installée suit la nouvelle version de server/plugins-officiels, une copie
// modifiée à la main est gardée, une installation d'avant ce suivi est remplacée une fois avec une sauvegarde.
//   node tools/test-plugin-refresh.js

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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-refresh-"));
const rootDir = path.join(tmp, "app");
const dataDir = path.join(tmp, "data");
const bundled = path.join(rootDir, "server", "plugins-officiels");
const installed = path.join(rootDir, "plugins");
fs.mkdirSync(dataDir, { recursive: true });

function writePlugin(base, id, page) {
  fs.mkdirSync(path.join(base, id, "public"), { recursive: true });
  fs.writeFileSync(path.join(base, id, "plugin.json"), JSON.stringify({ id, name: id, settings: { color: "#ffffff" } }));
  fs.writeFileSync(path.join(base, id, "public", "page.html"), page);
}
const pageOf = (id) => fs.readFileSync(path.join(installed, id, "public", "page.html"), "utf8");

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));
const start = () => {
  const pm = createPluginManager({ rootDir, dataDir, outputDir: path.join(tmp, "out"), port: 3000, log: () => {}, readJson, writeJson, sanitizeSettings, obs: { status: () => ({}) }, onPluginsChanged: () => {} });
  pm.scan();
  pm.stopAll?.();
  return pm;
};
const state = () => readJson(path.join(dataDir, "plugins.json"), { plugins: {} }).plugins;

// Version 1 : trois plugins installés, identiques à leur copie officielle ; un quatrième installé « avant le suivi ».
for (const id of ["suivi", "modifie", "ancien"]) { writePlugin(bundled, id, "v1"); writePlugin(installed, id, "v1"); }
start(); // premier lancement : plugins vus et acceptés
start(); // empreintes retenues
check("empreinte retenue pour une copie identique", typeof state().suivi?.official === "string");

// Plugin installé avant le suivi : pas d'empreinte, ancienne page.
const s = readJson(path.join(dataDir, "plugins.json"), { plugins: {} });
delete s.plugins.ancien.official;
writeJson(path.join(dataDir, "plugins.json"), s);
fs.writeFileSync(path.join(installed, "ancien", "public", "page.html"), "v0");

// Modification à la main d'un plugin suivi.
fs.writeFileSync(path.join(installed, "modifie", "public", "page.html"), "à la main");

// Mise à jour de Hark! : nouvelle copie officielle (v2) de chaque plugin, et un fichier en plus.
for (const id of ["suivi", "modifie", "ancien"]) {
  writePlugin(bundled, id, "v2");
  fs.writeFileSync(path.join(bundled, id, "public", "nouveau.js"), "// v2");
}
start();

check("copie restée officielle : mise à jour", pageOf("suivi") === "v2", pageOf("suivi"));
check("nouveau fichier copié", fs.existsSync(path.join(installed, "suivi", "public", "nouveau.js")));
check("copie modifiée à la main : gardée", pageOf("modifie") === "à la main", pageOf("modifie"));
check("installation d'avant le suivi : mise à jour", pageOf("ancien") === "v2", pageOf("ancien"));
const backups = fs.existsSync(path.join(dataDir, "plugins-anciens")) ? fs.readdirSync(path.join(dataDir, "plugins-anciens")) : [];
const backup = backups.find((b) => b.startsWith("ancien-"));
check("ancienne copie sauvegardée", !!backup && fs.readFileSync(path.join(dataDir, "plugins-anciens", backup, "public", "page.html"), "utf8") === "v0");
check("pas de sauvegarde pour une copie suivie", !backups.some((b) => b.startsWith("suivi-")));
check("aucun dossier temporaire restant", !fs.readdirSync(installed).some((f) => f.startsWith(".install-")));

// Plugin désinstallé : jamais remis.
fs.rmSync(path.join(installed, "suivi"), { recursive: true, force: true });
start();
check("plugin désinstallé : pas réinstallé", !fs.existsSync(path.join(installed, "suivi")));

// Lancement suivant sans changement : rien ne bouge.
start();
check("copie modifiée toujours gardée", pageOf("modifie") === "à la main");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} réussi(s), ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
