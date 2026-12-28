// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Jeu capturé par OBS : hark.lua note dans le fichier « jeu-capture », à côté de server.js, ce que la source
// « Capture de jeu » a accroché (obs-websocket ne transmet pas cette information). Lancé autrement que par OBS,
// Hark! n'a pas cette information.
// Un jeu est annoncé dès qu'un second relevé le confirme (environ 1 s après OBS). Une capture lâche et reprend souvent
// (Alt+Tab, écran de chargement) : il n'est terminé que s'il ne revient pas. Déjà là quand Hark! démarre (relancé en
// pleine partie : hark.lua efface celui d'un ancien OBS avant de lancer Hark!) : annoncé tout de suite. Aucune erreur d'ici ne doit remonter au serveur.

const fs = require("fs");
const path = require("path");

const FILE = "jeu-capture";
const HEADER = "hark-jeu 1";
const MAX_BYTES = 4096;
const READ_EVERY = 500;
const START_AFTER = 400; // un relevé de confirmation (un peu moins que READ_EVERY : la minuterie n'est pas exacte)
const END_AFTER = 10000; // et absent ce temps-là pour être terminé

const clean = (s) => s.replace(/[\u0000-\u001f\u007f\ufffd]/g, " ").trim().slice(0, 200);

// Contenu du fichier : { exe, title }, ou undefined s'il est incomplet ou inattendu.
function parseGame(text) {
  const lines = String(text).split("\n");
  if (lines[0] !== HEADER || lines[4] !== "fin") return undefined;
  const title = clean(lines[2]);
  const exe = clean(lines[1]) || title; // OBS n'a pas toujours le nom du programme
  return exe ? { exe, title } : undefined;
}

function createGameWatch({ serverDir, enabled, log = () => {}, onChange = () => {}, now = Date.now }) {
  const file = path.join(serverDir, FILE);
  let current = null; // { exe, title, since } ; since : quand hark.lua l'a noté, donc le même si Hark! est relancé
  let seen = { key: "", since: 0 }; // dernier relevé, et depuis quand il ne change plus
  let timer = null;

  // Jeu noté par hark.lua, null s'il n'y en a pas, undefined si on ne peut pas savoir (on attend le relevé suivant).
  function read() {
    let fd;
    try { fd = fs.openSync(file, "r"); } catch (err) { return err.code === "ENOENT" ? null : undefined; }
    try {
      const buf = Buffer.alloc(MAX_BYTES);
      return parseGame(buf.toString("utf8", 0, fs.readSync(fd, buf, 0, MAX_BYTES, 0)));
    } catch { return undefined; } finally { try { fs.closeSync(fd); } catch {} }
  }

  function noted() {
    try { return Math.round(fs.statSync(file).mtimeMs); } catch { return now(); }
  }

  function change(next) {
    if (current) log(`Jeu terminé : ${current.exe}.`);
    current = next;
    if (next) log(`Jeu détecté : ${next.exe}.`);
    onChange(current);
  }

  function tick() {
    try {
      const g = read();
      if (g === undefined) return;
      const key = g ? g.exe.toLowerCase() : "";
      if (key !== seen.key) seen = { key, since: now() };
      const currentKey = current ? current.exe.toLowerCase() : "";
      if (key === currentKey) {
        if (g) current.title = g.title; // certains jeux changent le titre de leur fenêtre
        return;
      }
      if (now() - seen.since >= (g ? START_AFTER : END_AFTER)) change(g ? { ...g, since: noted() } : null);
    } catch (err) {
      try { log("Détection du jeu :", err.message); } catch {}
    }
  }

  return {
    start() {
      if (!enabled || timer) return;
      const already = read();
      if (already) {
        seen = { key: already.exe.toLowerCase(), since: now() };
        try { change({ ...already, since: noted() }); } catch {}
      }
      timer = setInterval(tick, READ_EVERY);
      timer.unref?.();
    },
    stop() { clearInterval(timer); timer = null; },
    tick,
    status: () => ({ available: !!enabled, game: current && { ...current } }),
  };
}

module.exports = { createGameWatch, parseGame, FILE, START_AFTER, END_AFTER };
