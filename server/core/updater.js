// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Mise à jour en un clic (bouton « Mettre à jour » de l'accueil, jamais automatique) :
//
// 1. télécharge SHA256SUMS et sa signature dans la Release, vérifie la signature (core/signature.js) ;
// 2. télécharge l'archive de cette plateforme et vérifie son empreinte ;
// 3. vérifie que chaque fichier de l'archive correspond à son manifeste hark-build.json (version, plateforme,
//    empreintes) ;
// 4. garde une copie des fichiers remplacés dans « .version-precedente » (avec core/rollback.js), puis remplace
//    les fichiers de Hark! un par un ;
// 5. demande au lanceur (script OBS ou « Lancer Hark ») de redémarrer le serveur.
//
// Ne sont remplacés ou effacés QUE des fichiers listés dans le manifeste de la version installée ou de la nouvelle.
// Les données (réglages, jetons, médias, sauvegardes), les plugins et thèmes tiers ne sont jamais touchés, même en
// mode portable (données dans server/). Un plugin ou thème officiel modifié à la main, ou désinstallé, est laissé
// tel quel. Si la nouvelle version ne démarre pas, le lanceur remet l'ancienne (core/rollback.js).

const fs = require("fs");
const path = require("path");
const { verify, parseSums, sha256 } = require("./signature");
const { readZip } = require("./zip");
const { readTarGz } = require("./targz");
const { rollback, BACKUP_DIR, MARKERS } = require("./rollback");

const LIMITS = { files: 5000, totalSize: 600 * 1024 * 1024 }; // Deno compris
const CONFIRM_AFTER = 20000; // la nouvelle version est validée après 20 s de fonctionnement

