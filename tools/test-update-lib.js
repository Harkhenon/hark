// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Outils communs aux tests de la mise à jour (tools/test-updater.js, tools/test-update-e2e.js) :
// fabrication d'archives .zip / .tar.gz, clé de signature de test, fausse Release GitHub servie en local.
// Jamais utilisé par Hark! lui-même.

"use strict";
const fs = require("fs");
const path = require("path");
const http = require("http");
const zlib = require("zlib");
const crypto = require("crypto");

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

// Tous les fichiers d'un dossier : Map chemin relatif (avec /) -> { data, mode }.
function readTree(dir) {
  const out = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out.set(path.relative(dir, full).split(path.sep).join("/"), { data: fs.readFileSync(full), mode: fs.statSync(full).mode & 0o777 });
    }
  };
  walk(dir);
  return out;
}

// .zip « stocké » (sans compression), suffisant pour les tests.
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function makeZip(entries) { // [{ name, data }]
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const n = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(0x800, 6); l.writeUInt16LE(0, 8);
    l.writeUInt32LE(crc, 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    locals.push(l, n, data);
    centrals.push(c, n);
    offset += 30 + n.length + data.length;
  }
  const central = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

// .tar.gz « ustar » ; type "2" (lien) possible pour tester les refus.
function makeTarGz(entries) { // [{ name, data, mode, type }]
  const blocks = [];
  for (const { name, data = Buffer.alloc(0), mode = 0o644, type = "0" } of entries) {
    const h = Buffer.alloc(512);
    let n = name, prefix = "";
    if (Buffer.byteLength(n) > 100) { const i = n.lastIndexOf("/", 154); prefix = n.slice(0, i); n = n.slice(i + 1); }
    h.write(n, 0, 100, "utf8");
    h.write(mode.toString(8).padStart(7, "0") + "\0", 100);
    h.write("0000000\0", 108); h.write("0000000\0", 116);
    h.write(data.length.toString(8).padStart(11, "0") + "\0", 124);
    h.write("00000000000\0", 136);
    h.write("        ", 148);
    h.write(type, 156);
    h.write("ustar\0", 257); h.write("00", 263);
    h.write(prefix, 345, 155, "utf8");
    let sum = 0;
    for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocks));
}

// Paire de clés Ed25519 de test : { publicKey (base64 brut), sign(text) -> base64 }.
function testKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  return {
    publicKey: publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64"),
    sign: (text) => crypto.sign(null, Buffer.from(text, "utf8"), privateKey).toString("base64"),
  };
}

// Fausse API des Releases de GitHub : /releases (liste) et /dl/<fichier>. setRelease({ version, files: { nom: Buffer } }).
function startFakeGitHub() {
  let release = null;
  const server = http.createServer((req, res) => {
    // Requête qui arrive pendant la fermeture (Hark! revérifie les versions) : ignorée au lieu de faire planter le test.
    const addr = server.address();
    if (!addr) return res.destroy();
    const port = addr.port;
    if (req.url.startsWith("/releases")) {
      const body = release ? [{
        tag_name: "v" + release.version, name: "Hark! v" + release.version, draft: false, prerelease: true,
        html_url: "https://github.com/Harkhenon/hark/releases/tag/v" + release.version,
        body: "Notes de test <b>pas du HTML</b>", published_at: new Date().toISOString(),
        assets: Object.entries(release.files).map(([name, data]) => ({ name, size: data.length, browser_download_url: `http://localhost:${port}/dl/${name}` })),
      }] : [];
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(body));
    }
    const m = /^\/dl\/(.+)$/.exec(req.url);
    const data = m && release && release.files[decodeURIComponent(m[1])];
    if (!data) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": data.length });
    res.end(data);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({
    url: `http://localhost:${server.address().port}/releases`,
    setRelease: (r) => { release = r; },
    close: () => server.close(),
  })));
}

// Release signée : archive + SHA256SUMS + SHA256SUMS.sig.
function signedRelease(keys, version, assetName, archive, { sumsFor = archive } = {}) {
  const sums = `${sha256(sumsFor)}  ${assetName}\n`;
  return { version, files: { [assetName]: archive, SHA256SUMS: Buffer.from(sums), "SHA256SUMS.sig": Buffer.from(keys.sign(sums) + "\n") } };
}

// hark-build.json d'un ensemble de fichiers.
function manifest(version, target, files) {
  const list = {};
  for (const name of [...files.keys()].sort()) if (name !== "hark-build.json") list[name] = sha256(files.get(name).data);
  return Buffer.from(JSON.stringify({ format: 1, version, target, files: list }, null, 1) + "\n");
}

module.exports = { sha256, readTree, makeZip, makeTarGz, testKeys, startFakeGitHub, signedRelease, manifest };
