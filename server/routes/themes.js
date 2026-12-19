// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Adresses des thèmes : liste et actions (installer, activer, mode clair ou sombre…), aperçus, et fichiers du thème actif.

const fs = require("fs");
const path = require("path");

module.exports = ({ http, home, assetsDir, themeManager, log }) => {
  const { send, sendJson, readJsonBody, readZip, fromHome, isJson, isZip } = http;

  // Actions sur les thèmes et l'apparence depuis l'onglet Réglages (POST, page du cœur uniquement).
  async function themeAction(req, res, action) {
    if (!fromHome(req, res)) return;
    try {
      if (action === "upload") {
        if (!isZip(req, res)) return;
        return sendJson(res, themeManager.prepareInstall(await readZip(req)));
      }
      if (!isJson(req, res)) return;
      const body = await readJsonBody(req);
      if (action === "bundled") return sendJson(res, themeManager.prepareBundled(body.id));
      switch (action) {
        case "scan": themeManager.scan(); break;
        case "confirm": themeManager.confirmInstall(body.token, body.activate !== false); break;
        case "cancel": themeManager.cancelInstall(body.token); break;
        case "activate": themeManager.activate(body.id ?? null); break;
        case "uninstall": themeManager.uninstall(body.id); break;
        case "mode": themeManager.setMode(body.mode); break;
        default: return send(res, 404, "text/plain", "Action inconnue");
      }
      return sendJson(res, themeManager.list());
    } catch (err) {
      log("Thèmes :", err.message);
      return send(res, 400, "text/plain", err.message);
    }
  }

  // Fichiers du thème actif, pour toutes les origines (cœur et onglets des plugins) : styles, images, polices,
  // réglages d'apparence, et l'iframe isolée de son script de style. Le HTML d'un thème n'est jamais servi ici :
  // ses gabarits passent par le nettoyage des emplacements.
  function serveTheme(req, res, url) {
    let name;
    try { name = decodeURIComponent(url.pathname.slice(7)); } catch { return send(res, 400, "text/plain", "Adresse invalide"); }
    const headers = (type) => ({
      "Content-Type": type + (/^text\/|javascript|json/.test(type) ? "; charset=utf-8" : ""),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
      // Ouvert seul dans un onglet (un SVG par exemple), un fichier du thème ne peut rien exécuter.
      "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:",
    });
    const reply = (type, body) => { res.writeHead(200, headers(type)); res.end(body); };
    if (name === "@appearance.json") return reply("application/json", JSON.stringify(themeManager.appearance()));
    const sheet = /^@(home|panel|plugins)\.css$/.exec(name);
    if (sheet) return reply("text/css", themeManager.stylesheet(sheet[1]));
    if (name === "@runtime.js") return reply("application/javascript", fs.readFileSync(path.join(assetsDir, "theme", "runtime.js")));
    if (name === "@sandbox.html") {
      const script = themeManager.activeScript();
      if (!script) return send(res, 404, "text/plain", "Ce thème n'a pas de script");
      const file = script.split("/").map(encodeURIComponent).join("/");
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        // Script de style du thème : origine opaque, aucun réseau, aucune autre ressource que ces deux scripts.
        "Content-Security-Policy": `sandbox allow-scripts; default-src 'none'; script-src ${home}/theme/@runtime.js ${home}/theme/${file}`,
      });
      return res.end(`<!DOCTYPE html><meta charset="utf-8"><script src="${home}/theme/@runtime.js"></script><script src="${home}/theme/${file}"></script>`);
    }
    const f = themeManager.file(name);
    if (!f) return send(res, 404, "text/plain", "Introuvable");
    return reply(f.type, f.data);
  }

  function license(req, res, url) {
    const text = themeManager.licenseText(url.searchParams.get("id"));
    if (text === null) return send(res, 404, "text/plain", "Ce thème n'a pas de fichier de licence");
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
    return res.end(text);
  }

  function preview(req, res, url) {
    const img = themeManager.previewImage(url.searchParams.get("id"));
    if (!img) return send(res, 404, "text/plain", "Pas d'aperçu");
    res.writeHead(200, { "Content-Type": img.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
      "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'" });
    return res.end(img.data);
  }

  return {
    serveTheme, // /theme/… : appelé par server.js avant le tri par origine
    exact: {
      "/api/themes": (req, res) => {
        // Liste des thèmes (installés, actifs, réglages) : réservée aux pages du cœur.
        if (req.headers.origin && req.headers.origin !== home) return send(res, 403, "text/plain", "Réservé aux pages de Hark!");
        return sendJson(res, themeManager.list());
      },
      "/api/themes/license": license,
      "/api/themes/preview": preview,
    },
    under: { "/api/themes/": themeAction },
  };
};