function createUpdater({ rootDir, checker, keys, log, onChange = () => {}, beforeInstall = async () => {}, isLive = async () => false }) {
  const serverDir = path.join(rootDir, "server");
  const manifestFile = path.join(rootDir, "hark-build.json");
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
  const installed = readJson(manifestFile); // null : copie de développement (pas une archive)
  const launcher = process.env.HARK_LAUNCHER || ""; // « obs », « bat », « sh » : sait redémarrer le serveur

  let job = { phase: "idle", progress: 0, message: "", error: null };
  let busy = false;
  let notice = readJson(path.join(serverDir, MARKERS.cancelled)); // { from, to, at, error } : retour arrière fait

  const set = (patch) => { job = { ...job, ...patch }; onChange(state()); };

  // Ce qui empêche la mise à jour en un clic (l'accueil propose alors le téléchargement manuel).
  function blocker() {
    if (!installed || !installed.files || !installed.target) return "Copie de développement : mets-la à jour avec git.";
    if (!keys.length) return "Mise à jour en un clic pas encore disponible : télécharge la nouvelle version à la main.";
    if (!fs.existsSync(path.join(serverDir, "core", "rollback.js"))) return "Installation incomplète.";
    return null;
  }

  function assetFor(latest) {
    if (!installed || !latest) return null;
    const ext = installed.target.startsWith("win-") ? "zip" : "tar.gz";
    const name = `Hark-${latest.version}-${installed.target}.${ext}`;
    return (latest.assets || []).find((a) => a.name === name) || null;
  }

  function state() {
    const s = checker.state();
    const reason = blocker() || (s.available && !assetFor(s.latest) ? "Pas d'archive pour ton système dans cette version." : null);
    return {
      ...job,
      target: installed ? installed.target : null,
      canInstall: !!(s.available && !reason),
      reason,
      launcher: !!launcher,
      notice,
      canRollback: !!readJson(path.join(rootDir, BACKUP_DIR, "restauration.json")) && !fs.existsSync(path.join(serverDir, MARKERS.verify)),
    };
  }

  // Seules les adresses de GitHub (ou du serveur de test indiqué par HARK_UPDATE_URL) sont acceptées.
  function allowedUrl(u) {
    try {
      const url = new URL(u);
      if (url.protocol === "https:" && url.hostname === "github.com") return true;
      const test = process.env.HARK_UPDATE_URL ? new URL(process.env.HARK_UPDATE_URL) : null;
      return !!test && url.origin === test.origin;
    } catch { return false; }
  }

  async function download(u, expectedSize, onProgress) {
    if (!allowedUrl(u)) throw new Error("Adresse de téléchargement refusée : " + u);
    const res = await fetch(u, { headers: { "User-Agent": "Hark" }, signal: AbortSignal.timeout(15 * 60 * 1000) });
    if (!res.ok || !res.body) throw new Error(`Téléchargement impossible (réponse ${res.status})`);
    const chunks = [];
    let got = 0;
    for await (const chunk of res.body) {
      chunks.push(Buffer.from(chunk));
      got += chunk.length;
      if (got > LIMITS.totalSize) throw new Error("Fichier téléchargé trop gros.");
      if (onProgress && expectedSize) onProgress(Math.min(1, got / expectedSize));
    }
    return Buffer.concat(chunks);
  }

  const abs = (rel) => {
    const p = path.resolve(rootDir, rel);
    if (path.relative(rootDir, p).startsWith("..") || path.isAbsolute(path.relative(rootDir, p))) throw new Error("Chemin refusé : " + rel);
    return p;
  };
  const hashOf = (rel) => { try { return sha256(fs.readFileSync(abs(rel))); } catch { return null; } };

  // Dossiers de plugins et thèmes officiels à laisser tels quels : modifiés à la main, désinstallés, ou
  // un plugin tiers qui porterait le nom d'un nouveau plugin officiel.
  function keptFolders(newFiles) {
    const kept = new Set();
    const folderOf = (rel) => { const m = /^(plugins|themes)\/([^/]+)\//.exec(rel); return m ? `${m[1]}/${m[2]}/` : null; };
    const oldFolders = new Map();
    for (const rel of Object.keys(installed.files)) {
      const f = folderOf(rel);
      if (f) { if (!oldFolders.has(f)) oldFolders.set(f, []); oldFolders.get(f).push(rel); }
    }
    for (const [folder, files] of oldFolders) {
      if (!fs.existsSync(abs(folder))) { kept.add(folder); continue; } // désinstallé : on ne le remet pas
      if (files.some((rel) => hashOf(rel) !== installed.files[rel])) kept.add(folder); // modifié à la main
    }
    for (const rel of Object.keys(newFiles)) {
      const f = folderOf(rel);
      if (f && !oldFolders.has(f) && fs.existsSync(abs(f))) kept.add(f); // dossier tiers du même nom
    }
    return kept;
  }

  // Écrit un fichier sans jamais laisser une version à moitié écrite. Un exécutable en cours d'utilisation
  // (deno.exe sous Windows) ne peut pas être remplacé mais peut être renommé : on le renomme d'abord.
  function writeFile(rel, data, mode) {
    const p = abs(rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p + ".maj-tmp", data, mode ? { mode } : undefined);
    try {
      fs.renameSync(p + ".maj-tmp", p);
    } catch (err) {
      if (!["EPERM", "EBUSY", "EACCES"].includes(err.code)) throw err;
      fs.rmSync(p + ".ancien", { force: true });
      fs.renameSync(p, p + ".ancien");
      fs.renameSync(p + ".maj-tmp", p);
    }
  }

  async function install({ confirmLive = false } = {}) {
    if (busy) throw new Error("Mise à jour déjà en cours.");
    const s = checker.state();
    const reason = blocker();
    if (reason) throw new Error(reason);
    if (!s.available) throw new Error("Aucune nouvelle version.");
    const asset = assetFor(s.latest);
    if (!asset) throw new Error("Pas d'archive pour ton système dans cette version.");
    if (!confirmLive && await isLive().catch(() => false)) {
      const err = new Error("Tu es en live : les overlays seront coupés quelques secondes pendant le redémarrage.");
      err.live = true;
      throw err;
    }
    busy = true;
    notice = null;
    const version = s.latest.version;
    try {
      // 1. Signature.
      set({ phase: "download", progress: 0, message: "Vérification de la signature…", error: null, version, kind: "install" });
      const byName = new Map(s.latest.assets.map((a) => [a.name, a]));
      if (!byName.has("SHA256SUMS") || !byName.has("SHA256SUMS.sig")) throw new Error("Version non signée : mise à jour refusée.");
      const sums = (await download(byName.get("SHA256SUMS").url)).toString("utf8");
      const sig = (await download(byName.get("SHA256SUMS.sig").url)).toString("utf8");
      if (!verify(sums, sig, keys)) throw new Error("Signature invalide : cette version ne vient pas de Harkhenon. Mise à jour refusée.");
      const expected = parseSums(sums).get(asset.name);
      if (!expected) throw new Error("Archive absente de la liste signée : mise à jour refusée.");

      // 2. Archive.
      set({ message: `Téléchargement de Hark! ${version}…` });
      const archive = await download(asset.url, asset.size, (p) => set({ progress: p }));
      if (sha256(archive) !== expected) throw new Error("Archive abîmée ou modifiée (empreinte différente) : mise à jour refusée.");

      // 3. Contenu.
      set({ phase: "verify", progress: 1, message: "Vérification des fichiers…" });
      const entries = asset.name.endsWith(".zip") ? readZip(archive, LIMITS) : readTarGz(archive, LIMITS);
      const files = new Map();
      for (const e of entries) {
        if (!e.name.startsWith("Hark/")) throw new Error("Archive inattendue (fichier hors du dossier Hark) : " + e.name);
        files.set(e.name.slice(5), e);
      }
      const build = files.get("hark-build.json") ? JSON.parse(files.get("hark-build.json").data.toString("utf8")) : null;
      if (!build || build.format !== 1 || !build.files) throw new Error("Archive sans manifeste : mise à jour refusée.");
      if (build.version !== version) throw new Error(`Version inattendue dans l'archive (${build.version}).`);
      if (build.target !== installed.target) throw new Error(`Archive pour un autre système (${build.target}).`);
      for (const [rel, h] of Object.entries(build.files)) {
        abs(rel);
        if (!files.has(rel) || sha256(files.get(rel).data) !== h) throw new Error("Fichier manquant ou différent du manifeste : " + rel);
      }
      for (const rel of files.keys()) if (rel !== "hark-build.json" && !build.files[rel]) throw new Error("Fichier en trop dans l'archive : " + rel);

      // 4. Ce qui change.
      const kept = keptFolders(build.files);
      const isKept = (rel) => [...kept].some((f) => rel.startsWith(f));
      const toWrite = Object.keys(build.files).filter((rel) => !isKept(rel) && hashOf(rel) !== build.files[rel]);
      const toDelete = Object.keys(installed.files).filter((rel) => !build.files[rel] && !isKept(rel) && fs.existsSync(abs(rel)));
      // Un lanceur .bat / .sh est relu pendant qu'il tourne : s'il change, le redémarrage se fait à la main.
      const launcherChanged = toWrite.some((rel) => /^(Lancer Hark\.(bat|command)|lancer-hark\.sh)$/.test(rel));

      // Le dossier de Hark! doit être modifiable (sinon : téléchargement manuel).
      try {
        fs.writeFileSync(path.join(serverDir, ".test-ecriture"), "");
        fs.rmSync(path.join(serverDir, ".test-ecriture"));
      } catch {
        throw new Error("Le dossier de Hark! n'est pas modifiable : télécharge la nouvelle version à la main.");
      }

      // 5. Copie de la version actuelle (fichiers remplacés ou effacés seulement) + outil de retour arrière.
      set({ phase: "install", message: "Copie de la version actuelle…" });
      const backup = path.join(rootDir, BACKUP_DIR);
      fs.rmSync(backup, { recursive: true, force: true });
      fs.mkdirSync(path.join(backup, "fichiers"), { recursive: true });
      const saved = [];
      for (const rel of new Set([...toWrite, ...toDelete])) {
        if (!fs.existsSync(abs(rel))) continue;
        const dest = path.join(backup, "fichiers", rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(abs(rel), dest);
        saved.push(rel);
      }
      fs.copyFileSync(path.join(serverDir, "core", "rollback.js"), path.join(backup, "rollback.js"));
      fs.copyFileSync(manifestFile, path.join(backup, "hark-build.json"));
      const record = { from: installed.version, to: version, at: new Date().toISOString(), written: [...toWrite, "hark-build.json"], deleted: toDelete, saved: [...saved, "hark-build.json"] };
      fs.copyFileSync(manifestFile, path.join(backup, "fichiers", "hark-build.json"));
      fs.writeFileSync(path.join(backup, "restauration.json"), JSON.stringify(record, null, 1));

      // 6. Remplacement.
      set({ message: "Installation…" });
      await beforeInstall(); // arrêt des plugins
      try {
        toWrite.forEach((rel, i) => {
          const e = files.get(rel);
          writeFile(rel, e.data, e.mode ? e.mode & 0o777 : undefined);
          if (i % 20 === 0) set({ progress: i / toWrite.length });
        });
        for (const rel of toDelete) fs.rmSync(abs(rel), { force: true });
        writeFile("hark-build.json", files.get("hark-build.json").data);
      } catch (err) {
        log("Échec de l'installation, retour à la version précédente :", err.message);
        rollback(rootDir, { reason: err.message, log });
        notice = readJson(path.join(serverDir, MARKERS.cancelled));
        throw new Error("Installation impossible (" + err.message + ") : Hark! est resté en " + installed.version + ".");
      }
      fs.writeFileSync(path.join(serverDir, MARKERS.verify), JSON.stringify({ from: installed.version, to: version, at: record.at }));
      log(`Hark! ${version} installé (${toWrite.length} fichiers remplacés, ${toDelete.length} effacés` +
        (kept.size ? `, gardés tels quels : ${[...kept].join(", ")}` : "") + ").");

      // 7. Redémarrage.
      const auto = launcher && !(launcherChanged && launcher !== "obs");
      set({
        phase: auto ? "restart" : "manual", progress: 1, kept: [...kept],
        message: auto ? "Redémarrage de Hark!…"
          : launcher === "obs" || !launcher ? "Installé ! Redémarre OBS (ou relance Hark!) pour terminer."
            : "Installé ! Ferme la fenêtre de Hark! puis relance-le pour terminer.",
      });
      if (auto) {
        fs.writeFileSync(path.join(serverDir, MARKERS.restart), "");
        setTimeout(() => process.exit(0), 800);
      }
      return state();
    } catch (err) {
      set({ phase: "error", error: err.message, message: "" });
      throw err;
    } finally {
      busy = false;
    }
  }

  // Retour à la version précédente, à la demande (page À propos).
  async function revert() {
    if (busy) throw new Error("Une mise à jour est en cours.");
    if (!state().canRollback) throw new Error("Pas de version précédente à remettre.");
    busy = true;
    try {
      await beforeInstall();
      const r = rollback(rootDir, { reason: "à ta demande", log });
      notice = readJson(path.join(serverDir, MARKERS.cancelled));
      set({
        phase: launcher ? "restart" : "manual", progress: 1, error: null, version: r.to, kind: "revert",
        message: launcher ? "Redémarrage de Hark!…" : `Hark! ${r.from} remis. Redémarre OBS (ou relance Hark!) pour terminer.`,
      });
      if (launcher) {
        fs.writeFileSync(path.join(serverDir, MARKERS.restart), "");
        setTimeout(() => process.exit(0), 800);
      }
      return state();
    } finally { busy = false; }
  }

  // Au démarrage : nouvelle version validée après 20 s de bon fonctionnement ; ménage des fichiers « .ancien ».
  function start() {
    try { fs.rmSync(path.join(serverDir, MARKERS.restart), { force: true }); } catch { /* rien */ }
    const pending = readJson(path.join(serverDir, MARKERS.verify));
    if (pending) {
      setTimeout(() => {
        fs.rmSync(path.join(serverDir, MARKERS.verify), { force: true });
        log(`Mise à jour vers Hark! ${pending.to} réussie.`);
        onChange(state());
      }, CONFIRM_AFTER).unref?.();
    }
    for (const rel of ["runtime/deno.exe.ancien", "runtime/deno.ancien"]) {
      try { fs.rmSync(path.join(rootDir, rel), { force: true }); } catch { /* encore utilisé : prochaine fois */ }
    }
  }

  function dismissNotice() {
    notice = null;
    fs.rmSync(path.join(serverDir, MARKERS.cancelled), { force: true });
    onChange(state());
    return state();
  }

  return { state, install, revert, start, dismissNotice, isBusy: () => busy };
}

module.exports = { createUpdater };
