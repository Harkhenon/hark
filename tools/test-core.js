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

  // --- Historique des lives : fausse horloge, faux Twitch
  const { createLiveHistory, mergeHistory } = require("../server/core/live-history");
  const { createBackup, restoreBackup } = require("../server/core/backup");
  const hist = path.join(dir, "historique"), histFile = path.join(hist, "live-history.json");
  fs.mkdirSync(hist);
  let at = new Date(2026, 0, 28, 23, 0).getTime(), user = { id: "42" }, stream = null, followers = 100, down = null, gate = null, slow = 0;
  const said2 = [];
  const helix = async (_, p) => {
    if (gate) await gate;
    if (slow && !p.startsWith("/streams")) at += slow;
    if (down) return down();
    return p.startsWith("/streams") ? { data: stream ? [{ type: "live", user_id: "42", user_name: "PseudoPrive", ...stream }] : [] } : { total: followers };
  };
  const openHist = () => createLiveHistory({ dataDir: hist, twitch: { user: () => user, helix }, log: (...a) => said2.push(a.join(" ")), now: () => at });
  let h = openHist();
  const minutes = async (n, change) => { for (let i = 0; i < n; i++) { at += 60000; change?.(i); await h.poll(); } };
  const goLive = (id, viewers) => { stream = { id, started_at: new Date(at).toISOString(), viewer_count: viewers, title: "Titre", game_name: "Jeu" }; };
  const lastLive = () => h.state().lives[0];
  await h.poll();
  check("lives : hors ligne, rien d'écrit", !fs.existsSync(histFile) && h.state().count === 0);
  goLive("A", 10);
  await minutes(60); stream.viewer_count = 30; followers = 97; await minutes(60);
  check("lives : un live qui passe minuit reste entier", h.state().count === 1 && lastLive().open && lastLive().seconds === 7200 && lastLive().missed === 0, JSON.stringify(lastLive()));
  check("lives : pic, moyenne et baisse des followers", lastLive().peak === 30 && lastLive().average === 20 && lastLive().followers === -3, JSON.stringify(lastLive()));
  for (const broken of [() => { throw new Error("429"); }, () => null, () => ({}), () => ({ data: null }), () => ({ data: [null] }), () => ({ data: [{ ...stream, type: "live", user_id: "7" }] }), () => ({ data: [{ id: "A", type: "", started_at: "" }] }), () => ({ data: [{ id: "A", type: "live", started_at: stream.started_at }] })]) { down = broken; await minutes(1); }
  check("lives : Twitch en panne n'est jamais une fin de live", lastLive().open && lastLive().seconds === 7200);
  check("lives : panne qui dure, le live n'est plus dit en cours sans réserve", lastLive().stale === true);
  down = null; await minutes(4);
  check("lives : retour après la panne, le trou est compté à part", !lastLive().stale && h.state().count === 1 && lastLive().seconds === 132 * 60 && lastLive().missed === 540, JSON.stringify(lastLive()));
  h = openHist(); await minutes(1);
  check("lives : redémarrage en plein live, le live continue", h.state().count === 1 && lastLive().open && lastLive().seconds === 133 * 60 && lastLive().peak === 30);
  const kept0 = stream; stream = null; await minutes(1);
  check("lives : fin vue par Hark!", !lastLive().open && lastLive().endSeen && !!lastLive().endedAt);
  stream = kept0; await minutes(1);
  check("lives : même live annoncé hors ligne par erreur, il reprend sans doublon, ce passage n'est pas dit mesuré", h.state().count === 1 && lastLive().open && lastLive().missed === 660, JSON.stringify(lastLive()));
  slow = 120000; await minutes(1); slow = 0;
  check("lives : réponse lente des followers, l'heure du relevé reste juste", lastLive().missed === 660 && lastLive().seconds === 136 * 60, JSON.stringify(lastLive()));
  // Disque en échec à la fin du live : Hark! le dit et réessaie, même hors ligne.
  { const real = fs.renameSync, realWrite = fs.writeFileSync, kept = stream; const no = () => { throw new Error("disque plein"); };
    stream = null; fs.renameSync = no; fs.writeFileSync = no; await minutes(1); fs.renameSync = real; fs.writeFileSync = realWrite;
    const told = h.state().notice.includes("pas pu être enregistré"), open = JSON.parse(fs.readFileSync(histFile, "utf8")).lives[0].open; await minutes(1);
    check("lives : écriture ratée en fin de live, signalée puis réessayée", told && open && !h.state().notice && JSON.parse(fs.readFileSync(histFile, "utf8")).lives[0].open === false);
    stream = kept; }
  at += 60000; goLive("B", 5); await minutes(3);
  check("lives : nouvel identifiant, nouveau live", h.state().count === 2 && h.state().lives[1].open === false && lastLive().open);
  h = openHist(); at += 5 * 3600000; stream = null; await h.poll();
  check("lives : Hark! fermé avant la fin, fin signalée incertaine", !lastLive().open && lastLive().endSeen === false && lastLive().seconds === 180, JSON.stringify(lastLive()));
  at += 60000; goLive("C", 8); at += 40 * 60000; await h.poll();
  check("lives : Hark! ouvert en cours de live, début réel et temps non mesuré", lastLive().seconds === 2400 && lastLive().missed === 2400 && lastLive().average === null);
  let release; gate = new Promise((ok) => { release = ok; }); at += 60000;
  const both = [h.poll(), h.poll()]; user = { id: "7" }; release(); await Promise.all(both); gate = null;
  check("lives : compte changé pendant un relevé, rien n'est mélangé", h.state().count === 0);
  user = { id: "42" };
  const histText = fs.readFileSync(histFile, "utf8");
  check("lives : aucun pseudo dans le fichier", !histText.includes("PseudoPrive") && h.state().count === 3 && !JSON.stringify(h.state()).includes('"id"'));
  // Chiffres du live : événements comptés, inconnus laissés vides, aucun pseudo.
  { const dir2 = path.join(dir, "resume"), f2 = path.join(dir2, "live-history.json"); fs.mkdirSync(dir2);
    let t = new Date(2026, 5, 1, 20).getTime(), on = null; const types = new Set(["channel.chat.message", "channel.cheer", "channel.subscribe", "channel.raid"]);
    const tw = { user: () => ({ id: "42" }), receives: (x) => types.has(x), helix: async (_, p) => (p.startsWith("/streams") ? { data: on ? [on] : [] } : { total: 10 }) };
    const open2 = () => createLiveHistory({ dataDir: dir2, twitch: tw, log: () => {}, now: () => t });
    let r = open2(); const c = () => r.state().lives[0].counts;
    const say = (id, more = {}) => r.onEvent("channel.chat.message", { chatter_user_id: id, chatter_user_name: "PseudoPrive", broadcaster_user_id: "42", ...more });
    say("1"); t += 60000; // avant le live
    on = { id: "R", user_id: "42", type: "live", started_at: new Date(t).toISOString(), viewer_count: 5, title: "", game_name: "" };
    t += 5000; say("1"); t += 55000; await r.poll();
    check("résumé : chat d'avant le live écarté, début du live compté même avant le premier relevé", c().messages === 1 && c().chatters === 1, JSON.stringify(c()));
    check("résumé : reçu mais rien vu = 0, jamais reçu = inconnu", c().bits === 0 && c().resubs === null && c().gifts === null, JSON.stringify(c()));
    say("1"); say("2"); say("42"); say("9", { source_broadcaster_user_id: "77" });
    r.onEvent("channel.cheer", { bits: 100 }); r.onEvent("channel.cheer", { bits: 50 });
    r.onEvent("channel.subscribe", { is_gift: false }); r.onEvent("channel.subscribe", { is_gift: true }); r.onEvent("channel.subscription.gift", { total: 5 });
    r.onEvent("channel.raid", { viewers: 9 }); r.onEvent("channel.follow", {});
    check("résumé : streamer et chat partagé écartés, bits additionnés, abonnement offert compté une fois", c().messages === 3 && c().chatters === 2 && c().bits === 150 && c().subs === 1 && c().gifts === 5 && c().raids === 1, JSON.stringify(c()));
    t += 60000; await r.poll(); r.stop(); r = open2();
    check("résumé : chiffres gardés après un redémarrage", c().messages === 3 && c().bits === 150);
    say("2"); t += 60000; await r.poll();
    check("résumé : après un redémarrage, viewers du chat au minimum et c'est dit", c().messages === 4 && c().chatters === 2 && r.state().lives[0].chatPartial === true, JSON.stringify(r.state().lives[0]));
    on = null; t += 60000; await r.poll(); say("3"); t += 7200000; say("3");
    check("résumé : après la fin, le chat ne compte plus", c().messages === 4 && r.state().lives[0].open === false);
    check("résumé : ni pseudo ni identifiant de viewer dans le fichier", !/PseudoPrive|chatter/.test(fs.readFileSync(f2, "utf8").replace(/"chatters": \d+/g, "")));
    say("5"); t += 2 * 3600000; on = { ...on ?? {}, id: "S", user_id: "42", type: "live", started_at: new Date(t - 3 * 3600000).toISOString(), viewer_count: 5, title: "", game_name: "" }; await r.poll();
    check("résumé : événement gardé plus d'une heure en attente, oublié", c().messages === 0, JSON.stringify(c()));
    on = null; fs.writeFileSync(f2, JSON.stringify({ version: 1, lives: JSON.parse(fs.readFileSync(f2, "utf8")).lives.filter((l) => l.id === "R") }));
    const old = JSON.parse(fs.readFileSync(f2, "utf8")); delete old.lives[0].counts; fs.writeFileSync(f2, JSON.stringify(old));
    r = open2(); check("résumé : ancien historique relu, chiffres inconnus", r.state().count === 1 && !r.state().notice && c().messages === null); }
  // Périodes : lundi 2 février 2026, les lives précédents sont de la semaine et du mois d'avant.
  stream = null; await minutes(1); at = new Date(2026, 1, 2, 20).getTime(); goLive("D", 50); await minutes(2);
  const sums = h.state().totals;
  check("lives : totaux de la semaine, du mois et depuis le début", sums.week.lives === 1 && sums.week.peak === 50 && sums.month.lives === 1 && sums.all.lives === 4 && sums.all.days === 3, JSON.stringify(sums));
  // Sauvegarde et restauration : les lives récents restent.
  const saved1 = createBackup(hist, "0");
  stream = null; await minutes(1); goLive("E", 3); await minutes(2); h.stop();
  const E = JSON.parse(fs.readFileSync(histFile, "utf8")); E.lives = E.lives.filter((l) => l.id !== "A"); fs.writeFileSync(histFile, JSON.stringify(E));
  restoreBackup(hist, saved1, "0"); h = openHist();
  check("lives : restaurer une sauvegarde rend les anciens sans perdre les récents", JSON.parse(fs.readFileSync(histFile, "utf8")).lives.map((l) => l.id).join() === "A,B,C,D,E" && lastLive().open);
  const ends = (raw) => JSON.stringify({ version: 1, lives: raw }), one = E.lives[0], newer = { ...one, peak: 200, lastSeen: new Date(at).toISOString() };
  const merged = (a, b) => JSON.parse(mergeHistory(ends(a), ends(b))).lives;
  check("lives : même live des deux côtés, le plus longtemps suivi gagne, sans doublon", merged([one], [newer, one]).length === 1 && merged([one], [newer])[0].peak === 200 && merged([newer], [one])[0].peak === 200);
  for (const [name, raw] of [["autre version", { version: 9, lives: [one] }], ["un live faux", { version: 1, lives: [one, { id: "x" }] }]]) {
    const bad = { ...saved1, files: { "live-history.json": Buffer.from(JSON.stringify(raw)).toString("base64") } };
    const before = JSON.parse(fs.readFileSync(histFile, "utf8")).lives.length;
    check(`lives : historique illisible dans une sauvegarde (${name}), c'est dit et rien n'est perdu`, !!restoreBackup(hist, bad, "0").warning && JSON.parse(fs.readFileSync(histFile, "utf8")).lives.length === before);
  }
  { const mine = fs.readFileSync(histFile, "utf8"); fs.writeFileSync(histFile, JSON.stringify({ version: 9, lives: [one] }));
    const r9 = restoreBackup(hist, saved1, "0"), copy = JSON.parse(fs.readFileSync(path.join(hist, r9.before), "utf8")).files["live-history.json"];
    check("lives : historique actuel illisible, c'est dit et la copie d'avant le garde", r9.warning.includes("actuel") && JSON.parse(Buffer.from(copy, "base64").toString()).version === 9);
    fs.writeFileSync(histFile, mine); }
  check("lives : sauvegarde saine, aucun avertissement", restoreBackup(hist, saved1, "0").warning === "");
  h.stop(); at += 60000; await h.poll();
  const frozen = lastLive().seconds; h.start(); await h.poll(); h.stop();
  check("lives : arrêté pour une restauration, repart si elle échoue", frozen < lastLive().seconds);
  // Fichier abîmé : gardé de côté, l'historique repart sur un fichier propre.
  for (const [name, raw, left] of [["coupé", "{abîmé", 0], ["autre format", '{"version":9,"lives":[]}', 0], ["une ligne fausse", JSON.stringify({ version: 1, lives: [...E.lives.slice(0, 1), { id: "x" }] }), 1]]) {
    fs.writeFileSync(histFile, raw); at += 5000; h = openHist();
    const aside = fs.readdirSync(hist).filter((n) => n.startsWith("live-history-abime-")).sort().pop();
    check(`lives : fichier abîmé (${name}) mis de côté, jamais perdu`, !!aside && fs.readFileSync(path.join(hist, aside), "utf8") === raw && h.state().count === left && !!h.state().notice && JSON.parse(fs.readFileSync(histFile, "utf8")).lives.length === left);
  }

  // --- Répétition générale : faux live, faux outils
  {
    const { rehearseHistory } = require("../server/core/live-history");
    const rdir = path.join(dir, "repetition"); fs.mkdirSync(rdir);
    fs.writeFileSync(path.join(rdir, "live-history.json"), "à ne pas toucher");
    const tw = { user: () => ({ id: "42" }), helix: async (_, p) => (p.startsWith("/streams") ? { data: [] } : { total: 3 }) };
    const clean = () => fs.readdirSync(rdir).join() === "live-history.json" && fs.readFileSync(path.join(rdir, "live-history.json"), "utf8") === "à ne pas toucher";
    let h1 = await rehearseHistory({ dataDir: rdir, twitch: tw });
    check("répétition : faux live enregistré à part, le vrai historique n'est pas touché", h1.ok && clean(), h1.text);
    h1 = await rehearseHistory({ dataDir: rdir, twitch: { ...tw, helix: async () => { throw new Error("panne"); } } });
    check("répétition : Twitch en panne est signalé", !h1.ok && h1.text.includes("Twitch ne donne pas") && clean());
    h1 = await rehearseHistory({ dataDir: path.join(rdir, "absent"), twitch: tw });
    check("répétition : dossier de données inaccessible signalé", !h1.ok && h1.text.includes("écrire"));

    const mount = require("../server/routes/rehearsal");
    mount.T.gap = 5;
    let foreign = [], live = false, streaming = false, sent = [], asked = [], onSend = null;
    const reply = {}, http = { send: (_, status, __, text) => Object.assign(reply, { status, text, json: null }), sendJson: (_, json) => Object.assign(reply, { status: 200, json }), fromHome: () => true, isJson: () => true };
    const r = mount({ http, home: "h", dataDir: rdir, twitch: tw, obs: { status: () => ({ streaming }) }, isLive: async () => { if (live === null) throw new Error("panne"); return live; }, log: () => {},
      pluginManager: { get: (id) => ({ status: "active", manifest: { id } }), foreignPlugins: () => foreign, askPlugin: async (...a) => { asked.push(a.join()); return { ok: false, text: "Aucun salon relié." }; },
        dispatchEvent: (type, e, ok) => { sent.push({ type, e, ok }); onSend?.(); return type === "channel.raid" ? [] : ["Alertes"]; } } });
    const act = async (a) => { await r.under["/api/repetition/"]({}, {}, a); return { ...reply }; };
    const state = () => { r.exact["/api/repetition"]({ headers: {} }, {}); return reply.json.run; };
    const over = async () => { for (let i = 0; i < 400 && state().running; i++) await new Promise((ok) => setTimeout(ok, 10)); return state(); };
    streaming = true; const no1 = await act("start"); streaming = false; live = true; const no2 = await act("start"); live = null; const no3 = await act("start"); live = false;
    check("répétition : refusée en live, et quand Twitch ne permet pas de le savoir", [no1, no2, no3].every((x) => x.status === 409) && !sent.length && state() === null);
    const two = await Promise.all([act("start"), act("start")]);
    check("répétition : une seule à la fois", two.length === 2 && (await act("start")).status === 409);
    let run = await over();
    check("répétition : le live entier, une fois, du début à la fin", sent.length === 9 && sent[0].type === "stream.online" && sent.at(-1).type === "stream.offline" && run.message === "Terminée, 1 point à voir.", JSON.stringify(run));
    check("répétition : tout est marqué « test », aucun message du chat", sent.every((x) => x.e._test === true && x.type !== "channel.chat.message") && asked.join() === "annonce-discord,verifier");
    check("répétition : fausse récompense à part, aucune action de Points de chaîne", sent.find((x) => x.e.reward).e.reward.id === "test-repetition" && sent.every((x) => x.e._rehearsal === true));
    check("répétition : dit ce que chaque étape a donné", run.steps[1].state === "warn" && run.steps.find((x) => x.id === "channel.raid").state === "none" && run.steps.find((x) => x.id === "channel.follow").detail === "Envoyé à Alertes.");
    foreign = [{ id: "tiers", name: "Outil tiers" }]; sent = []; await act("start"); run = await over();
    check("répétition : outil d'un autre auteur laissé de côté, et dit", sent.length === 9 && sent.every((x) => !x.ok("tiers") && x.ok("alertes")) && run.steps[0].detail.includes("Outil tiers"));
    foreign = [{ id: "annonce-discord", name: "Annonce Discord" }]; asked = []; sent = []; await act("start"); run = await over();
    check("répétition : Annonce Discord modifié à la main n'est pas interrogé", !asked.length && run.steps.find((x) => x.id === "discord").state === "none"); foreign = [];
    sent = []; onSend = () => { if (sent.length === 2) act("stop"); }; await act("start"); run = await over();
    check("répétition : arrêtée à la demande, la suite n'est pas jouée", sent.length === 2 && run.message === "Arrêtée." && run.steps.at(-1).state === "skip");
    sent = []; onSend = () => { if (sent.length === 3) streaming = true; }; await act("start"); run = await over();
    check("répétition : s'arrête si un vrai live commence", sent.length === 3 && run.message.includes("live a commencé") && clean());
  }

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
