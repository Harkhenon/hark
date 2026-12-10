// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Lecture minimale des fichiers .zip (sans dépendance) pour installer un plugin.
// Formats acceptés : fichiers « stockés » ou compressés en « deflate » (ce que produisent
// Windows, macOS, 7-Zip…). Les chemins dangereux (absolus, « .. ») et les archives trop
// grosses sont refusés.

const zlib = require("zlib");

const LIMITS = { files: 2000, totalSize: 200 * 1024 * 1024 }; // 200 Mo une fois décompressé

// limits : pour une mise à jour de Hark! (Deno compris), des limites plus larges que pour un plugin.
function readZip(buf, limits = LIMITS) {
  // Fin du répertoire central : signature 0x06054b50, cherchée en partant de la fin.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Ce fichier n'est pas un .zip valide.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count > limits.files) throw new Error("Archive trop volumineuse (trop de fichiers).");

  const entries = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Archive .zip abîmée.");
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const rawName = buf.subarray(p + 46, p + 46 + nameLen);
    // Bit 11 : nom en UTF-8. Sinon, ancien codage DOS : on garde les caractères ASCII.
    const name = (flags & 0x800 ? rawName.toString("utf8") : rawName.toString("latin1")).replace(/\\/g, "/");
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 0x1) throw new Error("Les archives protégées par mot de passe ne sont pas acceptées.");
    if (name.endsWith("/")) continue; // dossier
    const parts = name.split("/");
    if (name.startsWith("/") || /^[a-zA-Z]:/.test(name) || parts.includes("..") || parts.includes("")) {
      throw new Error("Chemin refusé dans l'archive : " + name);
    }
    total += size;
    if (total > limits.totalSize) throw new Error(`Archive trop volumineuse (${Math.round(limits.totalSize / 1048576)} Mo max une fois décompressée).`);

    // En-tête local : sa propre longueur de nom et de champ « extra ».
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error("Archive .zip abîmée.");
    const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    const raw = buf.subarray(start, start + compSize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: size + 1 });
    else throw new Error("Méthode de compression non prise en charge dans l'archive (" + method + ").");
    if (data.length !== size) throw new Error("Archive .zip abîmée (taille incohérente pour " + name + ").");
    entries.push({ name, data });
  }
  return entries;
}

module.exports = { readZip };
