// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Sauvegarde automatique : une par jour au plus, dans « sauvegardes/auto/ », les sept dernières gardées.
// Même contenu et mêmes exclusions qu'une sauvegarde faite à la main (core/backup.js). Rien n'est écrit si les réglages
// n'ont pas changé, ni si un fichier est abîmé : une mauvaise copie ne chasse jamais les bonnes.
// Seuls les fichiers « hark-auto-AAAA-MM-JJ.json » de ce dossier sont lus ou effacés.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { createBackup, checkBackup } = require("./backup");
const { readJson, writeJson } = require("./files");

const KEEP = 7;
const NAME_RE = /^hark-auto-\d{4}-\d{2}-\d{2}\.json$/;
const FIRST = 20 * 1000;       // après le démarrage, une fois les outils lancés
const EVERY = 60 * 60 * 1000;  // Hark! peut rester ouvert plusieurs jours

function createAutoBackup({ dataDir, version, log, now = () => new Date() }) {
  const dir = path.join(dataDir, "sauvegardes", "auto");
  const settingsFile = path.join(dataDir, "sauvegardes-auto.json");
  const saved = readJson(settingsFile, {}) || {};
  const settings = { enabled: saved.enabled !== false, hash: typeof saved.hash === "string" ? saved.hash : "" };
  let checkedDay = "", error = "", first = null, timer = null;

  const today = () => {
    const d = now(), two = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  };

  // De la plus récente à la plus ancienne.
  function list() {
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => NAME_RE.test(n)).sort().reverse(); } catch {}
    return names.flatMap((name) => {
      try { return [{ name, date: name.slice(10, 20), size: fs.statSync(path.join(dir, name)).size }]; } catch { return []; }
    });
  }

  function run() {
    const day = today();
    if (!settings.enabled || checkedDay === day) return;
    try {
      const target = path.join(dir, `hark-auto-${day}.json`);
      if (!fs.existsSync(target)) {
        const backup = createBackup(dataDir, version);
        if (!Object.keys(backup.files).length) return; // premier lancement : rien à garder
        const hash = crypto.createHash("sha256").update(JSON.stringify(backup.files)).digest("hex");
        if (hash !== settings.hash || !list().length) {
          checkBackup(backup);
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(target + ".tmp", JSON.stringify(backup));
          fs.renameSync(target + ".tmp", target);
          settings.hash = hash;
          writeJson(settingsFile, settings);
          log("Sauvegarde automatique des réglages faite.");
          // Seulement après une copie vérifiée : un fichier du jour abîmé ne fait jamais partir une bonne copie.
          for (const old of list().slice(KEEP)) fs.unlinkSync(path.join(dir, old.name));
        }
      }
      checkedDay = day;
      error = "";
    } catch (err) {
      if (err.message !== error) log("Sauvegarde automatique impossible :", err.message);
      error = err.message; // nouvel essai dans une heure
    }
  }

  return {
    run,
    state: () => ({ enabled: settings.enabled, error, list: list() }),
    setEnabled(on) {
      settings.enabled = !!on;
      writeJson(settingsFile, settings);
      error = "";
      checkedDay = "";
      run();
    },
    read(name) {
      if (typeof name !== "string" || !NAME_RE.test(name)) throw new Error("Sauvegarde inconnue.");
      let text;
      try { text = fs.readFileSync(path.join(dir, name), "utf8"); } catch { throw new Error("Cette sauvegarde n'existe plus."); }
      return JSON.parse(text);
    },
    start() {
      first = setTimeout(run, FIRST);
      timer = setInterval(run, EVERY);
      first.unref?.();
      timer.unref?.();
    },
    stop() { clearTimeout(first); clearInterval(timer); },
  };
}

module.exports = { createAutoBackup };
