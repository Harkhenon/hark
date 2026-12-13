// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plantages du serveur : chaque erreur fatale est écrite dans plantages.log (avec la fin du journal qui la précède),
// puis le lanceur (script OBS, Lancer Hark.bat, lancer-hark.sh) relance Hark! grâce au fichier « plantage » posé à
// côté de server.js. Trois plantages en 5 minutes : plus de relance, pour ne pas tourner en boucle.
// Au lancement suivant, l'accueil affiche un avis (une fois), avec de quoi signaler le problème.

const fs = require("fs");
const path = require("path");

const MARKER = "plantage"; // à côté de server.js : le lanceur doit relancer le serveur
const HISTORY = "plantages.json"; // derniers plantages (dossier de données)
const LOG = "plantages.log"; // détail de chaque plantage (dossier de données)
const MAX_LOG = 256 * 1024; // plantages.log ne garde que la fin au-delà
const WINDOW = 5 * 60 * 1000;
const MAX_RESTARTS = 3; // plantages tolérés dans la fenêtre : au troisième, plus de relance
const NOTICE_FOR = 30 * 60 * 1000; // l'avis de l'accueil n'apparaît que pour un plantage récent

function createCrashGuard({ dataDir, serverDir, version, launcher = "", logFile, now = () => Date.now() }) {
  const historyFile = path.join(dataDir, HISTORY);
  const logPath = path.join(dataDir, LOG);
  const readHistory = () => {
    try {
      const h = JSON.parse(fs.readFileSync(historyFile, "utf8"));
      return Array.isArray(h.crashes) ? h : { crashes: [] };
    } catch { return { crashes: [] }; }
  };
  const writeHistory = (h) => {
    try { fs.writeFileSync(historyFile, JSON.stringify(h, null, 2)); } catch { /* disque plein : tant pis */ }
  };

  // Erreur fatale : tout est synchrone, le processus s'arrête juste après. Renvoie true si Hark! va être relancé.
  function record(err) {
    const at = now();
    const message = String((err && err.message) || err || "Erreur inconnue").slice(0, 300);
    const stack = String((err && err.stack) || message);
    const h = readHistory();
    const recent = h.crashes.filter((c) => at - c.at < WINDOW);
    // Une mise à jour pas encore validée : le lanceur remet l'ancienne version, c'est lui qui relance.
    const updating = fs.existsSync(path.join(serverDir, "maj-a-verifier"));
    const restart = !!launcher && !updating && recent.length + 1 < MAX_RESTARTS;
    h.crashes = [...h.crashes, { at, version, message, restarted: restart, stopped: !!launcher && !updating && !restart }].slice(-10);
    h.seen = false;
    writeHistory(h);

    let tail = "";
    try { tail = fs.readFileSync(logFile, "utf8").split(/\r?\n/).filter(Boolean).slice(-40).join("\n"); } catch { /* pas de journal */ }
    const entry = `===== ${new Date(at).toISOString()} · Hark! ${version}${restart ? " · relancé" : ""}\n${stack}\n----- fin du journal\n${tail}\n\n`;
    try {
      let previous = "";
      try { previous = fs.readFileSync(logPath, "utf8"); } catch { /* premier plantage */ }
      const all = previous + entry;
      // Trop long : on garde la fin, à partir du début d'un plantage (pas un morceau coupé).
      let kept = all;
      if (all.length > MAX_LOG) {
        kept = all.slice(-MAX_LOG);
        const cut = kept.indexOf("\n===== ");
        kept = cut >= 0 ? kept.slice(cut + 1) : entry;
      }
      fs.writeFileSync(logPath, kept);
    } catch { /* rien */ }

    if (restart) {
      try { fs.writeFileSync(path.join(serverDir, MARKER), JSON.stringify({ at, message })); } catch { /* le lanceur ne relancera pas */ }
    }
    return restart;
  }

  // Au démarrage : le lanceur a déjà retiré le fichier « plantage », on fait le ménage au cas où.
  function start() {
    try { fs.rmSync(path.join(serverDir, MARKER), { force: true }); } catch { /* rien */ }
  }

  // Avis de l'accueil : dernier plantage, s'il est récent et pas encore vu.
  function notice() {
    const h = readHistory();
    const last = h.crashes[h.crashes.length - 1];
    if (!last || h.seen || now() - last.at > NOTICE_FOR) return null;
    return { at: last.at, version: last.version, message: last.message, restarted: !!last.restarted, stopped: !!last.stopped };
  }

  function dismiss() {
    const h = readHistory();
    if (!h.crashes.length || h.seen) return;
    h.seen = true;
    writeHistory(h);
  }

  // Pour le signalement : les derniers plantages en entier (pile de l'erreur et journal qui précède).
  function details(count = 2) {
    let all = "";
    try { all = fs.readFileSync(logPath, "utf8"); } catch { return ""; }
    return all.split(/^(?====== )/m).filter((e) => e.startsWith("===== ")).slice(-count).join("").trim();
  }

  return { record, start, notice, dismiss, details };
}

module.exports = { createCrashGuard, MARKER };
