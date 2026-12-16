// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Installation d'un plugin (.zip, ou plugin officiel livré avec Hark!) en deux temps : préparation dans un dossier à
// part, avec ses autorisations à afficher, puis confirmation par l'utilisateur.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { readZip } = require("./zip");
const { validateManifest } = require("./plugin-manifest");

const EXPIRES = 15 * 60 * 1000; // préparation oubliée : effacée au bout d'un quart d'heure

// isInstalled(id) ; summary(p) : résumé pour l'accueil ; install(manifest, dossier, update) : met le plugin en place.
function createInstaller({ pluginsDir, readJson, official, isInstalled, summary, install }) {
  const pending = new Map(); // jeton -> { manifest, tmpDir, update }

  // Étape 1 de l'installation : le .zip est extrait à part et ses autorisations sont renvoyées
  // pour être affichées. Rien n'est installé tant que l'utilisateur n'a pas confirmé.
  function prepare(buf) {
    return prepareEntries(readZip(buf));
  }

  // Plugin officiel livré avec Hark! : même parcours qu'un .zip (autorisations affichées, puis confirmation).
  const prepareBundled = (id) => prepareEntries(official.entriesOf(id));

  function prepareEntries(entries) {
    // plugin.json à la racine, ou dans un unique dossier principal.
    let prefix = "";
    if (!entries.some((e) => e.name === "plugin.json")) {
      const tops = new Set(entries.map((e) => e.name.split("/")[0]));
      if (tops.size === 1 && entries.some((e) => e.name === [...tops][0] + "/plugin.json")) prefix = [...tops][0] + "/";
      else throw new Error("plugin.json introuvable dans l'archive");
    }
    const token = crypto.randomBytes(12).toString("hex");
    const tmpDir = path.join(pluginsDir, ".install-" + token);
    try {
      for (const e of entries) {
        if (!e.name.startsWith(prefix)) continue;
        const file = path.resolve(tmpDir, e.name.slice(prefix.length));
        if (!file.startsWith(tmpDir + path.sep)) throw new Error("Chemin refusé : " + e.name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, e.data);
      }
      const raw = readJson(path.join(tmpDir, "plugin.json"), null);
      const manifest = validateManifest(raw, tmpDir);
      if (manifest.main && !fs.existsSync(path.join(tmpDir, manifest.main))) throw new Error("Fichier introuvable : " + manifest.main);
      const update = isInstalled(manifest.id);
      pending.set(token, { manifest, tmpDir, update });
      setTimeout(() => cancel(token), EXPIRES).unref();
      return { token, update, plugin: summary({ manifest, status: "pending", id: manifest.id }) };
    } catch (err) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      throw err;
    }
  }

  function confirm(token) {
    const inst = pending.get(String(token));
    if (!inst) throw new Error("Installation expirée : renvoie le fichier .zip");
    pending.delete(token);
    return install(inst.manifest, inst.tmpDir, inst.update);
  }

  function cancel(token) {
    const inst = pending.get(String(token));
    if (!inst) return;
    pending.delete(token);
    fs.rmSync(inst.tmpDir, { recursive: true, force: true });
  }

  return { prepare, prepareBundled, confirm, cancel };
}

module.exports = { createInstaller };
