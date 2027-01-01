#!/usr/bin/env node
// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Fabrique les archives de Hark! prêtes à distribuer, une par système, avec Deno embarqué.
//
//   node tools/build.js                       -> toutes les plateformes
//   node tools/build.js win-x64 linux-x64     -> seulement celles-ci
//   node tools/build.js --local               -> plateforme actuelle, avec le Deno indiqué par HARK_DENO
//                                                (ou celui qui exécute ce script), sans téléchargement
//
// Deno est téléchargé depuis ses Releases GitHub officielles et son empreinte SHA-256 est vérifiée
// avec celle publiée à côté (fichier .sha256sum) avant d'être utilisé. Son exécutable est signé
// par Deno Land (Windows, macOS).
// Seuls les fichiers listés dans APP_FILES sont copiés : aucune donnée personnelle
// (config.json, tokens.json, réglages, médias…) ne peut se retrouver dans une archive.
//
// Les archives macOS / Linux doivent être fabriquées sous macOS ou Linux (ou par GitHub Actions)
// pour conserver le droit d'exécution du binaire deno.

"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const { download: fetchFile } = require("./download");

const ROOT = path.resolve(__dirname, "..");
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const VERSION = PKG.version;
const DENO_VERSION = process.env.HARK_DENO_VERSION || PKG.harkDenoVersion; // ex : "v2.9.8"
const DIST = path.join(ROOT, "dist");
const CACHE = path.join(ROOT, "dist", ".cache");

// triple : nom de la plateforme dans les fichiers publiés par Deno.
const TARGETS = {
  "win-x64":      { os: "win",    triple: "x86_64-pc-windows-msvc",   archive: "zip" },
  "win-arm64":    { os: "win",    triple: "aarch64-pc-windows-msvc",  archive: "zip" },
  "darwin-arm64": { os: "darwin", triple: "aarch64-apple-darwin",     archive: "tar.gz" },
  "darwin-x64":   { os: "darwin", triple: "x86_64-apple-darwin",      archive: "tar.gz" },
  "linux-x64":    { os: "linux",  triple: "x86_64-unknown-linux-gnu", archive: "tar.gz" },
  "linux-arm64":  { os: "linux",  triple: "aarch64-unknown-linux-gnu", archive: "tar.gz" },
};

