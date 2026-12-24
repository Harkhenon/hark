// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugins officiels : remise à jour des copies installées dans plugins/ d'après leurs copies de référence livrées avec
// Hark! (server/plugins-officiels), et plugins renommés d'une version à l'autre.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { readJson, writeJson, listFiles } = require("./files");
const { ID_RE } = require("./packages");
const { validateManifest, fingerprint } = require("./plugin-manifest");

// Plugins officiels renommés (ancien identifiant -> nouveau). Les anciennes adresses restent valables.
const RENAMED_PLUGINS = { "dernier-follow-sub": "badges-twitch" };
// Réglages à adapter lors d'un renommage (clés devenues communes, etc.).
const RENAMED_SETTINGS = {
  "badges-twitch"(s) {
    if (s.followerLabelPosition && !s.labelPosition) s.labelPosition = s.followerLabelPosition;
    delete s.followerLabelPosition;
    delete s.subscriberLabelPosition;
    return s;
  },
};

// Empreinte d'un dossier (chemins et contenus de tous ses fichiers).
function folderDigest(dir) {
  const h = crypto.createHash("sha256");
  for (const name of listFiles(dir)) {
    h.update(name + "\0").update(crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, name))).digest("hex") + "\0");
  }
  return h.digest("hex");
}

// state : contenu de plugins.json (partagé avec le gestionnaire), enregistré par saveState.
function createOfficialPlugins({ pluginsDir, bundledDir, dataRoot, dataDir, state, saveState, log }) {
  // Une fiche identique à sa copie officielle ? (toujours oui sans copies officielles : dépôt de développement)
  // installedDir : dossier du plugin installé dans plugins/ — comparé en contenu (folderDigest) pour qu'un
  // plugin.json copié seul ne suffise pas à usurper l'identité d'un plugin officiel.
  function isOfficial(id, manifest, installedDir) {
    if (!fs.existsSync(bundledDir)) return true;
    try {
      const dir = path.join(bundledDir, id);
      if (fingerprint(validateManifest(readJson(path.join(dir, "plugin.json"), null), dir)) !== fingerprint(manifest)) return false;
      // Le contenu du dossier doit aussi correspondre : sinon n'importe qui pourrait deposer
      // un plugin.json officiel avec du code malveillant dans plugins/ avant le premier lancement.
      if (installedDir && fs.existsSync(installedDir) && folderDigest(installedDir) !== folderDigest(dir)) return false;
      return true;
    } catch { return false; }
  }

  // Plugins officiels installés depuis l'accueil (copies de server/plugins-officiels dans plugins/) : la mise à jour
  // de Hark! ne remplace que la copie de référence. Au lancement, une copie installée encore identique à la
  // version officielle d'avant est remplacée par la nouvelle ; une copie modifiée à la main est laissée telle quelle.
  // Installations d'avant ce suivi (aucune empreinte retenue) : remplacées une fois, l'ancienne copie étant gardée
  // dans <données>/plugins-anciens/.
  function refresh() {
    if (!fs.existsSync(bundledDir)) return;
    let changed = false;
    for (const e of fs.readdirSync(bundledDir, { withFileTypes: true })) {
      const id = e.name;
      const src = path.join(bundledDir, id);
      const dest = path.join(pluginsDir, id);
      if (!e.isDirectory() || !ID_RE.test(id) || !fs.existsSync(path.join(src, "plugin.json")) || !fs.existsSync(dest)) continue;
      try {
        const official = folderDigest(src);
        const current = folderDigest(dest);
        const st = state.plugins[id];
        if (!st) continue; // pas encore vu par Hark! : le parcours normal (accord, etc.) s'en charge
        if (current === official) {
          if (st.official !== official) { st.official = official; changed = true; }
          continue;
        }
        if (st.official && st.official !== current) {
          if (st.kept !== current) { log(`Plugin ${id} modifié à la main : pas mis à jour avec Hark!.`); st.kept = current; changed = true; }
          continue;
        }
        if (!st.official) {
          const backup = path.join(dataDir, "plugins-anciens", id + "-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-"));
          fs.mkdirSync(path.dirname(backup), { recursive: true });
          fs.cpSync(dest, backup, { recursive: true });
        }
        const tmp = path.join(pluginsDir, ".install-" + id);
        fs.rmSync(tmp, { recursive: true, force: true });
        fs.cpSync(src, tmp, { recursive: true });
        fs.rmSync(dest, { recursive: true, force: true });
        fs.renameSync(tmp, dest);
        st.official = official;
        delete st.kept;
        changed = true;
        log(`Plugin ${id} mis à jour avec Hark!.`);
      } catch (err) {
        log(`Mise à jour de l'outil ${id} en échec :`, err.message);
      }
    }
    if (changed) saveState();
  }

  // Plugins officiels renommés : données, réglages et état suivent le nouvel identifiant, et
  // l'ancien dossier est retiré dès que le nouveau est là (mise à jour de Hark! par-dessus l'ancienne).
  function rename() {
    let changed = false;
    for (const [oldId, newId] of Object.entries(RENAMED_PLUGINS)) {
      if (!fs.existsSync(path.join(pluginsDir, newId))) continue;
      try {
        for (const base of [pluginsDir, bundledDir]) {
          const oldDir = path.join(base, oldId);
          if (fs.existsSync(oldDir) && fs.existsSync(path.join(base, newId))) fs.rmSync(oldDir, { recursive: true, force: true });
        }
        const oldData = path.join(dataRoot, oldId);
        const newData = path.join(dataRoot, newId);
        if (fs.existsSync(oldData) && !fs.existsSync(newData)) {
          fs.renameSync(oldData, newData);
          const migrateSettings = RENAMED_SETTINGS[newId];
          const file = path.join(newData, "settings.json");
          if (migrateSettings && fs.existsSync(file)) writeJson(file, migrateSettings(readJson(file, {})));
          log(`Plugin ${oldId} renommé en ${newId} : réglages et données conservés.`);
        }
        if (state.plugins[oldId]) {
          // Ses permissions ont changé : l'ancien accord ne correspond plus, il faudra l'accepter à nouveau.
          if (!state.plugins[newId]) state.plugins[newId] = state.plugins[oldId];
          delete state.plugins[oldId];
          changed = true;
        }
      } catch (err) {
        log(`Renommage de l'outil ${oldId} en ${newId} en échec :`, err.message);
      }
    }
    if (changed) saveState();
  }

  return { isOfficial, refresh, rename };
}

module.exports = { createOfficialPlugins, folderDigest, RENAMED_PLUGINS };
