// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Fichiers du cœur : lecture et écriture des .json, liste des fichiers d'un dossier.

const fs = require("fs");
const path = require("path");

// Fichier absent ou abîmé : valeur par défaut.
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

// Écrit à côté puis renomme : une coupure au mauvais moment ne laisse jamais un fichier à moitié écrit.
function writeJson(file, value) {
  fs.writeFileSync(file + ".tmp", JSON.stringify(value, null, 2));
  fs.renameSync(file + ".tmp", file);
}

// Tous les fichiers d'un dossier (chemins avec « / »), toujours dans le même ordre.
function listFiles(dir, sub = "") {
  return fs.readdirSync(path.join(dir, sub), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) => {
      const rel = sub ? sub + "/" + e.name : e.name;
      return e.isDirectory() ? listFiles(dir, rel) : e.isFile() ? [rel] : [];
    });
}

module.exports = { readJson, writeJson, listFiles };