// Fichiers de l'application (chemins relatifs à la racine du projet).
const APP_FILES = [
  "server/server.js",
  "server/hark.lua",
  "server/core/plugins.js",
  "server/core/plugin-manifest.js",
  "server/core/plugin-process.js",
  "server/core/plugin-rpc.js",
  "server/core/plugin-pages.js",
  "server/core/plugin-versions.js",
  "server/core/plugin-official.js",
  "server/core/settings.js",
  "server/core/files.js",
  "server/core/log.js",
  "server/core/packages.js",
  "server/core/twitch-auth.js",
  "server/core/supporters.js",
  "server/core/pages.js",
  "server/core/http.js",
  "server/core/addresses.js",
  "server/core/channel-stats.js",
  "server/core/stats.js",
  "server/routes/bilan.js",
  "server/routes/rehearsal.js",
  "server/routes/obs.js",
  "server/routes/plugins.js",
  "server/routes/scenes.js",
  "server/routes/system.js",
  "server/routes/themes.js",
  "server/routes/twitch.js",
  "server/assets/shell/tipeee.svg",
  "server/assets/home/default-theme.svg",
  "server/core/plugin-host.js",
  "server/core/zip.js",
  "server/core/migrate.js",
  "server/core/themes.js",
  "server/core/sanitize-html.js",
  "server/core/obs.js",
  "server/core/stream-health.js",
  "server/core/twitch.js",
  "server/core/chat.js",
  "server/core/chat-bot.js",
  "server/core/chat-irc.js",
  "server/assets/core/client.js",
  "server/assets/core/events-worker.js",
  "server/assets/core/live.js",
  "server/assets/core/forms.js",
  "server/assets/core/color.js",
  "server/assets/core/forms.css",
  "server/assets/core/template.js",
  "server/assets/core/oat.css",
  "server/assets/core/icons.css",
  "server/assets/core/alerts.js",
  "server/assets/core/alerts.css",
  "server/assets/core/alerts-panel.js",
  "server/assets/core/appearance.js",
  "server/assets/core/details.js",
  "server/assets/shell/shell.css",
  "server/assets/shell/dom.js",
  "server/assets/shell/shell.js",
  "server/assets/shell/sources.js",
  "server/assets/shell/test.js",
  "server/assets/home/home.css",
  "server/assets/home/home.html",
  "server/assets/home/home.js",
  "server/assets/home/dashboard.js",
  "server/assets/home/obs.js",
  "server/assets/home/game.js",
  "server/assets/home/sources.js",
  "server/assets/home/bot.js",
  "server/assets/home/excluded.js",
  "server/assets/home/backup.js",
  "server/core/backup.js",
  "server/core/auto-backup.js",
  "server/core/live-history.js",
  "server/core/live-clock.js",
  "server/core/excluded.js",
  "server/core/updates.js",
  "server/core/updater.js",
  "server/core/rollback.js",
  "server/core/signature.js",
  "server/core/update-key.js",
  "server/core/targz.js",
  "server/core/test-events.js",
  "server/core/crash.js",
  "server/core/game.js",
  "server/core/report.js",
  "server/core/hark-scenes.js",
  "server/assets/scene/quad.js",
  "server/assets/scene/scene.js",
  "server/assets/scene/scene.css",
  "server/assets/home/settings.js",
  "server/assets/home/assistant.js",
  "server/assets/home/start.js",
  "server/assets/home/bilan.js",
  "server/assets/home/lives.js",
  "server/assets/home/rehearsal.js",
  "server/assets/home/layout.js",
  "server/assets/home/report.js",
  "server/assets/home/server-info.js",
  "server/assets/home/scene-geometry.js",
  "server/assets/home/hark-scene.js",
  "server/assets/theme/host.js",
  "server/assets/theme/runtime.js",
  "server/assets/panel/panel.html",
  "server/assets/panel/panel.css",
  "server/assets/panel/panel.js",
  "server/README.md",
  "plugins/README.md",
  "DOC-PLUGINS.md", // référence complète de l'API des plugins
  "DOC-THEMES.md", // guide « Créer un thème »
  "themes/README.md",
  "package.json", // version affichée dans l'onglet « Serveur »
  "README.md",
  "CHANGELOG.md",
  "LICENSE",
  "NOTICE",
];

// Plugins fournis avec Hark! (dossiers de plugins/, copiés en entier). Liste fermée : un plugin
// d'essai posé dans plugins/ n'est jamais embarqué par erreur.
const OFFICIAL_PLUGINS = ["alertes", "chat", "commandes", "badges-twitch", "chillhop"];
// Plugins officiels fournis sans être installés : seulement dans server/plugins-officiels, installables en un clic
// depuis la page Plugins de l'accueil (pour ne pas tout activer d'office).
const OPTIONAL_PLUGINS = ["objectifs", "points-de-chaine", "raids", "compteurs", "fin-de-live", "sondages", "file-attente", "tipeee", "infos-stream", "jeux", "securite", "annonce-discord", "macros"];

// Thèmes fournis avec Hark! (dossiers de themes/). Même principe : liste fermée, le thème de test
// de tools/test-themes n'est jamais embarqué.
const OFFICIAL_THEMES = ["neon", "regie", "affiches", "metro", "cabinet", "marquise"];

