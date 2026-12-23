#!/usr/bin/env node
// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Petites briques du cœur, testées seules : journal (rotation, lignes d'avant le démarrage, plugins bavards) et
// lecture des requêtes (texte accentué coupé entre deux morceaux, limite de taille).
//   node tools/test-core.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { check, finish, interrupted, wait } = require("./test-lib");
const { createLog, limiter } = require("../server/core/log");
const { createHttp } = require("../server/core/http");

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hark-core-"));
  const file = path.join(dir, "server.log");
  const previousFile = path.join(dir, "server-precedent.log");
  const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
  const piece = (n) => path.join(dir, `server.${n}.log`);

  // --- Journal : lancement --------------------------------------------------------------------------------------
  fs.writeFileSync(file, "lancement d'avant\n");
  fs.writeFileSync(piece(1), "morceau d'avant\n");
  let journal = createLog({ file, previousFile, maxSize: 1000, keep: 2, toConsole: false });
  journal.log("avant le démarrage", { n: 1 });
  check("journal : rien n'est touché avant le démarrage (port déjà pris)", read(file) === "lancement d'avant\n" && read(piece(1)) === "morceau d'avant\n");
  journal.start();
  check("journal : celui d'avant gardé, ses morceaux effacés", read(previousFile) === "lancement d'avant\n" && read(piece(1)) === null);
  check("journal : lignes d'avant le démarrage écrites ensuite", /avant le démarrage \{"n":1\}\n$/.test(read(file)), read(file));

  // --- Journal : rotation -------------------------------------------------------------------------------------
  for (let i = 0; i < 100; i++) journal.log("ligne " + String(i).padStart(3, "0") + " " + "x".repeat(40));
  const sizes = [file, piece(1), piece(2)].map((f) => fs.statSync(f).size);
  check("rotation : trois fichiers au plus, chacun sous la limite", sizes.every((s) => s <= 1100) && !fs.existsSync(piece(3)), JSON.stringify(sizes));
  check("rotation : les lignes les plus récentes sont dans server.log", read(file).includes("ligne 099") && !read(file).includes("ligne 000"));
  check("rotation : morceaux dans l'ordre (1 = le plus récent)", Number(read(piece(1)).match(/ligne (\d+)/)[1]) > Number(read(piece(2)).match(/ligne (\d+)/)[1]));
  createLog({ file, previousFile, maxSize: 1000, keep: 2, toConsole: false }).start(); // Hark! relancé
  check("rotation : relancement, morceaux effacés", !fs.existsSync(piece(1)) && !fs.existsSync(piece(2)) && read(file) === "");

  // Plantage avant le démarrage : premières lignes ajoutées à la fin, rien renommé ni effacé.
  fs.writeFileSync(file, "journal en cours\n");
  const previousBefore = read(previousFile);
  journal = createLog({ file, previousFile, toConsole: false });
  journal.log("lecture des réglages");
  journal.flush();
  const crashed = read(file);
  check("plantage au démarrage : premières lignes ajoutées au journal existant",
    crashed.startsWith("journal en cours\n----- lancement interrompu") && crashed.includes("lecture des réglages") && read(previousFile) === previousBefore, crashed);

  // Fichier impossible à écrire : le journal ne fait pas planter Hark!.
  journal = createLog({ file: path.join(dir, "absent", "x.log"), previousFile: path.join(dir, "absent", "y.log"), toConsole: false });
  let ok = true;
  try { journal.start(); journal.log("rien"); } catch { ok = false; }
  check("journal : dossier introuvable, aucune erreur", ok);

  // --- Réglages : animation d'un dégradé ---------------------------------------------------------------------------
  const { sanitizeSettings } = require("../server/core/settings");
  const defaults = { textColor: "#ffffff", bgColor: "#000000", bgMode: "solid", bgColor2: "#9147ff", taille: 10 };
  const clean = sanitizeSettings({ textColorAnim: "shine", textColorSpeed: 50, bgAnim: "spin", bgSpeed: "2.5", tailleAnim: "flow", bgColorAnim: "danse" }, defaults);
  check("dégradé animé : animation et vitesse gardées, vitesse bornée", clean.textColorAnim === "shine" && clean.textColorSpeed === 20 && clean.bgAnim === "spin" && clean.bgSpeed === 2.5, JSON.stringify(clean));
  check("dégradé animé : animation inconnue ou réglage qui n'est pas une couleur refusés", !("tailleAnim" in clean) && !("bgColorAnim" in clean), JSON.stringify(clean));

  // --- Plugins bavards ------------------------------------------------------------------------------------------
  let t = 0;
  const reports = [];
  const allow = limiter({ perMinute: 5, windowMs: 200, now: () => t, onDropped: (n) => reports.push(n) });
  const first = Array.from({ length: 12 }, () => allow()).filter(Boolean).length;
  check("plugin bavard : 5 lignes par période au plus", first === 5, String(first));
  await wait(260);
  check("plugin bavard : une seule ligne de résumé, même s'il se tait ensuite", reports.join() === "7", reports.join());
  t += 200;
  check("plugin bavard : période suivante, il peut de nouveau écrire", allow() && reports.length === 1);

  // --- Lecture des requêtes -------------------------------------------------------------------------------------
  const web = createHttp({ port: 0, home: "", log: () => {} });
  const server = http.createServer(async (req, res) => {
    try { const body = await web.readBody(req, Number(req.headers["x-limit"])); res.end(JSON.stringify({ ok: true, length: body.length, bad: body.includes("�"), same: body === "é🎉".repeat(60000) })); }
    catch (err) { res.end(JSON.stringify({ ok: false, error: err.message })); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  // Requête trop grosse : Hark! coupe la connexion (le navigateur voit une erreur réseau).
  const send = (limit) => fetch(`http://127.0.0.1:${server.address().port}/`, { method: "POST", headers: { "x-limit": String(limit) }, body: "é🎉".repeat(60000) })
    .then((x) => x.json(), (err) => ({ ok: false, error: "coupée : " + err.message }));
  let r = await send(1e6); // 360 000 octets : plusieurs morceaux, des caractères coupés entre deux
  check("requête : accents et emojis intacts sur plusieurs morceaux", r.ok && !r.bad && r.same, JSON.stringify(r));
  r = await send(300000);
  check("requête : limite comptée en octets (240 000 caractères, 360 000 octets : refusée)", !r.ok, JSON.stringify(r));
  server.close();

  // --- Sauvegarde : un nom que Windows raccourcirait (point ou espace final) est refusé
  const { checkBackup } = require("../server/core/backup");
  const b64 = Buffer.from("{}").toString("base64");
  const backupError = (rel) => { try { checkBackup({ format: "hark-sauvegarde", files: { [rel]: b64 } }); return null; } catch (err) { return err.message; } };
  check("sauvegarde : *.secret.json. refusé", /refusé/.test(backupError("plugins/tipeee/cle.secret.json.") || "") && /refusé/.test(backupError("plugins/tipeee/cle.secret.json ") || ""));

  // --- Sauvegardes automatiques
  const { createAutoBackup } = require("../server/core/auto-backup");
  const data = path.join(dir, "donnees"), autoDir = path.join(data, "sauvegardes", "auto");
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(data, rel)), { recursive: true }); fs.writeFileSync(path.join(data, rel), text); };
  let clock = new Date(2026, 0, 28, 12);
  const nextDay = () => { clock = new Date(clock.getFullYear(), clock.getMonth(), clock.getDate() + 1, 12); };
  const logged = [];
  const make = () => createAutoBackup({ dataDir: data, version: "0", log: (...a) => logged.push(a.join(" ")), now: () => clock });
  const names = () => { try { return fs.readdirSync(autoDir).sort(); } catch { return []; } };
  fs.mkdirSync(data);
  let auto = make();
  auto.run();
  check("sauvegarde auto : rien à garder, rien d'écrit", !names().length && !auto.state().error);
  put("tokens.json", '{"t":"jeton-prive"}'); put("bot.json", '{"t":"jeton-prive"}'); put("obs.json", '{"password":"jeton-prive"}');
  put("plugins/chat/cle.secret.json", '{"t":"jeton-prive"}'); put("plugins/chat/config.json", '{"n":0}');
  auto.run(); auto.run();
  const body = names().length ? fs.readFileSync(path.join(autoDir, names()[0]), "utf8") : "";
  check("sauvegarde auto : une par jour, datée", names().join() === "hark-auto-2026-01-28.json", names().join());
  check("sauvegarde auto : ni connexions, ni secrets, ni mot de passe", !!body && Object.keys(JSON.parse(body).files).sort().join() === "obs.json,plugins/chat/config.json" && Object.values(JSON.parse(body).files).every((f) => !Buffer.from(f, "base64").toString().includes("jeton-prive")));
  nextDay(); auto.run(); auto = make(); auto.run();
  check("sauvegarde auto : rien de neuf, pas de copie (même après un redémarrage)", names().length === 1);
  put("sauvegardes/avant-restauration-x.json", "{}"); put("sauvegardes/auto/a-moi.json", "{}"); put("sauvegardes/auto/hark-auto-2020-01-01 - copie.json", "{}");
  for (let i = 1; i <= 9; i++) { nextDay(); put("plugins/chat/config.json", `{"n":${i}}`); auto.run(); }
  check("sauvegarde auto : sept gardées, la plus récente en tête", auto.state().list.length === 7 && auto.state().list[0].name === "hark-auto-2026-02-07.json", JSON.stringify(auto.state().list.map((b) => b.name)));
  check("sauvegarde auto : fichiers de l'utilisateur intacts", names().includes("a-moi.json") && names().includes("hark-auto-2020-01-01 - copie.json") && fs.existsSync(path.join(data, "sauvegardes", "avant-restauration-x.json")));
  const before = names().join();
  nextDay(); put("plugins/chat/config.json", "{abîmé"); auto.run(); auto.run();
  check("sauvegarde auto : fichier abîmé signalé, les bonnes copies restent", names().join() === before && /abîmé/.test(auto.state().error) && logged.filter((l) => /impossible/.test(l)).length === 1, auto.state().error);
  put("plugins/chat/config.json", '{"n":10}'); auto.run();
  check("sauvegarde auto : reprise dès que c'est réparé", !auto.state().error && auto.state().list[0].name === "hark-auto-2026-02-08.json");
  nextDay(); put("sauvegardes/auto/hark-auto-2026-02-09.json", "{abîmé"); put("plugins/chat/config.json", '{"n":12}');
  const kept7 = names().join(); auto.run();
  check("sauvegarde auto : fichier du jour abîmé, aucune bonne copie effacée", names().join() === kept7, names().join());
  fs.unlinkSync(path.join(autoDir, "hark-auto-2026-02-09.json"));
  const refused = (n) => { try { auto.read(n); return false; } catch { return true; } };
  check("sauvegarde auto : lecture limitée à ses propres fichiers", ["../../tokens.json", "a-moi.json", "hark-auto-2020-01-01.json", null].every(refused) && checkBackup(auto.read("hark-auto-2026-02-08.json")).length === 2);
  auto.setEnabled(false); nextDay(); put("plugins/chat/config.json", '{"n":11}'); auto.run();
  check("sauvegarde auto : désactivée, et le choix est retenu", auto.state().list[0].name === "hark-auto-2026-02-08.json" && make().state().enabled === false);

  // --- Alertes du live
  const { createStreamHealth } = require("../server/core/stream-health");
  const liveRun = () => {
    const said = [], health = createStreamHealth({ log: (t) => said.push(t) });
    const s = { at: 0, active: true, reconnecting: false, duration: 0, kbps: 6000, congestion: 0, skipped: 0, total: 0, encoderSkipped: 0, encoderTotal: 0, renderSkipped: 0, renderTotal: 0 };
    // seconds de live à 60 images/s ; lost : { compteur: part perdue }
    const go = (seconds, change = {}, lost = {}) => {
      Object.assign(s, change);
      for (let i = 0; i < seconds; i += 2) {
        s.at += 2000; s.duration += 2000; s.total += 120; s.encoderTotal += 120; s.renderTotal += 120;
        for (const k in lost) s[k] += 120 * lost[k];
        health.add({ ...s });
      }
      return health.alerts().map((a) => a.id + ":" + a.level).join();
    };
    return { go, said, health };
  };
  let live = liveRun();
  check("live : tout va bien, aucune alerte", live.go(120) === "" && !live.said.length);
  check("live : images perdues par le réseau, avertissement puis problème", live.go(30, {}, { skipped: 0.02 }) === "network:warn" && live.go(30, {}, { skipped: 0.2 }) === "network:ko");
  check("live : l'alerte s'efface seule, le journal ne se répète pas", live.go(40) === "" && live.said.length === 2 && /normale/.test(live.said[1]), live.said.join(" | "));
  check("live : encodeur et rendu distingués", live.go(30, {}, { encoderSkipped: 0.05 }) === "encoder:warn" && live.go(40, {}, { renderSkipped: 0.2 }) === "render:ko");
  live = liveRun(); live.go(120);
  check("live : image fixe (débit bas sans congestion), pas d'alerte", live.go(60, { kbps: 1500 }) === "");
  live = liveRun(); live.go(120);
  check("live : débit qui chute avec congestion", live.go(30, { kbps: 2500, congestion: 0.4 }) === "bitrate:warn");
  check("live : débit encore bas, l'alerte reste même sans congestion", live.go(40, { congestion: 0 }) === "bitrate:warn" && live.go(40, { kbps: 6000 }) === "");
  check("live : plus rien n'est envoyé", live.go(12, { kbps: 0 }) === "stall:ko");
  check("live : reconnexion signalée tout de suite", live.go(2, { reconnecting: true }) === "reconnect:ko");
  check("live : terminé, plus d'alerte", live.go(2, { active: false, reconnecting: false }) === "");
  live = liveRun(); live.go(120); live.go(30, { kbps: 2500, congestion: 0.4 });
  check("live : débit bas pendant dix minutes, l'alerte reste jusqu'au vrai retour", live.go(600) === "bitrate:warn" && live.said.length === 1 && live.go(40, { kbps: 6000, congestion: 0 }) === "", live.said.join(" | "));
  live = liveRun(); live.go(120);
  check("live : plus rien n'est envoyé pendant dix minutes, l'alerte reste", live.go(600, { kbps: 0 }) === "stall:ko");
  live = liveRun();
  check("live : démarrage et compteurs remis à zéro ignorés", live.go(16, { kbps: 100 }, { skipped: 0.5 }) === "" && live.go(8, { skipped: 0, total: 0, kbps: 6000 }) === "");

  // --- Gabarits des thèmes : style sans adresse ni superposition
  const { sanitizeHtml } = require("../server/core/sanitize-html");
  const kept = (style) => sanitizeHtml(`<div style="${style}">x</div>`).includes("style=");
  check("gabarit : style simple gardé", kept("color: red; padding: 4px"));
  check("gabarit : image-set, position fixe et z-index élevé retirés", !kept("background-image: image-set('https://x.example/a' 1x)") && !kept("position: fixed; inset: 0") && !kept("z-index: 9999"));

  fs.rmSync(dir, { recursive: true, force: true });
  finish();
})().catch(interrupted);
