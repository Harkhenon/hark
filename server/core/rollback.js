// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Retour à la version précédente de Hark! après une mise à jour (voir core/updater.js).
//
// Utilisé de deux façons :
// - par le serveur (bouton « Revenir à la version précédente », ou échec pendant l'installation) ;
// - par le lanceur (script OBS, « Lancer Hark ») quand la nouvelle version s'arrête avant d'avoir été validée :
//     deno run -A <Hark>/.version-precedente/rollback.js <Hark>
//   C'est alors la copie gardée par l'ANCIENNE version qui tourne, pas le code de la nouvelle.
//
// Volontairement autonome : uniquement fs et path, aucun autre fichier de Hark!.

const fs = require("fs");
const path = require("path");

const BACKUP_DIR = ".version-precedente";
const MARKERS = {
  verify: "maj-a-verifier", // nouvelle version installée, pas encore validée
  restart: "redemarrer", // le lanceur doit relancer le serveur
  cancelled: "maj-annulee.json", // retour arrière fait : message sur l'accueil
};

// Remplace un fichier ; un exécutable en cours d'utilisation (Windows) est renommé d'abord.
function put(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest + ".maj-tmp");
  try {
    fs.renameSync(dest + ".maj-tmp", dest);
  } catch (err) {
    if (!["EPERM", "EBUSY", "EACCES"].includes(err.code)) throw err;
    fs.rmSync(dest + ".ancien", { force: true });
    fs.renameSync(dest, dest + ".ancien");
    fs.renameSync(dest + ".maj-tmp", dest);
  }
}

function rollback(rootDir, { reason = "", log = console.log } = {}) {
  const serverDir = path.join(rootDir, "server");
  const backup = path.join(rootDir, BACKUP_DIR);
  try {
    const record = JSON.parse(fs.readFileSync(path.join(backup, "restauration.json"), "utf8"));
    const saved = new Set(record.saved || []);
    const inside = (rel) => {
      const p = path.resolve(rootDir, rel);
      const r = path.relative(rootDir, p);
      if (!r || r.startsWith("..") || path.isAbsolute(r)) throw new Error("Chemin refusé : " + rel);
      return p;
    };
    let errors = 0;
    for (const rel of new Set([...(record.written || []), ...(record.deleted || [])])) {
      try {
        if (saved.has(rel)) put(path.join(backup, "fichiers", rel), inside(rel));
        else fs.rmSync(inside(rel), { force: true }); // fichier ajouté par la nouvelle version
      } catch (err) {
        errors++;
        log(`Retour arrière : ${rel} n'a pas pu être remis (${err.message}).`);
      }
    }
    const notice = { from: record.to, to: record.from, at: new Date().toISOString(), reason, errors };
    fs.writeFileSync(path.join(serverDir, MARKERS.cancelled), JSON.stringify(notice));
    log(`Retour à Hark! ${record.from} (depuis ${record.to})` + (reason ? ` : ${reason}` : "") + (errors ? `, ${errors} fichiers en erreur.` : "."));
    if (!errors) fs.rmSync(backup, { recursive: true, force: true });
    return notice;
  } finally {
    // Toujours : sinon le lanceur referait un retour arrière à chaque arrêt.
    fs.rmSync(path.join(serverDir, MARKERS.verify), { force: true });
  }
}

module.exports = { rollback, BACKUP_DIR, MARKERS };

// Lancé par un lanceur : rollback.js <dossier de Hark!>
if (typeof require !== "undefined" && require.main === module && process.argv[2]) {
  const root = path.resolve(process.argv[2]);
  try {
    rollback(root, { reason: "la nouvelle version ne démarrait pas" });
  } catch (err) {
    console.error("Retour arrière impossible :", err.message);
    process.exitCode = 1;
  }
}