// Lanceurs sans OBS (utiles aussi pour OBS en Flatpak sous Linux). Le cœur tourne avec tous les droits ;
// il lance chaque plugin avec des droits restreints (voir server/core/plugin-process.js).
const DENO_RUN = "run --no-prompt --no-remote -A";
// Après une mise à jour, le serveur demande à être relancé (fichier server/redemarrer) ; si la nouvelle version
// s'arrête avant d'être validée (server/maj-a-verifier), l'ancienne est remise (voir server/core/rollback.js).
// Après une erreur fatale (server/plantage), le serveur est relancé (voir server/core/crash.js).
const ROLLBACK = "../.version-precedente/rollback.js";
const LAUNCHERS = {
  win: ["Lancer Hark.bat", [
    "@echo off",
    "title Hark!",
    // Dossier du lanceur gardé tout de suite : %~dp0 peut changer après « cd » selon la façon dont le .bat est lancé.
    'set "HARK_DIR=%~dp0"',
    'cd /d "%HARK_DIR%server"',
    "set DENO_NO_UPDATE_CHECK=1",
    'set "DENO_DIR=%HARK_DIR%runtime\\deno-cache"',
    "set HARK_LAUNCHER=bat",
    'if not defined HARK_NO_BROWSER start "" http://localhost:3000/panel',
    ":lancer",
    `"%HARK_DIR%runtime\\deno.exe" ${DENO_RUN} server.js`,
    "if exist redemarrer (del redemarrer & goto lancer)",
    `if exist maj-a-verifier if exist "${ROLLBACK.replace(/\//g, "\\")}" ("%HARK_DIR%runtime\\deno.exe" ${DENO_RUN} "${ROLLBACK.replace(/\//g, "\\")}" .. & goto lancer)`,
    "if exist maj-a-verifier del maj-a-verifier",
    // Erreur fatale : le serveur demande à être relancé (3 fois en 5 minutes au plus, voir server/core/crash.js).
    "if exist plantage (del plantage & echo Hark! s'est arrete apres une erreur : redemarrage dans 3 s. & ping -n 4 127.0.0.1 >nul & goto lancer)",
    "pause",
  ].join("\r\n") + "\r\n"],
  darwin: ["Lancer Hark.command", unixLauncher("open http://localhost:3000/panel")],
  linux: ["lancer-hark.sh", unixLauncher("xdg-open http://localhost:3000/panel >/dev/null 2>&1")],
};
function unixLauncher(openPanel) {
  return [
    "#!/bin/sh",
    'cd "$(dirname "$0")/server" || exit 1',
    'export DENO_NO_UPDATE_CHECK=1 DENO_DIR="$(pwd)/../runtime/deno-cache" HARK_LAUNCHER=sh',
    `[ -z "$HARK_NO_BROWSER" ] && (sleep 2; ${openPanel}) &`,
    "while :; do",
    `  "../runtime/deno" ${DENO_RUN} server.js`,
    "  if [ -f redemarrer ]; then rm -f redemarrer; continue; fi",
    `  if [ -f maj-a-verifier ] && [ -f ${ROLLBACK} ]; then "../runtime/deno" ${DENO_RUN} ${ROLLBACK} ..; rm -f maj-a-verifier; continue; fi`,
    "  rm -f maj-a-verifier",
    '  if [ -f plantage ]; then rm -f plantage; echo "Hark! s\'est arrêté après une erreur : redémarrage dans 3 s."; sleep 3; continue; fi',
    "  break",
    "done",
  ].join("\n") + "\n";
}

function log(...a) { console.log("[build]", ...a); }

function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: "inherit", ...opts });
}

// tar de Windows (bsdtar) sait lire et écrire les zip ; ailleurs on utilise zip/unzip.
const WIN_TAR = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");

// N'extrait que les fichiers demandés (members) : évite les liens symboliques npm/npx,
// que Windows ne sait pas créer, et gagne du temps.
function extract(archive, dest, members) {
  fs.mkdirSync(dest, { recursive: true });
  if (archive.endsWith(".zip")) {
    if (process.platform === "win32") run(WIN_TAR, ["-xf", archive, "-C", dest, ...members]);
    else run("unzip", ["-q", archive, ...members, "-d", dest]);
  } else {
    // Sous Windows, le tar de Git Bash confond « D: » avec un serveur distant : on prend celui du système.
    run(process.platform === "win32" ? WIN_TAR : "tar", ["-xzf", archive, "-C", dest, ...members]);
  }
}

function createArchive(kind, srcParent, folderName, outFile) {
  fs.rmSync(outFile, { force: true });
  if (kind === "zip") {
    if (process.platform === "win32") run(WIN_TAR, ["-a", "-cf", outFile, folderName], { cwd: srcParent });
    else run("zip", ["-qr", outFile, folderName], { cwd: srcParent });
  } else {
    run(process.platform === "win32" ? WIN_TAR : "tar", ["-czf", outFile, folderName], { cwd: srcParent });
  }
}

const download = (url, file) => fetchFile(url, file, { log });

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

