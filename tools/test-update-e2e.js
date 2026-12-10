#!/usr/bin/env node
// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Test de bout en bout de la mise à jour, avec une vraie archive et son vrai lanceur (« Lancer Hark.bat »,
// « Lancer Hark.command » ou « lancer-hark.sh ») :
//
//   node tools/test-update-e2e.js dist/Hark-<version>-<plateforme>.<zip|tar.gz> [--lanceur-simule]
//
// --lanceur-simule : le test joue lui-même le rôle du lanceur, avec les mêmes règles (pour les machines où les
// fichiers .bat ne peuvent pas être lancés). GitHub Actions utilise toujours le vrai lanceur.
//
// 1. mise à jour vers une fausse version 99.0.0 signée avec une clé de test, redémarrage par le lanceur ;
// 2. validation après 20 s, puis retour à la version précédente avec le bouton ;
// 3. mise à jour vers une version 99.0.1 qui plante au démarrage : le lanceur doit remettre l'ancienne seul.
// Données, plugin tiers et réglages doivent rester intacts. Port 3199, dossier temporaire, aucun navigateur ouvert.

"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const lib = require("./test-update-lib");
const { readZip } = require("../server/core/zip");
const { readTarGz } = require("../server/core/targz");

const PORT = 3199;
const BASE = `http://localhost:${PORT}`;
const archivePath = process.argv[2];
if (!archivePath || !fs.existsSync(archivePath)) {
  console.error("Indique l'archive à tester : node tools/test-update-e2e.js dist/Hark-…");
  process.exit(1);
}
const kind = archivePath.endsWith(".zip") ? "zip" : "tar.gz";
const LIMITS = { files: 5000, totalSize: 600 * 1024 * 1024 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(ok, what) {
  console.log((ok ? "  ✓ " : "  ✗ ") + what);
  if (!ok) failures++;
  return ok;
}

// Extraction avec les lecteurs de Hark! (pas de dépendance au tar / unzip du système).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-e2e-"));
const raw = fs.readFileSync(archivePath);
const entries = kind === "zip" ? readZip(raw, LIMITS) : readTarGz(raw, LIMITS);
for (const e of entries) {
  const dest = path.join(tmp, e.name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, e.data, e.mode ? { mode: e.mode & 0o777 } : undefined);
}
const root = path.join(tmp, "Hark");
const build = JSON.parse(fs.readFileSync(path.join(root, "hark-build.json"), "utf8"));
const isWin = build.target.startsWith("win-");
console.log(`Archive ${build.version} (${build.target}) extraite dans ${tmp}`);

// Ajouts de l'utilisateur, qui doivent survivre à tout.
const data = path.join(tmp, "donnees");
fs.mkdirSync(path.join(root, "plugins", "meteo"), { recursive: true });
fs.writeFileSync(path.join(root, "plugins", "meteo", "plugin.json"), '{"id":"meteo","name":"Météo","version":"1.0.0"}');
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, "marqueur.txt"), "mes données");

// Versions publiées : copie de l'archive installée, version changée (et modifiée par « mutate »).
const keys = lib.testKeys();
const original = lib.readTree(root);
function release(version, mutate = () => {}) {
  const files = new Map([...original].filter(([rel]) => rel !== "hark-build.json" && !rel.startsWith("plugins/meteo/")));
  const pkg = JSON.parse(files.get("package.json").data.toString("utf8"));
  pkg.version = version;
  files.set("package.json", { data: Buffer.from(JSON.stringify(pkg, null, 2) + "\n"), mode: 0o644 });
  mutate(files);
  files.set("hark-build.json", { data: lib.manifest(version, build.target, files), mode: 0o644 });
  const list = [...files].map(([name, f]) => ({ name: "Hark/" + name, data: f.data, mode: f.mode }));
  const archive = kind === "zip" ? lib.makeZip(list) : lib.makeTarGz(list);
  return lib.signedRelease(keys, version, `Hark-${version}-${build.target}.${kind}`, archive);
}

