// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Lecture minimale des archives .tar.gz (sans dépendance), pour les mises à jour de Hark! sous macOS et Linux.
// Formats acceptés : tar « ustar » / GNU / pax (noms longs compris), fichiers et dossiers seulement.
// Liens, périphériques et chemins dangereux (absolus, « .. ») sont refusés ; la taille totale est limitée.
// Renvoie [{ name, data, mode }] comme core/zip.js (mode : droits Unix, pour garder Deno exécutable).

const zlib = require("zlib");

function readTarGz(buf, limits) {
  const tar = zlib.gunzipSync(buf, { maxOutputLength: limits.totalSize + 64 * 1024 * 1024 });
  const entries = [];
  let total = 0;
  let longName = null; // nom long à appliquer à l'entrée suivante (GNU « L » ou pax « path »)
  let p = 0;

  const str = (a, b) => tar.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
  const num = (a, b) => {
    const t = str(a, b).trim();
    if (t && !/^[0-7]+$/.test(t)) throw new Error("Archive .tar.gz abîmée.");
    return t ? parseInt(t, 8) : 0;
  };

  while (p + 512 <= tar.length) {
    if (tar.subarray(p, p + 512).every((b) => b === 0)) break; // fin de l'archive
    // Somme de contrôle : en-tête avec le champ « chksum » compté comme des espaces.
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : tar[p + i];
    if (sum !== num(p + 148, p + 156)) throw new Error("Archive .tar.gz abîmée (somme de contrôle).");

    const size = num(p + 124, p + 136);
    const type = String.fromCharCode(tar[p + 156] || 48);
    const prefix = str(p + 345, p + 500);
    let name = longName || (prefix ? prefix + "/" : "") + str(p, p + 100);
    longName = null;
    const mode = num(p + 100, p + 108);
    const start = p + 512;
    if (start + size > tar.length) throw new Error("Archive .tar.gz abîmée (fichier tronqué).");
    const data = tar.subarray(start, start + size);
    p = start + Math.ceil(size / 512) * 512;

    if (type === "L") { longName = data.toString("utf8").replace(/\0.*$/s, ""); continue; }
    if (type === "x") {
      const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString("utf8"));
      if (m) longName = m[1];
      continue;
    }
    if (type === "g") continue; // en-tête pax global : sans effet ici
    name = name.replace(/\\/g, "/").replace(/^\.\//, "");
    if (type === "5") continue; // dossier
    if (type !== "0" && type !== "7") throw new Error("Type d'entrée refusé dans l'archive (lien ou fichier spécial) : " + name);
    const parts = name.split("/");
    if (name.startsWith("/") || /^[a-zA-Z]:/.test(name) || parts.includes("..") || parts.includes("")) {
      throw new Error("Chemin refusé dans l'archive : " + name);
    }
    if (entries.length >= limits.files) throw new Error("Archive trop volumineuse (trop de fichiers).");
    total += size;
    if (total > limits.totalSize) throw new Error(`Archive trop volumineuse (${Math.round(limits.totalSize / 1048576)} Mo max une fois décompressée).`);
    entries.push({ name, data: Buffer.from(data), mode });
  }
  return entries;
}

module.exports = { readTarGz };
