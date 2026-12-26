// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests des téléchargements de la fabrication, face à un petit serveur local. Aucune requête ne sort de l'ordinateur.
//   node tools/test-download.js
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { download } = require("./download");
const { check, finish, interrupted } = require("./test-lib");

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hark-download-"));
  let plan = [], hits = 0;
  // Chaque requête suit la prochaine étape : un statut, "coupe" (connexion fermée), "moitie" (fichier interrompu), "muet".
  const server = http.createServer((req, res) => {
    hits++;
    const step = plan.shift() ?? 200;
    if (step === "coupe") return req.socket.destroy();
    if (step === "muet") return;
    if (step === "moitie") { res.writeHead(200, { "Content-Length": 100 }); res.write("debut"); return void setTimeout(() => req.socket.destroy(), 20); }
    res.writeHead(step).end(step === 200 ? "contenu" : "erreur");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/fichier`;
  let n = 0;
  async function go(steps) {
    plan = steps; hits = 0;
    const file = path.join(dir, "sous-dossier", String(++n)), lines = [];
    let error = null;
    try { await download(url, file, { log: (...a) => lines.push(a.join(" ")), waits: [5, 5, 5], timeout: 300 }); } catch (err) { error = err.message; }
    return { error, hits, lines, file, text: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null, part: fs.existsSync(file + ".part") };
  }

  let r = await go([]);
  check("téléchargement normal : une seule demande", !r.error && r.hits === 1 && r.text === "contenu" && !r.part, JSON.stringify(r));
  await download(url, r.file, { log() {} });
  check("fichier déjà là : rien n'est redemandé", hits === 1);
  r = await go([503, "coupe"]);
  check("serveur indisponible puis connexion coupée : réessayé, et dit", !r.error && r.hits === 3 && r.text === "contenu" && r.lines.filter((l) => /nouvel essai/.test(l)).length === 2, JSON.stringify(r));
  r = await go(["moitie", "muet"]);
  check("fichier interrompu ou serveur muet : réessayé, jamais gardé à moitié", !r.error && r.hits === 3 && r.text === "contenu", JSON.stringify(r));
  r = await go([404]);
  check("fichier introuvable : arrêt immédiat", /\(404\)/.test(r.error) && r.hits === 1 && r.text === null, JSON.stringify(r));
  r = await go([503, 503, 503, 503, 200]);
  check("panne qui dure : arrêt après quatre essais, aucun fichier", /\(503\)/.test(r.error) && r.hits === 4 && r.text === null && !r.part, JSON.stringify(r));

  server.closeAllConnections();
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
  finish();
})().catch(interrupted);
