#!/usr/bin/env node
// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Crée la paire de clés qui signe les versions de Hark! (à faire UNE seule fois) :
//
//   node tools/keygen.js <fichier-de-la-cle-privee>
//
// - La clé privée est écrite dans le fichier indiqué, qui doit être HORS du dossier du projet.
//   Mets-la dans le secret GitHub HARK_SIGNING_KEY, puis range le fichier en lieu sûr (clé USB, gestionnaire
//   de mots de passe). Perdue : plus aucune mise à jour ne pourra être vérifiée par les Hark! déjà installés.
// - La clé publique est ajoutée à server/core/update-key.js (à envoyer sur GitHub comme le reste du code).

"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const out = process.argv[2];
if (!out) {
  console.error("Indique où écrire la clé privée, hors du projet. Ex : node tools/keygen.js ~/hark-signature.key");
  process.exit(1);
}
const file = path.resolve(out);
const rel = path.relative(ROOT, file);
if (!rel.startsWith("..") && !path.isAbsolute(rel)) { // autre disque : path.relative renvoie un chemin absolu
  console.error("Refusé : la clé privée ne doit pas être dans le dossier du projet (elle finirait sur GitHub).");
  process.exit(1);
}
if (fs.existsSync(file)) {
  console.error("Refusé : " + file + " existe déjà (pas d'écrasement d'une clé).");
  process.exit(1);
}

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const priv = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
const pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
fs.writeFileSync(file, priv + "\n", { mode: 0o600 });

const keyFile = path.join(ROOT, "server", "core", "update-key.js");
const src = fs.readFileSync(keyFile, "utf8");
if (!src.includes("module.exports = [\n")) throw new Error("Format inattendu de update-key.js");
fs.writeFileSync(keyFile, src.replace("module.exports = [\n", `module.exports = [\n  "${pub}", // ${new Date().toISOString().slice(0, 10)}\n`));

console.log("Clé privée écrite dans : " + file);
console.log("Clé publique ajoutée à server/core/update-key.js : " + pub);
console.log("\nÉtape suivante : gh secret set HARK_SIGNING_KEY < \"" + file + "\"");
