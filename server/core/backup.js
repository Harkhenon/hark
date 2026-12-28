// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Sauvegarde et restauration des réglages, dans un seul fichier .json (fichiers en base64).
// Contenu : réglages de Hark! (apparence, style du chat, pseudos exclus, OBS sans mot de passe, état des plugins) et dossier de
// données de chaque plugin (réglages, commandes, compteurs, images et sons choisis…).
// Jamais : les connexions Twitch (tokens.json, bot.json), config.json, le mot de passe d'OBS, le journal, ni les
// secrets des plugins (fichiers « *.secret.json » de leur dossier de données : clés API…).
// Les plugins installés à la main et les thèmes ne sont pas dedans : il faut les réinstaller.

const fs = require("fs");
const path = require("path");

const { mergeHistory, isIntact, FILE: LIVES_FILE } = require("./live-history");

const { FILE: EXCLUDED_FILE } = require("./excluded");
const { CHOICES: GAME_CHOICES } = require("./game");

const FORMAT = "hark-sauvegarde";
const ROOT_FILES = ["appearance.json", "chat-style.json", "obs.json", "plugins.json", "migrations.json", "updates.json", "scenes-hark.json", "scenes-hark-auto.json", "home-layout.json", GAME_CHOICES, EXCLUDED_FILE, LIVES_FILE];
const MAX_TOTAL = 150 * 1024 * 1024; // 150 Mo de fichiers
const MAX_FILES = 5000;
const SEGMENT_RE = /^[\w.\- ()]{1,120}$/; // morceau de chemin sûr (pas de « .. », pas de séparateur)

// Chemin relatif autorisé ? (à l'export comme à la restauration)
function allowed(rel) {
  const parts = rel.split("/");
  // Windows supprime les points et espaces finaux de chaque segment : les refuser évite
  // que « config.secret.json. » (point final) soit normalisé en « config.secret.json »,
  // contournant l'exclusion des secrets ci-dessous.
  if (parts.some((p) => !SEGMENT_RE.test(p) || p === "." || p === ".." || /[.\s]$/.test(p))) return false;
  if (parts.length === 1) return ROOT_FILES.includes(parts[0]);
  const last = parts[parts.length - 1];
  return parts[0] === "plugins" && parts.length >= 3 && !last.endsWith(".tmp") && !/\.secret\.json$/i.test(last);
}

function walk(dir, base, out) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const rel = base ? base + "/" + e.name : e.name;
    if (e.isDirectory()) walk(path.join(dir, e.name), rel, out);
    else if (e.isFile()) out.push(rel);
  }
}

function createBackup(dataDir, version) {
  const rels = ROOT_FILES.filter((f) => fs.existsSync(path.join(dataDir, f)));
  walk(path.join(dataDir, "plugins"), "plugins", rels);
  const files = {};
  let total = 0, count = 0;
  for (const rel of rels) {
    if (!allowed(rel)) continue;
    let buf = fs.readFileSync(path.join(dataDir, ...rel.split("/")));
    if (rel === "obs.json") { // sans le mot de passe d'OBS
      try { const o = JSON.parse(buf.toString("utf8")); delete o.password; buf = Buffer.from(JSON.stringify(o, null, 2)); } catch { continue; }
    }
    total += buf.length;
    if (++count > MAX_FILES || total > MAX_TOTAL) throw new Error("Données trop volumineuses pour une sauvegarde (150 Mo au plus) : retire des médias inutilisés.");
    files[rel] = buf.toString("base64");
  }
  return { format: FORMAT, version, createdAt: new Date().toISOString(), files };
}

// Vérifie une sauvegarde reçue. Renvoie la liste des fichiers, ou lance une erreur lisible.
function checkBackup(obj) {
  if (!obj || obj.format !== FORMAT || !obj.files || typeof obj.files !== "object") throw new Error("Ce fichier n'est pas une sauvegarde de Hark!.");
  const out = [];
  let total = 0;
  for (const [rel, b64] of Object.entries(obj.files)) {
    if (typeof b64 !== "string" || !allowed(rel)) throw new Error("Fichier refusé dans la sauvegarde : " + rel);
    const buf = Buffer.from(b64, "base64");
    total += buf.length;
    if (out.length >= MAX_FILES || total > MAX_TOTAL) throw new Error("Sauvegarde trop volumineuse.");
    if (rel.endsWith(".json")) { try { JSON.parse(buf.toString("utf8")); } catch { throw new Error("Fichier abîmé dans la sauvegarde : " + rel); } }
    out.push([rel, buf]);
  }
  if (!out.length) throw new Error("La sauvegarde est vide.");
  return out;
}

// Restaure : sauvegarde automatique de l'état actuel d'abord (dans « sauvegardes/ »), puis écriture des fichiers.
// Les fichiers absents de la sauvegarde ne sont pas effacés. Le mot de passe d'OBS actuel est gardé.
function restoreBackup(dataDir, obj, version) {
  const files = checkBackup(obj);
  const dir = path.join(dataDir, "sauvegardes");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const before = path.join(dir, "avant-restauration-" + stamp + ".json");
  fs.writeFileSync(before, JSON.stringify(createBackup(dataDir, version)));
  let warning = "";
  for (const [rel, buf] of files) {
    const target = path.join(dataDir, ...rel.split("/"));
    if (!path.resolve(target).startsWith(path.resolve(dataDir) + path.sep)) continue;
    let data = buf;
    if (rel === "obs.json") {
      try {
        const current = JSON.parse(fs.readFileSync(target, "utf8"));
        const incoming = JSON.parse(buf.toString("utf8"));
        if (current.password && !incoming.password) incoming.password = current.password;
        data = Buffer.from(JSON.stringify(incoming, null, 2));
      } catch {}
    }
    if (rel === LIVES_FILE) { // les lives d'aujourd'hui restent, ceux de la sauvegarde s'y ajoutent
      let current = "";
      try { current = fs.readFileSync(target, "utf8"); } catch {}
      if (!isIntact(buf.toString("utf8"))) warning = "L'historique des lives de cette sauvegarde est abîmé ou vient d'une autre version de Hark! : ce qui n'a pas pu être lu n'a pas été restauré. Garde ce fichier de sauvegarde.";
      if (current && !isIntact(current)) warning = [warning, "Une partie de ton historique actuel n'a pas pu être relue : elle reste dans la copie de tes anciens réglages."].filter(Boolean).join(" ");
      data = Buffer.from(mergeHistory(current, buf.toString("utf8")));
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target + ".tmp", data);
    fs.renameSync(target + ".tmp", target);
  }
  return { restored: files.length, before: path.relative(dataDir, before), warning };
}

module.exports = { createBackup, restoreBackup, checkBackup };
