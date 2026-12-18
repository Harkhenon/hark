// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Pages d'un plugin (/plugins/<id>/…) : fichiers de son dossier public/, réglages, versions d'affichage, médias,
// événements en direct, et demandes transmises à son code (api/…).

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const STATIC_TYPES = {
  ".html": "text/html", ".css": "text/css", ".js": "application/javascript", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".webm": "video/webm", ".mp4": "video/mp4",
};
const EMPTY_PAGE = "<!DOCTYPE html><html><head><meta charset=\"UTF-8\"><title></title></head><body></body></html>";
const API_TIMEOUT = 15000;

// versions : core/plugin-versions.js ; saveSettings(p, réglages) ; pageUrl(id, page) : adresse complète d'une page.
function createPages({ plugins, dataDirOf, versions, saveSettings, pageUrl, dependenciesOf }) {
  const clients = new Map(); // id -> Set(res) : pages ouvertes qui reçoivent les événements en direct

  function broadcast(id, event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data ?? null)}\n\n`;
    for (const res of clients.get(id) || []) res.write(payload);
  }

  // Plugin arrêté : ferme ses événements en direct (les pages se reconnectent toutes seules).
  function close(id) {
    for (const res of clients.get(id) || []) res.end();
    clients.delete(id);
  }

  async function handle(req, res, url, web) {
    const { send } = web;
    const parts = url.pathname.split("/"); // ["", "plugins", id, ...]
    const rest = parts.slice(3).join("/");
    const p = plugins.get(parts[2] || "");
    if (!p || p.status === "invalid") return send(res, 404, "text/plain", "Plugin introuvable");

    // Pages et réglages d'un plugin désactivé : page vide (pas d'erreur dans OBS).
    if (p.status !== "active" && p.status !== "starting") {
      if (rest.startsWith("api/") || rest === "settings" || rest === "versions" || rest === "events" || rest === "dependencies") return send(res, 503, "text/plain", "Plugin désactivé");
      return send(res, 200, "text/html", EMPTY_PAGE);
    }
    if (rest === "events") return live(p, req, res);
    if (rest === "settings") return settings(p, req, res, url, web);
    if (rest === "versions") return versionList(p, req, res, web);
    if (rest === "dependencies") return web.sendJson(res, dependenciesOf(p)); // plugins dont il se sert, et leur état
    if (rest === "media") return mediaList(p, req, res, web);
    if (rest.startsWith("media/")) return mediaFile(p, res, rest.slice(6), web);
    if (rest.startsWith("api/")) return api(p, req, res, url, rest.slice(4), web);
    return file(p, res, rest, web);
  }

  // Une page web tierce ne peut pas envoyer de JSON sans l'accord du serveur.
  function isJson(req, res, { send }) {
    if (req.method === "POST" && String(req.headers["content-type"] || "").startsWith("application/json")) return true;
    send(res, 415, "text/plain", "POST JSON attendu");
    return false;
  }

  function live(p, req, res) {
    // Lecture seule : ouvert à toutes les pages (chat ouvert en « Fichier local » dans OBS, par exemple).
    // Rien de secret n'y passe (DOC-PLUGINS.md : les clés restent dans les fichiers *.secret.json).
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*" });
    // Versions d'abord : une page ?v=… a tout ce qu'il faut à l'arrivée des réglages.
    res.write(`retry: 3000\nevent: versions\ndata: ${JSON.stringify(versions.map(p))}\n\n`);
    res.write(`event: settings\ndata: ${JSON.stringify(p.settings)}\n\n`);
    if (p.manifest.dependencies?.length) res.write(`event: dependencies\ndata: ${JSON.stringify(dependenciesOf(p))}\n\n`);
    if (!clients.has(p.id)) clients.set(p.id, new Set());
    clients.get(p.id).add(res);
    const ping = setInterval(() => res.write(": ping\n\n"), 25000);
    req.on("close", () => { clearInterval(ping); clients.get(p.id)?.delete(res); });
  }

  async function settings(p, req, res, url, web) {
    if (req.method === "GET") {
      // ?v=<id> : cette version ; ?v=auto : celle de la scène en cours (si le plugin suit la scène).
      let vid = url.searchParams.get("v");
      if (vid === "auto") vid = versions.auto(p);
      return web.sendJson(res, { settings: versions.settingsFor(p, vid), defaults: p.manifest.settings, version: p.versions.some((v) => v.id === vid) ? vid : null });
    }
    if (!isJson(req, res, web)) return;
    return web.sendJson(res, saveSettings(p, JSON.parse(await web.readBody(req))));
  }

  async function versionList(p, req, res, web) {
    if (req.method === "GET") {
      return web.sendJson(res, {
        versions: p.versions,
        follow: p.follow,
        auto: versions.auto(p),
        shared: p.manifest.shared,
        sources: p.manifest.sources.map((s) => ({ label: s.label, icon: s.icon, page: s.page, width: s.width, height: s.height, url: pageUrl(p.id, s.page) })),
      });
    }
    if (!isJson(req, res, web)) return;
    try {
      const version = versions.act(p, JSON.parse(await web.readBody(req)));
      return web.sendJson(res, { version, versions: p.versions });
    } catch (err) {
      return web.send(res, 400, "text/plain", err.message);
    }
  }

  // Images et sons choisis par l'utilisateur (dossier media/ des données du plugin).
  function mediaDir(p, res, { send }) {
    if (!p.manifest.permissions.media) { send(res, 403, "text/plain", "Ce plugin n'utilise pas de médias"); return null; }
    const dir = path.join(dataDirOf(p.id), "media");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  function mediaList(p, req, res, web) {
    const dir = mediaDir(p, res, web);
    if (!dir) return;
    const prefix = `/plugins/${p.id}/media/`;
    if (req.method === "POST") return web.uploadMedia(req, res, dir, prefix);
    const files = fs.readdirSync(dir).filter((f) => web.MEDIA_TYPES[path.extname(f).toLowerCase()]);
    return web.sendJson(res, files.map((f) => prefix + encodeURIComponent(f)));
  }

  function mediaFile(p, res, encodedName, web) {
    const dir = mediaDir(p, res, web);
    if (!dir) return;
    const name = path.basename(decodeURIComponent(encodedName));
    const target = path.join(dir, name);
    // isFile() : un segment « .. » décodé viserait le dossier parent (toujours présent),
    // et createReadStream sur un répertoire émet EISDIR sans écouteur -> crash du serveur.
    if (!name || !fs.existsSync(target) || !fs.statSync(target).isFile()) return web.send(res, 404, "text/plain", "Introuvable");
    res.writeHead(200, {
      "Content-Type": web.MEDIA_TYPES[path.extname(name).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
    });
    const stream = fs.createReadStream(target);
    stream.on("error", () => { try { res.destroy(); } catch {} });
    return stream.pipe(res);
  }

  // Demande transmise au code du plugin, qui répond par un message (voir answer).
  async function api(p, req, res, url, route, web) {
    const { send } = web;
    if (!p.child) return send(res, 503, "text/plain", "Plugin en cours de démarrage");
    if (req.method !== "GET" && req.method !== "POST") return send(res, 405, "text/plain", "Méthode non autorisée");
    if (req.method === "POST" && !isJson(req, res, web)) return;
    const body = req.method === "POST" ? await web.readBody(req, 1024 * 1024) : "";
    if (!p.child) return send(res, 503, "text/plain", "Plugin désactivé"); // arrêté pendant l'envoi
    const r = await ask(p, { method: req.method, route, query: Object.fromEntries(url.searchParams), body });
    send(res, r.status, r.type, r.text);
  }

  // Demande au code d'un plugin → { status, type, text }. « from » : plugin qui la fait (lecture entre plugins),
  // le code du plugin n'y répond que pour une route partagée (hark.http.get(route, fn, { shared: true })).
  function ask(p, { method = "GET", route, query = {}, body = "", from = null }) {
    if (!p.child) return Promise.resolve({ status: 503, type: "text/plain", text: "Plugin arrêté" });
    const id = crypto.randomBytes(6).toString("hex");
    return new Promise((resolve) => {
      const reply = (status, type, text) => {
        if (!p.httpPending.delete(id)) return; // déjà répondu
        clearTimeout(timer);
        resolve({ status, type, text });
      };
      const timer = setTimeout(() => reply(504, "text/plain", "Le plugin ne répond pas"), API_TIMEOUT);
      p.httpPending.set(id, reply);
      p.child.send({ type: "http", id, method, path: "/" + route, query, body, ...(from ? { from } : {}) });
    });
  }

  // Réponse du code du plugin : code et type de contenu contrôlés.
  function answer(p, msg) {
    const status = Math.trunc(Number(msg.status));
    p.httpPending.get(String(msg.id))?.(
      status >= 200 && status <= 599 ? status : 200,
      String(msg.contentType || "text/plain").replace(/[^\w/+.-]/g, "").slice(0, 100),
      String(msg.body ?? ""),
    );
  }

  // Plugin arrêté : les pages qui attendaient sa réponse sont prévenues tout de suite.
  function failPending(p, text) {
    for (const reply of [...p.httpPending.values()]) reply(504, "text/plain", text);
  }

  // Fichiers du dossier public/ du plugin.
  function file(p, res, rest, { send }) {
    const publicDir = path.join(p.dir, "public");
    const target = path.resolve(publicDir, decodeURIComponent(rest || "index.html"));
    const type = STATIC_TYPES[path.extname(target).toLowerCase()];
    if (!target.startsWith(publicDir + path.sep) || !type || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      return send(res, 404, "text/plain", "Introuvable");
    }
    const headers = {
      "Content-Type": type + (type.startsWith("text/") || type.endsWith("javascript") ? "; charset=utf-8" : ""),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (type === "text/html") {
      // Pages des plugins : scripts du plugin et du cœur seulement (aucun script venu d'un site).
      // Images, sons, polices, styles, API et WebSocket en HTTPS restent permis (emotes de Twitch,
      // BTTV, 7TV, chat de Twitch, Google Fonts, CSS personnalisé…). Pas d'objet, de <base> ni de
      // formulaire vers un site ; seul Hark! (localhost) peut afficher ces pages dans un cadre.
      headers["Content-Security-Policy"] = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline' https:",
        "font-src 'self' data: https:",
        "img-src 'self' data: https:",
        "media-src 'self' data: https:",
        "connect-src 'self' https: wss:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'self' http://localhost:* http://127.0.0.1:*",
      ].join("; ");
    }
    res.writeHead(200, headers);
    const stream = fs.createReadStream(target);
    stream.on("error", () => { try { res.destroy(); } catch {} });
    return stream.pipe(res);
  }

  return { handle, broadcast, close, answer, failPending, ask };
}

module.exports = { createPages };
