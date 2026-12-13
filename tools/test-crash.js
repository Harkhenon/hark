// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests des plantages (server/core/crash.js) et du rapport « Signaler un problème » (server/core/report.js) :
// relance demandée au lanceur (3 fois en 5 minutes au plus), jamais pendant la vérification d'une mise à jour,
// avis de l'accueil une seule fois, et rapport sans jetons, clés, mots de passe, e-mails ni nom du compte.
//   node tools/test-crash.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createCrashGuard, MARKER } = require("../server/core/crash");
const { buildReport, redact } = require("../server/core/report");

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "✓" : "✗"} ${name}${!ok && detail ? " — " + detail : ""}`);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-crash-"));
const dataDir = path.join(tmp, "data");
const serverDir = path.join(tmp, "server");
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(serverDir, { recursive: true });
const logFile = path.join(dataDir, "server.log");
fs.writeFileSync(logFile, Array.from({ length: 60 }, (_, i) => `[12:00:${String(i).padStart(2, "0")}] ligne ${i}`).join("\n") + "\n");
const marker = path.join(serverDir, MARKER);
let clock = Date.parse("2026-12-13T20:00:00Z");
const guard = (launcher = "obs") => createCrashGuard({ dataDir, serverDir, version: "0.6.1", launcher, logFile, now: () => clock });

// --- Relances ---
let g = guard();
check("1er plantage : relance demandée", g.record(new Error("boum 1")) === true && fs.existsSync(marker));
g.start();
check("au démarrage, le fichier de relance est retiré", !fs.existsSync(marker));
let n = g.notice();
check("avis : relancé, message, version", n && n.restarted && !n.stopped && n.message === "boum 1" && n.version === "0.6.1", JSON.stringify(n));
clock += 60 * 1000;
check("2e plantage en 5 min : relance demandée", g.record(new Error("boum 2")) === true);
g.start();
clock += 60 * 1000;
check("3e plantage en 5 min : plus de relance", g.record(new Error("boum 3")) === false && !fs.existsSync(marker));
n = g.notice();
check("avis : arrêté pour ne pas tourner en boucle", n && n.stopped && !n.restarted, JSON.stringify(n));
clock += 6 * 60 * 1000;
check("plus de 5 min après : de nouveau relancé", g.record(new Error("boum 4")) === true);
g.start();

// Mise à jour pas encore validée : le lanceur remet l'ancienne version, pas de relance ici.
fs.writeFileSync(path.join(serverDir, "maj-a-verifier"), "{}");
clock += 10 * 60 * 1000;
check("mise à jour à vérifier : pas de fichier de relance", g.record(new Error("après maj")) === false && !fs.existsSync(marker));
fs.rmSync(path.join(serverDir, "maj-a-verifier"));

// Lancé à la main (sans lanceur qui sait relancer) : rien à relancer, mais l'avis reste.
clock += 10 * 60 * 1000;
g = guard("");
check("sans lanceur : pas de fichier de relance", g.record(new Error("à la main")) === false && !fs.existsSync(marker));
n = g.notice();
check("sans lanceur : avis « arrêté » sans « en boucle »", n && !n.restarted && !n.stopped, JSON.stringify(n));

// --- Avis : une fois, et seulement s'il est récent ---
g.dismiss();
check("avis lu : plus affiché", g.notice() === null);
clock += 60 * 1000;
g.record(new Error("nouveau"));
check("nouveau plantage : avis de nouveau", g.notice()?.message === "nouveau");
clock += 31 * 60 * 1000;
check("plantage vieux de plus de 30 min : pas d'avis", g.notice() === null);

// --- plantages.log ---
const details = g.details();
check("plantages.log : pile de l'erreur et fin du journal", details.includes("Error: nouveau") && details.includes("ligne 59") && !details.includes("ligne 10\n"));
const history = JSON.parse(fs.readFileSync(path.join(dataDir, "plantages.json"), "utf8"));
check("historique limité à 10 plantages", history.crashes.length <= 10, String(history.crashes.length));
const two = g.details();
check("signalement : les 2 derniers plantages, en entier", (two.match(/^===== /gm) || []).length === 2 && two.startsWith("===== ") && two.includes("Error: nouveau"), two.slice(0, 200));
const big = "x".repeat(300 * 1024);
fs.appendFileSync(path.join(dataDir, "plantages.log"), "===== ancien plantage\n" + big + "\n\n");
g.record(new Error("après un gros journal"));
const size = fs.statSync(path.join(dataDir, "plantages.log")).size;
check("plantages.log ne dépasse pas 256 Ko", size <= 256 * 1024 + 4096, String(size));
check("plantages.log garde le plus récent", g.details().includes("après un gros journal"));
check("après la coupe, plantages.log commence par un plantage entier", fs.readFileSync(path.join(dataDir, "plantages.log"), "utf8").startsWith("===== "));

// --- Masquage du rapport ---
const opts = { userName: "Prenom", homeDir: "C:\\Users\\Prenom" };
const secrets = [
  ["Authorization: Bearer abcdefghij0123456789", "abcdefghij0123456789"],
  ["GET /callback?code=SECRETCODE123&state=xyz", "SECRETCODE123"],
  ['{"clientSecret": "s3cr3tVALUEvalue"}', "s3cr3tVALUEvalue"],
  ['"password":"motdepasse-obs"', "motdepasse-obs"],
  ["apiKey=cle-tipeee-1234", "cle-tipeee-1234"],
  ["oauth:abcdefghijklmnopqrstuvwxyz0123", "abcdefghijklmnopqrstuvwxyz0123"],
  ["jeton reçu : x7k2m9p4q8r1s5t3u6v0w2y4z8a1b3", "x7k2m9p4q8r1s5t3u6v0w2y4z8a1b3"],
  ["contact : streamer@exemple.fr", "streamer@exemple.fr"],
  ["Erreur dans C:\\Users\\Prenom\\Hark\\server\\server.js", "Prenom"],
  ["Erreur dans D:/Jeux/Prenom/Hark/server.js", "Prenom"],
];
for (const [line, secret] of secrets) {
  const out = redact(line, opts);
  check(`masqué : ${line.slice(0, 34)}…`, !out.includes(secret), out);
}
const keep = "[12:00:01] [objectifs] Plugin désinstallé : Objectifs (réglages et données gardés).";
check("une ligne ordinaire du journal reste lisible", redact(keep, opts) === keep, redact(keep, opts));

const report = buildReport({
  problem: "La page est devenue inaccessible.", version: "0.6.1", launcher: "bat", port: 3000,
  obs: { state: "connected", version: { obs: "31.0.2", websocket: "5.5.4" } },
  twitch: { connected: true, eventSub: "connecté" },
  plugins: [{ id: "chat", version: "1.2.0", status: "active" }, { id: "objectifs", version: "1.0.0", status: "disabled" }, { id: "raids", status: "error" }],
  crashes: g.details(), log: "[12:00] Bearer abcdefghij0123456789\n[12:01] ok", previousLog: "[11:59] avant",
}, opts);
check("rapport : versions, système, OBS", report.includes("Hark! 0.6.1 (lanceur : bat, port 3000)") && report.includes("OBS : 31.0.2") && /Système : /.test(report));
check("rapport : outils actifs seulement, avec leur état", report.includes("chat 1.2.0") && report.includes("raids [error]") && !report.includes("objectifs 1.0.0"));
check("rapport : description, plantages et journaux", report.includes("inaccessible") && report.includes("Derniers plantages") && report.includes("[11:59] avant"));
check("rapport : rien de secret", !report.includes("abcdefghij0123456789"));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} réussi(s), ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
