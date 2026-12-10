// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Signature des versions publiées (Ed25519).
// Chaque Release contient SHA256SUMS (empreinte de chaque archive) et SHA256SUMS.sig (signature de ce fichier,
// en base64), faite par GitHub Actions avec la clé privée de Harkhenon (tools/sign.js). Hark! connaît la clé
// publique (core/update-key.js) et refuse toute archive dont l'empreinte n'est pas dans un SHA256SUMS bien signé.

const crypto = require("crypto");

// Clé publique Ed25519 brute (32 octets) -> clé utilisable par crypto.verify (format SPKI).
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
function publicKeyFromRaw(raw) {
  if (raw.length !== 32) throw new Error("Clé publique Ed25519 invalide");
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: "der", type: "spki" });
}

// Vrai si la signature (base64) du texte correspond à l'une des clés publiques (base64).
function verify(text, signatureB64, publicKeysB64) {
  const sig = Buffer.from(String(signatureB64 || "").trim(), "base64");
  if (sig.length !== 64) return false;
  const data = Buffer.from(text, "utf8");
  for (const k of publicKeysB64) {
    try {
      if (crypto.verify(null, data, publicKeyFromRaw(Buffer.from(k, "base64")), sig)) return true;
    } catch { /* clé illisible : on essaie la suivante */ }
  }
  return false;
}

// « empreinte  nom » par ligne -> Map nom -> empreinte (hexadécimal, minuscules).
function parseSums(text) {
  const sums = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^([0-9a-f]{64}) [ *]?(\S+)$/.exec(line.trim());
    if (m) sums.set(m[2], m[1]);
  }
  return sums;
}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

module.exports = { verify, parseSums, sha256, publicKeyFromRaw };
