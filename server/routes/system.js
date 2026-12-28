// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Adresses de Hark! lui-même : état, tableau de bord, sauvegarde, mises à jour, signalement d'un problème, redémarrage.

const fs = require("fs");
const path = require("path");
const { createBackup, restoreBackup, checkBackup } = require("../core/backup");
const { buildReport } = require("../core/report");
const { readJson, writeJson } = require("../core/files");
const { COMMON } = require("../core/excluded");

module.exports = ({ http, home, port, version, serverDir, rootDir, dataDir, logFile, previousLogFile, launcher, crashGuard, stats, channelStats, twitch, chat, obs, updates, updater, updateState, pluginManager, autoBackup, liveHistory, excluded, log }) => {
  const { send, sendJson, readJsonBody, readBuffer, fromHome } = http;

  // Sauvegarde des réglages. La réponse n'a pas d'en-tête CORS : une autre page ne peut pas la lire.
  async function backupAction(req, res, action) {
    if (!fromHome(req, res)) return;
    try {
      if (action === "save") {
        const body = JSON.stringify(createBackup(dataDir, version));
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        log("Sauvegarde des réglages téléchargée.");
        return res.end(body);
      }
      if (action === "auto") { // sauvegarde automatique activée ou non
        autoBackup.setEnabled((await readJsonBody(req, 2000)).enabled === true);
        return sendJson(res, autoBackup.state());
      }
      if (action === "restore" || action === "auto-restore") {
        const obj = action === "restore" ? JSON.parse((await readBuffer(req, 220 * 1024 * 1024)).toString("utf8"))
          : autoBackup.read((await readJsonBody(req, 2000)).name);
        // Les plugins gardent leurs données en mémoire : on les arrête pour qu'ils n'écrasent pas les fichiers restaurés.
        // Ils repartent au redémarrage de Hark!.
        checkBackup(obj); // fichier refusé : les plugins continuent de tourner
        pluginManager.stopAll();
        liveHistory.stop();
        let r;
        try { r = restoreBackup(dataDir, obj, version); } catch (err) { liveHistory.start(); throw err; }
        log(`Sauvegarde restaurée (${r.restored} fichiers). Copie d'avant : ${r.before}. Redémarrage de Hark! nécessaire.`);
        return sendJson(res, r);
      }
      return send(res, 404, "text/plain", "Action inconnue");
    } catch (err) {
      return send(res, 400, "text/plain", err instanceof SyntaxError ? "Ce fichier n'est pas une sauvegarde de Hark!." : err.message);
    }
  }

  // Texte du signalement d'un problème. En POST : le journal n'est lisible que par les pages de Hark!
  // (les pages des plugins peuvent lire les routes GET du cœur).
  async function reportAction(req, res) {
    if (!fromHome(req, res)) return;
    let body;
    try { body = await readJsonBody(req, 8000); } catch { return send(res, 400, "text/plain", "JSON attendu"); }
    const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
    const text = buildReport({
      problem: typeof body.problem === "string" ? body.problem : "",
      version, launcher, port,
      obs: obs.snapshot(),
      twitch: twitch.state(),
      plugins: pluginManager.list(),
      crashes: crashGuard.details(),
      log: read(logFile),
      previousLog: read(previousLogFile),
    });
    return sendJson(res, { text });
  }

  async function updateAction(req, res, action) {
    if (!fromHome(req, res)) return;
    if (action === "check") { await updates.check(); return sendJson(res, updateState()); }
    if (action === "install" || action === "revert") {
      let body;
      try { body = await readJsonBody(req, 200); } catch { return send(res, 400, "text/plain", "JSON attendu"); }
      try {
        if (action === "install") await updater.install({ confirmLive: body.confirmLive === true });
        else await updater.revert();
        return sendJson(res, updateState());
      } catch (err) {
        return sendJson(res, { ...updateState(), failed: err.message, live: !!err.live }, 409);
      }
    }
    if (action === "dismiss") { updater.dismissNotice(); return sendJson(res, updateState()); }
    if (action === "enabled") {
      let body;
      try { body = await readJsonBody(req, 200); } catch { return send(res, 400, "text/plain", "JSON attendu"); }
      updates.setEnabled(body.enabled === true);
      return sendJson(res, updateState());
    }
    return send(res, 404, "text/plain", "Action inconnue");
  }

  // POST /api/restart : redémarrage demandé depuis la barre du haut (accueil, panel). Même chemin que la relance
  // après une mise à jour : fichier « redemarrer », puis arrêt ; le lanceur relance Hark!.
  async function restartAction(req, res) {
    if (!fromHome(req, res)) return;
    if (!launcher) return send(res, 409, "text/plain", "Hark! a été lancé sans lanceur : il ne pourrait pas redémarrer tout seul. Ferme-le puis relance-le.");
    if (updater.isBusy()) return send(res, 409, "text/plain", "Une mise à jour est en cours : attends qu'elle se termine.");
    fs.writeFileSync(path.join(serverDir, "redemarrer"), "");
    log("Redémarrage demandé depuis l'accueil.");
    sendJson(res, { ok: true });
    setTimeout(() => process.exit(0), 600);
  }

  // POST /api/stop : bouton I/O de la barre du haut. Hark! s'arrête pour de bon : sans fichier « redemarrer »
  // ni « plantage », aucun lanceur ne le relance (script OBS : bouton « Démarrer Hark! » dans Outils › Scripts).
  async function stopAction(req, res) {
    if (!fromHome(req, res)) return;
    if (updater.isBusy()) return send(res, 409, "text/plain", "Une mise à jour est en cours : attends qu'elle se termine.");
    for (const f of ["redemarrer", "plantage"]) fs.rmSync(path.join(serverDir, f), { force: true });
    log("Arrêt demandé depuis l'accueil.");
    sendJson(res, { ok: true });
    setTimeout(() => process.exit(0), 600);
  }

  // État court (accueil), et relevés du tableau de bord.
  // Contrôle d'origine pour les GET sensibles : pseudos, chemins locaux, statistiques de live.
  // Autorise les requêtes sans en-tête Origin (OBS, navigation directe) et depuis l'accueil.
  const coreOnly = (req, res) => {
    if (req.headers.origin && req.headers.origin !== home) { send(res, 403, "text/plain", "Réservé aux pages de Hark!"); return false; }
    return true;
  };
  function status(req, res) {
    if (!coreOnly(req, res)) return;
    const { connected, login, eventSub, missing, refused } = twitch.state();
    return sendJson(res, { connected, login, eventSub, missingScopes: missing, refused, bot: chat.state(), crash: crashGuard.notice() });
  }
  function dashboard(req, res) {
    if (!coreOnly(req, res)) return;
    const { connected, login, eventSub, refused } = twitch.state();
    return sendJson(res, { ...stats.state(), twitch: { connected, login, eventSub, refused: refused.length }, obs: obs.snapshot() });
  }

  // « Ce live » et « Derniers événements » de l'accueil : pseudos des viewers, donc fermé aux pages des plugins.
  async function channel(req, res) {
    if (!coreOnly(req, res)) return;
    return sendJson(res, { ...(await channelStats.state()), ...stats.live() });
  }

  // « Tes lives » de l'accueil : chiffres de la chaîne, fermés aux pages des plugins comme les précédents.
  function lives(req, res) {
    if (!coreOnly(req, res)) return;
    return sendJson(res, liveHistory.state());
  }

  // Disposition de l'accueil (home-layout.json) : ordre, largeur (sur 12 colonnes) et hauteur des conteneurs, et
  // le visuel affiché dans chacun. null tant qu'elle n'a pas été modifiée (disposition d'origine).
  const layoutFile = path.join(dataDir, "home-layout.json");
  const cleanLayout = (raw) => {
    if (!raw || !Array.isArray(raw.slots)) return null;
    const id = (v) => (typeof v === "string" && /^[a-z0-9:_-]{1,80}$/i.test(v) ? v : null);
    const seen = new Set();
    const slots = raw.slots.slice(0, 40).map((s) => ({
      id: id(s?.id),
      w: Math.min(12, Math.max(2, Math.round(Number(s?.w)) || 4)),
      h: Number(s?.h) > 0 ? Math.min(2000, Math.max(80, Math.round(Number(s.h)))) : 0,
      ...(["", "before", "live"].includes(s?.when) ? { when: s.when } : {}), // toujours, avant ou pendant le live
    })).filter((s) => s.id && !seen.has(s.id) && seen.add(s.id));
    const known = Array.isArray(raw.known) ? [...new Set(raw.known.map(id).filter(Boolean))].slice(0, 200) : slots.map((s) => s.id);
    return { slots, known };
  };
  async function homeLayout(req, res) {
    if (req.method === "GET") return sendJson(res, cleanLayout(readJson(layoutFile, null)));
    if (!fromHome(req, res)) return;
    let body;
    try { body = await readJsonBody(req, 20000); } catch { return send(res, 400, "text/plain", "JSON attendu"); }
    if (body === null || body.reset) {
      try { fs.unlinkSync(layoutFile); } catch {}
      return sendJson(res, null);
    }
    const layout = cleanLayout(body);
    if (!layout) return send(res, 400, "text/plain", "Disposition invalide");
    writeJson(layoutFile, layout);
    return sendJson(res, layout);
  }

  // Bots et pseudos exclus : la liste, ou son remplacement.
  async function excludedNames(req, res) {
    if (req.method !== "POST") { if (!coreOnly(req, res)) return; return sendJson(res, { names: excluded.list(), common: COMMON }); }
    if (!fromHome(req, res)) return;
    let body;
    try { body = await readJsonBody(req, 20000); } catch { return send(res, 400, "text/plain", "JSON attendu"); }
    if (typeof body?.names !== "string" && !Array.isArray(body?.names)) return send(res, 400, "text/plain", "Liste de pseudos attendue");
    try { return sendJson(res, { names: excluded.set(body.names), common: COMMON }); }
    catch (err) { log("Liste des pseudos exclus non enregistrée :", err.message); return send(res, 500, "text/plain", "Écriture impossible"); }
  }

  return {
    exact: {
      "/api/excluded": excludedNames,
      "/api/status": status,
      "/api/home-layout": homeLayout,
      "/api/stats": dashboard,
      "/api/channel": channel,
      "/api/lives": lives,
      "/api/server": (req, res) => {
        if (!coreOnly(req, res)) return;
        return sendJson(res, {
          version: readJson(path.join(rootDir, "package.json"), {}).version || "?",
          port,
          dataDir,
          pluginsDir: pluginManager.PLUGINS_DIR,
        });
      },
      "/api/update": (req, res) => {
        if (!coreOnly(req, res)) return;
        updates.refreshIfStale();
        return sendJson(res, updateState());
      },
      "/api/auto-backup": (req, res) => {
        if (!coreOnly(req, res)) return;
        return sendJson(res, autoBackup.state());
      },
      "/api/report": reportAction,
      "/api/crash/dismiss": (req, res) => {
        if (!fromHome(req, res)) return;
        crashGuard.dismiss(); // avis de plantage lu
        return sendJson(res, { ok: true });
      },
      "/api/restart": restartAction,
      "/api/stop": stopAction,
    },
    under: { "/api/backup/": backupAction, "/api/update/": updateAction },
  };
};
