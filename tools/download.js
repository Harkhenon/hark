// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Téléchargements de la fabrication des archives (tools/build.js). Une panne passagère (réseau coupé, serveur
// indisponible) est réessayée ; un fichier introuvable ou refusé arrête tout de suite. L'empreinte est vérifiée par l'appelant.
const fs = require("fs");
const path = require("path");

const WAITS = [2000, 5000, 15000]; // attente avant chaque nouvel essai : quatre essais en tout
const TIMEOUT = 3 * 60 * 1000;     // par essai, fichier complet
const passing = (status) => status === 408 || status === 429 || status >= 500;

async function download(url, file, { log = console.log, waits = WAITS, timeout = TIMEOUT } = {}) {
  if (fs.existsSync(file)) return;
  log("Téléchargement", url);
  let data;
  for (let i = 0; !data; i++) {
    let error, retry = true;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
      if (res.ok) data = Buffer.from(await res.arrayBuffer());
      else { error = String(res.status); retry = passing(res.status); await res.body?.cancel(); }
    } catch (err) { error = [err.message, err.cause?.code].filter(Boolean).join(", "); }
    if (data) break;
    if (!retry || i >= waits.length) throw new Error(`Téléchargement impossible (${error}) : ${url}`);
    log(`Raté (${error}), nouvel essai dans ${waits[i] / 1000} s.`);
    await new Promise((r) => setTimeout(r, waits[i]));
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".part", data);
  fs.renameSync(file + ".part", file);
}

module.exports = { download };
