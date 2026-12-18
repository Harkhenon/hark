// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Journal du serveur (server.log), écrit aussi dans la console. Utile quand Hark! est lancé par OBS, sans fenêtre.
//
// - À chaque lancement, le journal d'avant devient server-precedent.log (pour le signalement d'un problème après un
//   plantage). Les lignes écrites avant le démarrage du serveur web attendent en mémoire : si le port est déjà pris
//   (Hark! déjà lancé), le journal de l'autre Hark! n'est pas touché. Plantage avant le démarrage : flush() ajoute ces
//   lignes à la fin du journal, sans rien renommer ni effacer, pour que le plantage reste compréhensible.
// - Rotation : au-delà de maxSize, server.log devient server.1.log (l'ancien server.1.log devient server.2.log…),
//   et seuls `keep` morceaux sont gardés. Le journal ne dépasse donc jamais (keep + 2) × maxSize sur le disque.
// - limiter() : nombre de lignes par minute pour une source bavarde (un plugin), avec une ligne de résumé.

const fs = require("fs");
const path = require("path");

const MAX_SIZE = 5 * 1024 * 1024;
const KEEP = 2;
const MAX_WAITING = 500; // lignes gardées en mémoire avant le démarrage

function createLog({ file, previousFile, maxSize = MAX_SIZE, keep = KEEP, toConsole = true, now = () => new Date() }) {
  const dir = path.dirname(file);
  const ext = path.extname(file);
  const base = path.basename(file, ext);
  const piece = (n) => path.join(dir, `${base}.${n}${ext}`); // server.1.log, server.2.log…
  let started = false;
  let size = 0;
  let waiting = [];

  function write(line) {
    const text = line + "\n";
    try {
      fs.appendFileSync(file, text);
      size += Buffer.byteLength(text);
      if (size > maxSize) rotate();
    } catch { /* disque plein, dossier en lecture seule : la console suffit */ }
  }

  function rotate() {
    try {
      fs.rmSync(piece(keep), { force: true });
      for (let n = keep - 1; n >= 1; n--) if (fs.existsSync(piece(n))) fs.renameSync(piece(n), piece(n + 1));
      fs.renameSync(file, piece(1));
    } catch { /* fichier ouvert ailleurs (Windows) : on retente au prochain dépassement */ }
    try { size = fs.statSync(file).size; } catch { size = 0; }
  }

  function log(...args) {
    const line = `[${now().toLocaleTimeString("fr-FR")}] ` +
      args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
    if (toConsole) console.log(line);
    if (started) write(line);
    else if (waiting.length < MAX_WAITING) waiting.push(line);
  }

  // Serveur web démarré : nouveau journal, celui d'avant gardé, morceaux du lancement précédent effacés.
  function start() {
    if (started) return;
    try { fs.renameSync(file, previousFile); } catch { /* premier lancement */ }
    for (let n = 1; n <= keep + 5; n++) fs.rmSync(piece(n), { force: true });
    try { fs.writeFileSync(file, ""); } catch {}
    size = 0;
    started = true;
    const lines = waiting;
    waiting = [];
    for (const line of lines) write(line);
  }

  // Plantage avant start() : les lignes en attente sont ajoutées au journal existant, sous une ligne de séparation.
  function flush() {
    if (started || !waiting.length) return;
    const lines = waiting;
    waiting = [];
    write("----- lancement interrompu avant le démarrage du serveur web");
    for (const line of lines) write(line);
  }

  return { log, start, flush, files: () => [file, ...Array.from({ length: keep }, (_, i) => piece(i + 1))] };
}

// Au plus `perMinute` lignes par minute ; au-delà, les lignes sont ignorées, et une seule ligne le dit à la fin de la
// minute (onDropped(nombre)). allow() renvoie true si la ligne peut être écrite.
function limiter({ perMinute = 120, onDropped = () => {}, windowMs = 60000, now = () => Date.now() } = {}) {
  let windowStart = -Infinity, count = 0, dropped = 0;
  return function allow() {
    const t = now();
    if (t - windowStart >= windowMs) { windowStart = t; count = 0; }
    if (count < perMinute) { count++; return true; }
    if (!dropped) {
      const timer = setTimeout(() => { const n = dropped; dropped = 0; onDropped(n); }, Math.max(0, windowStart + windowMs - t));
      timer.unref?.();
    }
    dropped++;
    return false;
  };
}

module.exports = { createLog, limiter };
