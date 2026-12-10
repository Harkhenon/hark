#!/usr/bin/env node
// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests de la mise à jour en un clic (server/core/updater.js), sans réseau ni vrai Hark! :
//
//   node tools/test-updater.js
//
// Une fausse installation est créée dans un dossier temporaire (avec données en mode portable, plugin tiers,
// plugin officiel modifié, plugin officiel désinstallé), puis mise à jour depuis une fausse Release locale,
// en .zip (Windows) et en .tar.gz (macOS, Linux). Vérifie aussi que tout ce qui est douteux est refusé.

"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const lib = require("./test-update-lib");
const { createUpdater } = require("../server/core/updater");
const { rollback } = require("../server/core/rollback");

let failures = 0, passed = 0;
function check(ok, what) {
  if (ok) { passed++; console.log("  ✓ " + what); } else { failures++; console.log("  ✗ " + what); }
}

const ROLLBACK_SRC = fs.readFileSync(path.join(__dirname, "..", "server", "core", "rollback.js"));

// Version « installée » : fichiers de l'application + manifeste, puis données et ajouts de l'utilisateur.
function app(version, extra = {}) {
  const files = new Map([
    ["server/server.js", `// serveur ${version}\n`],
    ["server/core/rollback.js", ROLLBACK_SRC],
    ["server/assets/home/a.js", `// a ${version}\n`],
    ["plugins/chat/plugin.json", `{"id":"chat","v":"${version}"}`],
    ["plugins/chat/main.js", `// chat ${version}\n`],
    ["plugins/alertes/plugin.json", `{"id":"alertes","v":"${version}"}`],
    ["plugins/commandes/plugin.json", `{"id":"commandes","v":"${version}"}`],
    ["themes/neon/theme.json", `{"id":"neon","v":"${version}"}`],
    ["runtime/deno", `binaire ${version}`],
    ["package.json", `{"version":"${version}"}`],
    ...Object.entries(extra),
  ].map(([k, v]) => [k, { data: Buffer.from(v), mode: k === "runtime/deno" ? 0o755 : 0o644 }]));
  return files;
}

function install(root, files, target) {
  for (const [rel, f] of files) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), f.data);
  }
  fs.writeFileSync(path.join(root, "hark-build.json"), lib.manifest(files.get("package.json").data.toString().match(/"version":"([^"]+)"/)[1], target, files));
}

function archiveOf(files, version, target, kind, tweak = (e) => e) {
  const all = new Map(files);
  all.set("hark-build.json", { data: lib.manifest(version, target, files), mode: 0o644 });
  const entries = tweak([...all].map(([name, f]) => ({ name: "Hark/" + name, data: f.data, mode: f.mode })));
  return kind === "zip" ? lib.makeZip(entries) : lib.makeTarGz(entries);
}

