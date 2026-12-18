// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Adresses de Hark! lui-même : état, tableau de bord, sauvegarde, mises à jour, signalement d'un problème, redémarrage.

const fs = require("fs");
const path = require("path");
const { createBackup, restoreBackup, checkBackup } = require("../core/backup");
const { buildReport } = require("../core/report");
const { readJson } = require("../core/files");

module.exports = ({ http, home, port, version, serverDir, rootDir, dataDir, logFile, previousLogFile, launcher, crashGuard, stats, channelStats, twitch, chat, obs, updates, updater, updateState, pluginManager, log }) => {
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
      if (action === "restore") {
        const obj = JSON.parse((await readBuffer(req, 220 * 1024 * 1024)).toString("utf8"));
        // Les plugins gardent leurs données en mémoire : on les arrête pour qu'ils n'écrasent pas les fichiers restaurés.
        // Ils repartent au redémarrage de Hark!.
        checkBackup(obj); // fichier refusé : les plugins continuent de tourner
        pluginManager.stopAll();
        const r = restoreBackup(dataDir, obj, version);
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

  // État court (accueil), et relevés du tableau de bord.
  function status(req, res) {
    const { connected, login, eventSub, missing, refused } = twitch.state();
    return sendJson(res, { connected, login, eventSub, missingScopes: missing, refused, bot: chat.state(), crash: crashGuard.notice() });
  }
  function dashboard(req, res) {
    const { connected, login, eventSub, refused } = twitch.state();
    return sendJson(res, { ...stats.state(), twitch: { connected, login, eventSub, refused: refused.length }, obs: obs.snapshot() });
  }

  // « Ce live » et « Derniers événements » de l'accueil : pseudos des viewers, donc fermé aux pages des plugins.
  async function channel(req, res) {
    if (req.headers.origin && req.headers.origin !== home) return send(res, 403, "text/plain", "Réservé aux pages de Hark!");
    return sendJson(res, { ...(await channelStats.state()), ...stats.live() });
  }

  return {
    exact: {
      "/api/status": status,
      "/api/stats": dashboard,
      "/api/channel": channel,
      "/api/server": (req, res) => sendJson(res, {
        version: readJson(path.join(rootDir, "package.json"), {}).version || "?",
        port,
        dataDir,
        pluginsDir: pluginManager.PLUGINS_DIR,
      }),
      "/api/update": (req, res) => { updates.refreshIfStale(); return sendJson(res, updateState()); },
      "/api/report": reportAction,
      "/api/crash/dismiss": (req, res) => {
        if (!fromHome(req, res)) return;
        crashGuard.dismiss(); // avis de plantage lu
        return sendJson(res, { ok: true });
      },
      "/api/restart": restartAction,
    },
    under: { "/api/backup/": backupAction, "/api/update/": updateAction },
  };
};
