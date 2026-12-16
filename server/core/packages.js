// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Ce que les plugins et les thèmes ont en commun : leur fiche (plugin.json, theme.json), leurs copies officielles livrées
// avec Hark!, et leur installation en deux temps (préparée à part et affichée, puis confirmée par l'utilisateur).

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { readZip } = require("./zip");
const { readJson, listFiles } = require("./files");

const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const PREPARED = ".install-"; // dossier d'une installation pas encore confirmée
const EXPIRES = 15 * 60 * 1000; // préparation oubliée : effacée au bout d'un quart d'heure

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Début d'une fiche, nettoyé : identifiant, nom, version, auteur, licence… Lance une erreur lisible.
function readIdentity(raw, file, icon) {
  if (!raw || typeof raw !== "object") throw new Error(file + " illisible");
  const id = str(raw.id, 40);
  if (!ID_RE.test(id)) throw new Error("Identifiant invalide (minuscules, chiffres et tirets, 2 à 40 caractères)");
  const name = str(raw.name, 40);
  if (!name) throw new Error("Nom manquant");
  const licenseUrl = str(raw.licenseUrl, 200);
  return {
    id,
    name,
    version: str(raw.version, 20) || "0.0.0",
    author: str(raw.author, 60),
    license: str(raw.license, 60),
    licenseUrl: /^https?:\/\/[^\s"'<>]+$/i.test(licenseUrl) ? licenseUrl : "",
    description: str(raw.description, 300),
    icon: str(raw.icon, 8) || icon,
  };
}

// kind : { label: "Plugin", file: "plugin.json", dir (dossiers installés), bundledDir (copies officielles),
//          validate(fiche, dossier), isInstalled(id), checkFile?(chemin, nom dans le .zip) (lance une erreur pour refuser un fichier) }
// describe(fiche, dossier) : derniers contrôles, et ce qui est montré avant de confirmer ; install(fiche, dossier, mise à jour ?, ...options).
function createPackages({ label, file: manifestFile, dir, bundledDir, validate, isInstalled, checkFile = () => {}, describe, install }) {
  const pending = new Map(); // jeton -> { manifest, tmpDir, update }
  const readManifest = (from) => validate(readJson(path.join(from, manifestFile), null), from);

  // Restes d'une installation interrompue.
  function clean() {
    for (const f of fs.readdirSync(dir)) {
      if (f.startsWith(PREPARED)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    }
  }

  // --- Copies officielles ---

  // Fiches des copies officielles pas installées (les fiches abîmées sont ignorées).
  function bundled() {
    if (!fs.existsSync(bundledDir)) return [];
    return fs.readdirSync(bundledDir, { withFileTypes: true }).flatMap((e) => {
      if (!e.isDirectory() || isInstalled(e.name)) return [];
      try {
        const m = readManifest(path.join(bundledDir, e.name));
        return m.id === e.name ? [m] : [];
      } catch { return []; }
    });
  }

  // Même parcours qu'un .zip : contenu affiché, puis confirmation.
  function prepareBundled(id) {
    const from = path.join(bundledDir, String(id));
    if (!ID_RE.test(String(id)) || !fs.existsSync(path.join(from, manifestFile))) throw new Error(`${label} introuvable : ${id}`);
    return prepareEntries(listFiles(from).map((name) => ({ name, data: fs.readFileSync(path.join(from, name)) })));
  }

  // --- Installation ---

  // Étape 1 : le .zip est extrait à part et son contenu est renvoyé pour être affiché. Rien n'est installé tant que
  // l'utilisateur n'a pas confirmé.
  const prepare = (buf) => prepareEntries(readZip(buf));

  function prepareEntries(entries) {
    // Fiche à la racine, ou dans un unique dossier principal.
    let prefix = "";
    if (!entries.some((e) => e.name === manifestFile)) {
      const tops = new Set(entries.map((e) => e.name.split("/")[0]));
      prefix = [...tops][0] + "/";
      if (tops.size !== 1 || !entries.some((e) => e.name === prefix + manifestFile)) throw new Error(manifestFile + " introuvable dans l'archive");
    }
    const token = crypto.randomBytes(12).toString("hex");
    const tmpDir = path.join(dir, PREPARED + token);
    try {
      for (const e of entries) {
        if (!e.name.startsWith(prefix)) continue;
        const rel = e.name.slice(prefix.length);
        checkFile(rel, e.name);
        const target = path.resolve(tmpDir, rel);
        if (!target.startsWith(tmpDir + path.sep)) throw new Error("Chemin refusé : " + e.name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, e.data);
      }
      const manifest = readManifest(tmpDir);
      const update = isInstalled(manifest.id);
      const shown = describe(manifest, tmpDir);
      pending.set(token, { manifest, tmpDir, update });
      setTimeout(() => cancel(token), EXPIRES).unref();
      return { token, update, ...shown };
    } catch (err) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      throw err;
    }
  }

  // Étape 2 : install reçoit le dossier préparé et le met en place (voir replace).
  function confirm(token, ...options) {
    const inst = pending.get(String(token));
    if (!inst) throw new Error("Installation expirée : renvoie le fichier .zip");
    pending.delete(token);
    return install(inst.manifest, inst.tmpDir, inst.update, ...options);
  }

  function cancel(token) {
    const inst = pending.get(String(token));
    if (!inst) return;
    pending.delete(token);
    fs.rmSync(inst.tmpDir, { recursive: true, force: true });
  }

  // Remplace le dossier installé par le dossier préparé.
  function replace(id, preparedDir) {
    const target = path.join(dir, id);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(preparedDir, target);
  }

  return { clean, bundled, readManifest, prepare, prepareBundled, confirm, cancel, replace };
}

module.exports = { ID_RE, str, readIdentity, createPackages };