async function scenario(kind, target) {
  console.log(`\n== Archive .${kind} (${target})`);
  const ext = kind === "zip" ? "zip" : "tar.gz";
  const keys = lib.testKeys();
  const gh = await lib.startFakeGitHub();
  process.env.HARK_UPDATE_URL = gh.url;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hark-maj-"));
  const logs = [];

  // Installé : 1.0.0 + ce que l'utilisateur a ajouté ou modifié.
  install(root, app("1.0.0", { "server/ancien.js": "// supprimé en 1.1.0\n" }), target);
  const userFiles = {
    "server/config.json": '{"port":3000}', // données en mode portable
    "server/tokens.json": '{"secret":true}',
    "server/plugins/chat/settings.json": '{"a":1}',
    "plugins/meteo/plugin.json": '{"id":"meteo"}', // plugin tiers
    "themes/perso/theme.json": '{"id":"perso"}', // thème tiers
    "plugins/meteo-officiel/plugin.json": '{"id":"tiers du même nom"}', // tiers qui porte le nom d'un nouvel officiel
  };
  for (const [rel, v] of Object.entries(userFiles)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), v);
  }
  fs.writeFileSync(path.join(root, "plugins/alertes/plugin.json"), '{"id":"alertes","modifie":"à la main"}'); // officiel modifié
  fs.rmSync(path.join(root, "plugins/commandes"), { recursive: true }); // officiel désinstallé

  // Nouvelle version 1.1.0.
  const v2 = app("1.1.0", { "server/nouveau.js": "// ajouté en 1.1.0\n", "plugins/meteo-officiel/plugin.json": '{"id":"meteo-officiel"}' });
  const asset = `Hark-1.1.0-${target}.${ext}`;
  const good = archiveOf(v2, "1.1.0", target, kind);
  let latest = null;
  const checker = { state: () => ({ available: !!latest, latest }) };
  const publish = (rel) => {
    gh.setRelease(rel);
    latest = { version: rel.version, assets: Object.entries(rel.files).map(([name, data]) => ({ name, size: data.length, url: gh.url.replace("/releases", "/dl/") + name })) };
  };
  const updater = (k = [keys.publicKey]) => createUpdater({ rootDir: root, checker, keys: k, log: (...a) => logs.push(a.join(" ")) });
  const refused = async (what, rel, keysList) => {
    publish(rel);
    const before = fs.readFileSync(path.join(root, "server/server.js"), "utf8");
    let msg = null;
    try { await updater(keysList).install(); } catch (err) { msg = err.message; }
    check(msg && before === fs.readFileSync(path.join(root, "server/server.js"), "utf8"), `${what} : refusé (${msg})`);
  };

  // Refus.
  await refused("Signature d'une autre clé", lib.signedRelease(lib.testKeys(), "1.1.0", asset, good));
  await refused("Aucune clé connue", lib.signedRelease(keys, "1.1.0", asset, good), []);
  const sigless = lib.signedRelease(keys, "1.1.0", asset, good); delete sigless.files["SHA256SUMS.sig"];
  await refused("Release non signée", sigless);
  const tampered = Buffer.from(good); tampered[tampered.length - 100] ^= 1;
  await refused("Archive modifiée après signature", lib.signedRelease(keys, "1.1.0", asset, tampered, { sumsFor: good }));
  await refused("Archive pour un autre système", lib.signedRelease(keys, "1.1.0", asset, archiveOf(v2, "1.1.0", "autre-x64", kind)));
  await refused("Version de l'archive différente de la Release", lib.signedRelease(keys, "1.1.0", asset, archiveOf(v2, "1.0.5", target, kind)));
  await refused("Fichier différent de son manifeste", lib.signedRelease(keys, "1.1.0", asset,
    archiveOf(v2, "1.1.0", target, kind, (e) => e.map((x) => x.name === "Hark/server/server.js" ? { ...x, data: Buffer.from("// piégé") } : x))));
  await refused("Fichier en trop", lib.signedRelease(keys, "1.1.0", asset,
    archiveOf(v2, "1.1.0", target, kind, (e) => [...e, { name: "Hark/server/porte-derobee.js", data: Buffer.from("x") }])));
  await refused("Chemin « .. » dans l'archive", lib.signedRelease(keys, "1.1.0", asset,
    archiveOf(v2, "1.1.0", target, kind, (e) => [...e, { name: "Hark/../evil.js", data: Buffer.from("x") }])));
  if (kind === "tar.gz") {
    await refused("Lien symbolique dans l'archive", lib.signedRelease(keys, "1.1.0", asset,
      archiveOf(v2, "1.1.0", target, kind, (e) => [...e, { name: "Hark/lien", type: "2" }])));
  }
  check(!fs.existsSync(path.join(root, "..", "evil.js")), "Rien écrit hors du dossier de Hark!");
  check(!fs.existsSync(path.join(root, ".version-precedente")), "Aucune copie faite pour une archive refusée");

  // Mise à jour réussie.
  publish(lib.signedRelease(keys, "1.1.0", asset, good));
  const u = updater();
  check(u.state().canInstall, "Bouton « Mettre à jour » proposé");
  const s = await u.install();
  const read = (rel) => { try { return fs.readFileSync(path.join(root, rel), "utf8"); } catch { return null; } };
  check(s.phase === "manual", "Sans lanceur : redémarrage à faire à la main");
  check(read("server/server.js") === "// serveur 1.1.0\n", "Cœur remplacé");
  check(read("server/nouveau.js") !== null && read("server/ancien.js") === null, "Fichier ajouté, fichier retiré");
  check(read("plugins/chat/main.js") === "// chat 1.1.0\n", "Plugin officiel intact : mis à jour");
  check(read("plugins/alertes/plugin.json").includes("à la main"), "Plugin officiel modifié à la main : gardé");
  check(read("plugins/commandes/plugin.json") === null, "Plugin officiel désinstallé : pas réinstallé");
  check(read("plugins/meteo-officiel/plugin.json").includes("tiers"), "Plugin tiers du même nom qu'un nouvel officiel : gardé");
  check(Object.entries(userFiles).every(([rel, v]) => read(rel) === v), "Données, jetons, plugins et thèmes tiers intacts");
  check(JSON.parse(read("hark-build.json")).version === "1.1.0", "Manifeste à jour");
  if (kind === "tar.gz" && process.platform !== "win32") check((fs.statSync(path.join(root, "runtime/deno")).mode & 0o111) !== 0, "Deno reste exécutable");
  check(fs.existsSync(path.join(root, "server/maj-a-verifier")), "Nouvelle version à valider au démarrage");
  check(fs.existsSync(path.join(root, ".version-precedente/rollback.js")), "Outil de retour arrière gardé avec l'ancienne version");
  check(!fs.readdirSync(path.join(root, "server")).some((f) => f.endsWith(".maj-tmp")), "Aucun fichier temporaire restant");

  // Retour arrière (comme le ferait le lanceur avec la copie gardée).
  rollback(root, { reason: "test", log: () => {} });
  check(read("server/server.js") === "// serveur 1.0.0\n", "Retour arrière : cœur remis");
  check(read("server/ancien.js") !== null && read("server/nouveau.js") === null, "Retour arrière : fichiers ajoutés retirés, retirés remis");
  check(read("plugins/alertes/plugin.json").includes("à la main"), "Retour arrière : plugin modifié toujours gardé");
  check(Object.entries(userFiles).every(([rel, v]) => read(rel) === v), "Retour arrière : données intactes");
  check(JSON.parse(read("hark-build.json")).version === "1.0.0", "Retour arrière : manifeste remis");
  check(!fs.existsSync(path.join(root, "server/maj-a-verifier")) && fs.existsSync(path.join(root, "server/maj-annulee.json")), "Retour arrière : message pour l'accueil");
  check(updater().state().notice && updater().state().notice.to === "1.0.0", "L'accueil annonce le retour à 1.0.0");

  // Copie de développement : pas de mise à jour en un clic.
  fs.renameSync(path.join(root, "hark-build.json"), path.join(root, "hark-build.json.bak"));
  check(/développement/.test(updater().state().reason || ""), "Copie de développement : bouton non proposé");
  fs.renameSync(path.join(root, "hark-build.json.bak"), path.join(root, "hark-build.json"));

  gh.close();
  fs.rmSync(root, { recursive: true, force: true });
}

(async () => {
  await scenario("zip", "win-x64");
  await scenario("tar.gz", "linux-x64");
  console.log(`\n${passed} vérifications réussies, ${failures} en échec.`);
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