// Même boucle que les lanceurs de tools/build.js : relance sur « redemarrer », retour arrière sur « maj-a-verifier ».
function simulateLauncher(env, capture) {
  const deno = path.join(root, "runtime", isWin ? "deno.exe" : "deno");
  const server = path.join(root, "server");
  const run = ["run", "--no-prompt", "--no-remote", "-A"];
  const opts = { cwd: server, env: { ...env, HARK_LAUNCHER: "test", DENO_NO_UPDATE_CHECK: "1", DENO_DIR: path.join(root, "runtime", "deno-cache") } };
  let stopped = false, proc = null;
  (async () => {
    while (!stopped) {
      proc = capture(spawn(deno, [...run, "server.js"], { ...opts, stdio: ["ignore", "pipe", "pipe"] }));
      await new Promise((r) => proc.on("exit", r));
      if (stopped) break;
      if (fs.existsSync(path.join(server, "redemarrer"))) { fs.rmSync(path.join(server, "redemarrer")); continue; }
      const rb = path.join(root, ".version-precedente", "rollback.js");
      if (fs.existsSync(path.join(server, "maj-a-verifier")) && fs.existsSync(rb)) {
        await new Promise((r) => capture(spawn(deno, [...run, rb, ".."], { ...opts, stdio: ["ignore", "pipe", "pipe"] })).on("exit", r));
        fs.rmSync(path.join(server, "maj-a-verifier"), { force: true });
        continue;
      }
      break;
    }
  })();
  return { stop: () => { stopped = true; if (proc) proc.kill(); } };
}

async function api(p, body) {
  const res = await fetch(BASE + p, body === undefined ? { cache: "no-store" }
    : { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify(body) });
  return res.json();
}
async function waitFor(what, test, timeout = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await test()) return true; } catch { /* serveur arrêté */ }
    await sleep(1000);
  }
  check(false, what + " (délai dépassé)");
  return false;
}
const version = async () => (await api("/api/update")).current;