// Télécharge et vérifie le Deno officiel d'une plateforme ; renvoie le dossier extrait (deno + LICENSE).
async function fetchDeno(target) {
  if (!DENO_VERSION) throw new Error('Version de Deno à embarquer manquante : "harkDenoVersion" dans package.json.');
  const t = TARGETS[target];
  const fileName = `deno-${t.triple}.zip`;
  const base = `https://github.com/denoland/deno/releases/download/${DENO_VERSION}/`;

  const sumFile = path.join(CACHE, `${fileName}-${DENO_VERSION}.sha256sum`);
  await download(base + fileName + ".sha256sum", sumFile);
  // Format « empreinte  nom » (macOS, Linux) ou sortie de Get-FileHash (Windows) : on prend l'empreinte.
  const expected = (fs.readFileSync(sumFile, "utf8").match(/\b[0-9a-f]{64}\b/i) || [])[0]?.toLowerCase();
  if (!expected) throw new Error(`Empreinte introuvable dans ${fileName}.sha256sum`);

  const archive = path.join(CACHE, `${DENO_VERSION}-${fileName}`);
  await download(base + fileName, archive);
  const actual = sha256(archive);
  if (actual !== expected) {
    fs.rmSync(archive, { force: true });
    throw new Error(`Empreinte SHA-256 invalide pour ${fileName} (attendu ${expected}, reçu ${actual})`);
  }
  log("Empreinte vérifiée :", fileName);

  const out = path.join(CACHE, `deno-${DENO_VERSION}-${target}`);
  const exe = t.os === "win" ? "deno.exe" : "deno";
  if (!fs.existsSync(path.join(out, exe))) extract(archive, out, [exe]);
  // Licence de Deno (MIT), à joindre au binaire.
  await download(`https://raw.githubusercontent.com/denoland/deno/${DENO_VERSION}/LICENSE.md`, path.join(out, "LICENSE.md"));
  return out;
}

// Fichiers du serveur oubliés dans APP_FILES : un module chargé par require (« ./core/x ») ou un fichier
// de server/assets (pages, scripts et styles, tous servis par Hark!). Sans cette vérification, l'archive se fabriquait sans eux et
// Hark! ne démarrait plus.
function checkAppFiles() {
  const listed = new Set(APP_FILES.map((f) => f.replace(/\?$/, "")));
  const missing = new Set();
  for (const rel of listed) {
    if (!/^server\/.*\.js$/.test(rel) || rel.startsWith("server/assets/")) continue;
    const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
    for (const m of text.matchAll(/require\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g)) {
      let dep = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]));
      if (!/\.(js|json)$/.test(dep)) dep += ".js";
      if (!dep.startsWith("server/")) continue; // package.json, plugins… : listés à part
      if (!listed.has(dep)) missing.add(dep + " (chargé par " + rel + ")");
    }
  }
  for (const name of fs.readdirSync(path.join(ROOT, "server/assets"), { recursive: true })) {
    const rel = "server/assets/" + name.split(path.sep).join("/");
    if (/\.(js|css|svg|html)$/.test(rel) && !listed.has(rel)) missing.add(rel);
  }
  if (missing.size) throw new Error("Fichiers absents de APP_FILES (tools/build.js) :\n  " + [...missing].join("\n  "));
}

function copyApp(dest) {
  checkAppFiles();
  for (const entry of APP_FILES) {
    const optional = entry.endsWith("?");
    const rel = entry.replace(/\?$/, "");
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) {
      if (optional) continue;
      throw new Error("Fichier manquant : " + rel);
    }
    fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true });
    fs.copyFileSync(src, path.join(dest, rel));
  }
  fs.mkdirSync(path.join(dest, "plugins"), { recursive: true });
  for (const id of OFFICIAL_PLUGINS) {
    const src = path.join(ROOT, "plugins", id);
    if (!fs.existsSync(path.join(src, "plugin.json"))) throw new Error("Plugin officiel manquant : " + id);
    const keep = (f) => !path.basename(f).startsWith(".");
    fs.cpSync(src, path.join(dest, "plugins", id), { recursive: true, filter: keep });
    // Copie de secours : réinstallable depuis l'accueil après une désinstallation.
    fs.cpSync(src, path.join(dest, "server", "plugins-officiels", id), { recursive: true, filter: keep });
  }
  for (const id of OPTIONAL_PLUGINS) {
    const src = path.join(ROOT, "plugins", id);
    if (!fs.existsSync(path.join(src, "plugin.json"))) throw new Error("Plugin officiel manquant : " + id);
    fs.cpSync(src, path.join(dest, "server", "plugins-officiels", id), { recursive: true, filter: (f) => !path.basename(f).startsWith(".") });
  }
  for (const id of OFFICIAL_THEMES) {
    const src = path.join(ROOT, "themes", id);
    if (!fs.existsSync(path.join(src, "theme.json"))) throw new Error("Thème officiel manquant : " + id);
    const keep = (f) => !path.basename(f).startsWith(".");
    fs.cpSync(src, path.join(dest, "themes", id), { recursive: true, filter: keep });
    // Copie de secours : réinstallable depuis l'onglet Réglages après une désinstallation.
    fs.cpSync(src, path.join(dest, "server", "themes-officiels", id), { recursive: true, filter: keep });
  }
}

