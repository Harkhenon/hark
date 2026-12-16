// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugins officiels : copies de référence livrées avec Hark! (server/plugins-officiels), remise à jour des copies
// installées dans plugins/, et plugins renommés d'une version à l'autre.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { ID_RE, validateManifest, fingerprint } = require("./plugin-manifest");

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
  const walk = (sub) => {
    const list = fs.readdirSync(path.join(dir, sub), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of list) {
      const rel = sub ? sub + "/" + e.name : e.name;
      if (e.isDirectory()) walk(rel);
      else if (e.isFile()) h.update(rel + "\0").update(crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, rel))).digest("hex") + "\0");
    }
  };
  walk("");
  return h.digest("hex");
}

// state : contenu de plugins.json (partagé avec le gestionnaire), enregistré par saveState.
function createOfficialPlugins({ pluginsDir, bundledDir, dataRoot, dataDir, state, saveState, readJson, writeJson, log }) {
  // Une fiche identique à sa copie officielle ? (toujours oui sans copies officielles : dépôt de développement)
  function isOfficial(id, manifest) {
    if (!fs.existsSync(bundledDir)) return true;
    try {
      const dir = path.join(bundledDir, id);
      return fingerprint(validateManifest(readJson(path.join(dir, "plugin.json"), null), dir)) === fingerprint(manifest);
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
        log(`Mise à jour du plugin ${id} en échec :`, err.message);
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
        log(`Renommage du plugin ${oldId} en ${newId} en échec :`, err.message);
      }
    }
    if (changed) saveState();
  }

  // Plugins officiels disponibles mais pas installés.
  function available(installed) {
    if (!fs.existsSync(bundledDir)) return [];
    const out = [];
    for (const e of fs.readdirSync(bundledDir, { withFileTypes: true })) {
      if (!e.isDirectory() || installed.has(e.name)) continue;
      try {
        const m = validateManifest(readJson(path.join(bundledDir, e.name, "plugin.json"), null), path.join(bundledDir, e.name));
        if (m.id === e.name) out.push({ id: m.id, name: m.name, icon: m.icon, version: m.version, description: m.description });
      } catch {}
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }

  // Fichiers d'un plugin officiel, comme ceux d'un .zip : [{ name, data }].
  function entriesOf(id) {
    if (!ID_RE.test(String(id))) throw new Error("Plugin introuvable : " + id);
    const dir = path.join(bundledDir, id);
    if (!fs.existsSync(path.join(dir, "plugin.json"))) throw new Error("Plugin introuvable : " + id);
    const entries = [];
    const walk = (sub) => {
      for (const e of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
        const rel = sub ? sub + "/" + e.name : e.name;
        if (e.isDirectory()) walk(rel);
        else if (e.isFile()) entries.push({ name: rel, data: fs.readFileSync(path.join(dir, rel)) });
      }
    };
    walk("");
    return entries;
  }

  return { isOfficial, refresh, rename, available, entriesOf };
}

module.exports = { createOfficialPlugins, folderDigest, RENAMED_PLUGINS };