(async () => {
  const gh = await lib.startFakeGitHub();
  const launcherName = isWin ? "Lancer Hark.bat" : fs.existsSync(path.join(root, "Lancer Hark.command")) ? "Lancer Hark.command" : "lancer-hark.sh";
  const env = { ...process.env, PORT: String(PORT), HARK_DATA: data, HARK_NO_BROWSER: "1", HARK_UPDATE_URL: gh.url, HARK_UPDATE_TEST_KEY: keys.publicKey };
  let output = "";
  const capture = (p) => { p.stdout.on("data", (d) => { output += d; }); p.stderr.on("data", (d) => { output += d; }); return p; };
  let child = null, simulated = null;
  if (process.argv.includes("--lanceur-simule")) simulated = simulateLauncher(env, capture);
  else {
    child = capture(isWin
      ? spawn("cmd.exe", ["/d", "/s", "/c", `""${path.join(root, launcherName)}""`], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], windowsVerbatimArguments: true })
      : spawn("sh", [launcherName], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], detached: true }));
  }

  try {
    await waitFor("Démarrage", async () => (await version()) === build.version);
    console.log(`\n== Mise à jour ${build.version} -> 99.0.0`);
    // Sous Windows : un deno.exe différent, pour tester le remplacement de l'exécutable en cours d'utilisation.
    gh.setRelease(release("99.0.0", (files) => {
      if (isWin) { const d = files.get("runtime/deno.exe"); files.set("runtime/deno.exe", { ...d, data: Buffer.concat([d.data, Buffer.alloc(16)]) }); }
      files.set("server/fichier-ajoute-en-99.txt", { data: Buffer.from("nouveau"), mode: 0o644 });
    }));
    let u = await api("/api/update/check", {});
    check(u.available && u.updater.canInstall, "Version 99.0.0 proposée avec le bouton « Mettre à jour »");
    check(u.updater.launcher, "Lanceur capable de redémarrer Hark! détecté");
    u = await api("/api/update/install", {});
    check(u.updater.phase === "restart", "Installée, redémarrage demandé" + (u.failed ? " — " + u.failed : ""));
    await waitFor("Redémarrage en 99.0.0", async () => (await version()) === "99.0.0");
    check(fs.existsSync(path.join(root, "server", "fichier-ajoute-en-99.txt")), "Nouveau fichier présent");
    if (isWin) check(!fs.existsSync(path.join(root, "runtime", "deno.exe.ancien")), "Ancien deno.exe remplacé puis effacé");
    await waitFor("Validation de la nouvelle version (20 s)", async () => (await api("/api/update")).updater.canRollback, 40000);
    check(!fs.existsSync(path.join(root, "server", "maj-a-verifier")), "Nouvelle version validée");

    console.log("\n== Bouton « Revenir à la version précédente »");
    u = await api("/api/update/revert", {});
    check(u.updater.phase === "restart", "Retour demandé" + (u.failed ? " — " + u.failed : ""));
    await waitFor(`Redémarrage en ${build.version}`, async () => (await version()) === build.version);
    check(!fs.existsSync(path.join(root, "server", "fichier-ajoute-en-99.txt")), "Fichier de la 99.0.0 retiré");
    check(JSON.parse(fs.readFileSync(path.join(root, "hark-build.json"), "utf8")).version === build.version, "Manifeste remis");

    console.log(`\n== Mise à jour vers une version 99.0.1 qui plante au démarrage`);
    gh.setRelease(release("99.0.1", (files) => {
      const s = files.get("server/server.js");
      files.set("server/server.js", { ...s, data: Buffer.concat([Buffer.from('throw new Error("version de test cassée");\n'), s.data]) });
    }));
    await api("/api/update/dismiss", {});
    u = await api("/api/update/check", {});
    check(u.available && u.latest.version === "99.0.1", "Version 99.0.1 proposée");
    u = await api("/api/update/install", {});
    check(u.updater.phase === "restart", "Installée, redémarrage demandé");
    await sleep(3000);
    await waitFor(`Retour automatique en ${build.version}`, async () => (await version()) === build.version, 90000);
    u = await api("/api/update");
    check(u.updater.notice && u.updater.notice.from === "99.0.1" && u.updater.notice.to === build.version, "L'accueil annonce le retour arrière");
    check(!fs.existsSync(path.join(root, "server", "maj-a-verifier")), "Plus de version en attente");

    console.log("\n== Ce qui ne doit pas bouger");
    check(fs.readFileSync(path.join(data, "marqueur.txt"), "utf8") === "mes données", "Données intactes");
    check(fs.existsSync(path.join(data, "plugins.json")), "État des plugins gardé");
    check(fs.existsSync(path.join(root, "plugins", "meteo", "plugin.json")), "Plugin tiers intact");
    const now = lib.readTree(root);
    const changed = [...original].filter(([rel, f]) => !now.has(rel) || lib.sha256(now.get(rel).data) !== lib.sha256(f.data)).map(([rel]) => rel);
    check(!changed.length, "Tous les fichiers d'origine remis à l'identique" + (changed.length ? " (différents : " + changed.slice(0, 5).join(", ") + ")" : ""));
  } catch (err) {
    check(false, "Erreur : " + err.message);
  } finally {
    if (simulated) simulated.stop();
    else if (isWin) { try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* déjà arrêté */ } }
    else { try { process.kill(-child.pid, "SIGTERM"); } catch { /* déjà arrêté */ } }
    gh.close();
  }
  if (failures) {
    console.log("\n--- Sortie du lanceur ---\n" + output.slice(-4000));
    try { console.log("--- server.log ---\n" + fs.readFileSync(path.join(data, "server.log"), "utf8").slice(-3000)); } catch { /* absent */ }
  }
  await sleep(1500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* fichiers encore ouverts sous Windows */ }
  console.log(failures ? `\n${failures} vérifications en échec.` : "\nMise à jour de bout en bout : tout est bon.");
  process.exit(failures ? 1 : 0);
})();