// hark-build.json : version, plateforme et empreinte SHA-256 de chaque fichier de l'archive.
// Sert à la mise à jour en un clic (core/updater.js) : elle ne remplace ou n'efface que ces fichiers-là,
// et repère les plugins officiels modifiés à la main.
function writeBuildManifest(app, target) {
  const files = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else files[path.relative(app, full).split(path.sep).join("/")] = sha256(full);
    }
  };
  walk(app);
  const sorted = Object.fromEntries(Object.keys(files).sort().map((k) => [k, files[k]]));
  fs.writeFileSync(path.join(app, "hark-build.json"), JSON.stringify({ format: 1, version: VERSION, target, files: sorted }, null, 1) + "\n");
}

async function buildTarget(target, { local = false } = {}) {
  const t = TARGETS[target];
  if (!t) throw new Error(`Plateforme inconnue : ${target} (possibles : ${Object.keys(TARGETS).join(", ")})`);
  const name = `Hark-${VERSION}-${target}`;
  const stage = path.join(DIST, name);
  const app = path.join(stage, "Hark");
  fs.rmSync(stage, { recursive: true, force: true });
  copyApp(app);

  // Deno embarqué : runtime/deno.exe (Windows) ou runtime/deno (macOS, Linux).
  const runtime = path.join(app, "runtime");
  const bin = path.join(runtime, t.os === "win" ? "deno.exe" : "deno");
  fs.mkdirSync(runtime, { recursive: true });
  if (local) {
    const src = process.env.HARK_DENO || (typeof Deno !== "undefined" ? Deno.execPath() : "");
    if (!src || !fs.existsSync(src)) throw new Error("--local : indique l'exécutable Deno avec la variable HARK_DENO.");
    fs.copyFileSync(src, bin);
  } else {
    const denoDir = await fetchDeno(target);
    fs.copyFileSync(path.join(denoDir, path.basename(bin)), bin);
    fs.copyFileSync(path.join(denoDir, "LICENSE.md"), path.join(runtime, "LICENSE-deno.md"));
  }
  if (t.os !== "win") fs.chmodSync(bin, 0o755);

  const [launcherName, launcher] = LAUNCHERS[t.os];
  fs.writeFileSync(path.join(app, launcherName), launcher, { mode: 0o755 });

  writeBuildManifest(app, target);

  const out = path.join(DIST, `${name}.${t.archive}`);
  createArchive(t.archive, stage, "Hark", out);
  fs.rmSync(stage, { recursive: true, force: true });
  log("Archive prête :", path.relative(ROOT, out), `(${(fs.statSync(out).size / 1048576).toFixed(1)} Mo)`);
  return out;
}

(async () => {
  const args = process.argv.slice(2);
  const local = args.includes("--local");
  let targets = args.filter((a) => !a.startsWith("--"));
  if (local) {
    const os = { win32: "win", darwin: "darwin", linux: "linux" }[process.platform];
    targets = [`${os}-${process.arch}`];
  } else if (!targets.length) {
    targets = Object.keys(TARGETS);
  }
  fs.mkdirSync(DIST, { recursive: true });
  for (const t of targets) await buildTarget(t, { local });
})().catch((err) => {
  console.error("[build] Échec :", err.message);
  process.exit(1);
});
