// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Réponses du serveur et contrôles communs à toutes les actions : en-têtes de sécurité, lecture des requêtes, fichiers
// envoyés, et « seulement depuis l'accueil » (fromHome).

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const MAX_ZIP = 100 * 1024 * 1024;

function createHttp({ port, home, log }) {
  // Les réponses ne sont lisibles par une autre origine que si c'est une page de Hark! (http://localhost ou
  // http://<plugin>.localhost) : un site web ouvert dans le navigateur ne peut rien lire (compte Twitch, dossiers…).
  const corsHeaders = (res) => (res.harkOrigin ? { "Access-Control-Allow-Origin": res.harkOrigin, Vary: "Origin" } : {});

  function send(res, status, contentType, body) {
    res.writeHead(status, {
      "Content-Type": contentType + "; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...corsHeaders(res),
    });
    res.end(body);
  }

  // Pages du cœur (accueil, panel, connexion) : politique de sécurité stricte. Seuls les scripts de Hark!
  // s'exécutent (fichiers du serveur, ou balises <script> portant le nonce de la page) : un gabarit ou un CSS
  // de thème ne peut lancer aucun code, ni charger quoi que ce soit hors de l'ordinateur (sauf Google Fonts).
  function sendPage(res, render) {
    const nonce = crypto.randomBytes(16).toString("base64");
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data:",
        "connect-src 'self'",
        `frame-src 'self' http://*.localhost:${port}`,
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'self'",
      ].join("; "),
    });
    res.end(render(nonce));
  }

  const MEDIA_TYPES = {
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
    ".webp": "image/webp", ".svg": "image/svg+xml", ".webm": "video/webm", ".mp4": "video/mp4",
    ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4",
  };

  const MAX_UPLOAD = 100 * 1024 * 1024; // 100 Mo

  // Reçoit un fichier choisi dans l'onglet d'un plugin et le copie dans le dossier media/ du plugin.
  // Le navigateur ne donne jamais le chemin réel d'un fichier : on le copie donc à côté du serveur.
  // Le corps est le fichier brut (application/octet-stream) et son nom est dans l'en-tête X-Filename :
  // ce format oblige le navigateur à une requête préalable, ce qui empêche un site tiers d'envoyer des fichiers.
  function uploadMedia(req, res, dir, urlPrefix) {
    if (!String(req.headers["content-type"] || "").startsWith("application/octet-stream") || !req.headers["x-filename"]) {
      return send(res, 415, "text/plain", "Fichier attendu");
    }
    const original = path.basename(decodeURIComponent(String(req.headers["x-filename"])));
    const ext = path.extname(original).toLowerCase();
    if (!MEDIA_TYPES[ext]) return send(res, 400, "text/plain", "Type de fichier non pris en charge : " + (ext || "sans extension"));
    if (Number(req.headers["content-length"]) > MAX_UPLOAD) return send(res, 413, "text/plain", "Fichier trop volumineux (100 Mo max)");

    // Nom sans caractères gênants ; suffixe -1, -2… si un fichier du même nom existe déjà.
    const base = path.basename(original, path.extname(original)).replace(/[^\p{L}\p{N}_.-]+/gu, "_").slice(0, 80) || "fichier";
    let name = base + ext;
    for (let i = 1; fs.existsSync(path.join(dir, name)); i++) name = `${base}-${i}${ext}`;
    const file = path.join(dir, name);

    let size = 0;
    let failed = false;
    const out = fs.createWriteStream(file);
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_UPLOAD && !failed) {
        failed = true;
        req.unpipe(out);
        out.destroy();
        fs.rmSync(file, { force: true });
        send(res, 413, "text/plain", "Fichier trop volumineux (100 Mo max)");
        req.destroy();
      }
    });
    req.pipe(out);
    out.on("finish", () => {
      if (failed) return;
      log("Fichier ajouté dans media :", name);
      sendJson(res, { url: urlPrefix + encodeURIComponent(name), name });
    });
    out.on("error", (err) => {
      if (failed) return;
      failed = true;
      fs.rmSync(file, { force: true });
      send(res, 500, "text/plain", err.message);
    });
  }

  const sendJson = (res, value, status = 200) => send(res, status, "application/json", JSON.stringify(value));

  function redirect(res, location) {
    res.writeHead(302, { Location: location, "Cache-Control": "no-store" });
    res.end();
  }

  function readBody(req, limit = 200000) {
    return new Promise((resolve, reject) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
        if (body.length > limit) {
          reject(new Error("Requête trop volumineuse"));
          req.destroy();
        }
      });
      req.on("end", () => resolve(body));
      req.on("error", reject);
    });
  }

  const readJsonBody = async (req, limit) => JSON.parse((await readBody(req, limit)) || "{}");

  function readBuffer(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on("data", (c) => {
        size += c.length;
        if (size > limit) {
          reject(new Error(`Fichier trop volumineux (${Math.round(limit / 1048576)} Mo max)`));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });
  }

  // Contrôles des actions : renvoient false après avoir répondu par un refus.
  // Action de l'accueil ou du panel : en POST, et jamais depuis la page d'un plugin ou un autre site.
  function fromHome(req, res) {
    if (req.method !== "POST") { send(res, 405, "text/plain", "Méthode non autorisée"); return false; }
    if (req.headers.origin !== home) { send(res, 403, "text/plain", "Action réservée à l'accueil de Hark!"); return false; }
    return true;
  }
  // Un formulaire d'un autre site ne peut pas envoyer ces deux types de contenu sans l'accord du serveur.
  function hasType(req, res, type, message) {
    if (String(req.headers["content-type"] || "").startsWith(type)) return true;
    send(res, 415, "text/plain", message);
    return false;
  }
  const isJson = (req, res) => hasType(req, res, "application/json", "JSON attendu");
  const isZip = (req, res) => hasType(req, res, "application/octet-stream", "Fichier .zip attendu");
  const readZip = (req) => readBuffer(req, MAX_ZIP);

  return { corsHeaders, send, sendJson, sendPage, redirect, uploadMedia, MEDIA_TYPES, readBody, readJsonBody, readBuffer, readZip, fromHome, isJson, isZip };
}

module.exports = { createHttp };
