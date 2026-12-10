#!/usr/bin/env node
// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Signe les archives d'une version (lancé par GitHub Actions avant la publication) :
//
//   HARK_SIGNING_KEY=<clé privée base64> node tools/sign.js dist
//
// Écrit dist/SHA256SUMS (empreinte de chaque archive Hark-*) et dist/SHA256SUMS.sig (signature Ed25519, base64),
// puis vérifie la signature avec les clés publiques de server/core/update-key.js : une clé privée qui ne
// correspond à aucune d'elles arrête la publication (sinon les Hark! installés refuseraient la mise à jour).

"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { verify, sha256 } = require("../server/core/signature");

const dir = path.resolve(process.argv[2] || "dist");
const key = (process.env.HARK_SIGNING_KEY || "").trim();
if (!key) {
  // Tant qu'aucune clé publique n'est dans Hark!, la mise à jour en un clic est désactivée : on publie sans signature.
  if (!require("../server/core/update-key").length) {
    console.log("[sign] Pas encore de clé de signature : archives publiées sans signature (mise à jour manuelle seulement).");
    process.exit(0);
  }
  console.error("[sign] Clé privée absente (secret HARK_SIGNING_KEY) alors que Hark! attend des versions signées.");
  process.exit(1);
}
const files = fs.readdirSync(dir).filter((f) => /^Hark-.+\.(zip|tar\.gz)$/.test(f)).sort();
if (!files.length) {
  console.error("[sign] Aucune archive Hark-* dans " + dir);
  process.exit(1);
}

const sums = files.map((f) => `${sha256(fs.readFileSync(path.join(dir, f)))}  ${f}`).join("\n") + "\n";
const privateKey = crypto.createPrivateKey({ key: Buffer.from(key, "base64"), format: "der", type: "pkcs8" });
const sig = crypto.sign(null, Buffer.from(sums, "utf8"), privateKey).toString("base64");

// Clés acceptées : celles de update-key.js, plus HARK_UPDATE_TEST_KEY pour les tests (jamais en publication).
const keys = [...require("../server/core/update-key"), ...(process.env.HARK_UPDATE_TEST_KEY ? [process.env.HARK_UPDATE_TEST_KEY] : [])];
if (!verify(sums, sig, keys)) {
  console.error("[sign] Cette clé privée ne correspond à aucune clé publique de server/core/update-key.js.");
  process.exit(1);
}
fs.writeFileSync(path.join(dir, "SHA256SUMS"), sums);
fs.writeFileSync(path.join(dir, "SHA256SUMS.sig"), sig + "\n");
console.log(`[sign] ${files.length} archives signées :\n${sums}`);
