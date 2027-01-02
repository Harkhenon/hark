// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests de la détection du jeu (server/core/game.js) : fichier écrit par hark.lua, délais avant l'annonce et la fin,
// fichiers abîmés, et aucune erreur qui remonte au serveur.
//   node tools/test-game.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { createGameWatch, parseGame, findPrograms, windowPrograms, isClosed, FILE } = require("../server/core/game");
const { check, finish } = require("./test-lib");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hark-jeu-"));
const file = path.join(dir, FILE);
const text = (exe, title = "Titre", cls = "Classe") => ["hark-jeu 1", exe, title, cls, "fin", ""].join("\n");
const put = (t) => fs.writeFileSync(file, t);
const drop = () => fs.rmSync(file, { force: true, recursive: true });

let clock = 1000000;
let events = [], logs = [];
const make = (extra = {}) => createGameWatch({ serverDir: dir, enabled: true, log: (...a) => logs.push(a.join(" ")), onChange: (g) => events.push(g && g.exe), now: () => clock, find: async () => [], ...extra });
let w = make();
const run = (s) => { for (let i = 0; i < s * 2; i++) { clock += 500; w.tick(); } };

run(30);
check("aucun jeu : rien n'est annoncé", events.length === 0 && w.status().game === null);

put(text("eldenring.exe", "ELDEN RING™"));
run(0.5);
check("premier relevé du jeu : pas encore annoncé", events.length === 0);
run(0.5);
check("second relevé, une demi-seconde après : annoncé une fois", events.join() === "eldenring.exe" && w.status().game.title === "ELDEN RING™", events);
run(60);
check("le jeu continue : pas de nouvelle annonce", events.length === 1);

drop(); run(9); put(text("eldenring.exe")); run(10);
check("Alt+Tab de 9 s : ni fin, ni nouvelle annonce", events.length === 1, events);
put(text("EldenRing.exe", "Autre titre")); run(10);
check("titre de la fenêtre changé : suivi sans annonce", events.length === 1 && w.status().game.title === "Autre titre");

put(text("hades2.exe")); run(1);
check("autre jeu : annoncé à la place en 1 s", events.join() === "eldenring.exe,hades2.exe", events);
drop(); run(11);
check("jeu quitté : terminé après le délai", events.length === 3 && events[2] === null && w.status().game === null, events);
check("journal : le programme, jamais le titre de la fenêtre", logs.some((l) => l.includes("eldenring.exe")) && !logs.some((l) => /ELDEN RING|titre/i.test(l)), logs);

// Va-et-vient rapide entre deux fenêtres : rien n'est annoncé.
events = [];
for (let i = 0; i < 10; i++) { put(text(i % 2 ? "a.exe" : "b.exe")); run(0.5); }
check("va-et-vient rapide : rien n'est annoncé", events.length === 0, events);
drop(); run(30);

// Fichiers abîmés ou illisibles : ignorés.
put(text("jeu.exe")); run(8); events = [];
for (const bad of ["", "hark-jeu 1\njeu.exe\nTit", "n'importe quoi", text("autre.exe").replace("hark-jeu 1", "hark-jeu 9"), "x".repeat(100000), text("", "")]) { put(bad); run(30); }
check("fichier abîmé : le jeu en cours est gardé", events.length === 0 && w.status().game?.exe === "jeu.exe", events);
drop(); fs.mkdirSync(file); run(30);
check("dossier à la place du fichier : ignoré", events.length === 0);
drop();

const one = (t) => parseGame(t).captures[0];
check("caractères de contrôle retirés", one(text("a\u0007b.exe", "T\u0000\u001b[31m")).exe === "a b.exe" && !/[\u0000-\u001f]/.test(one(text("a.exe", "T\u0000\u001b[31m")).title));
check("texte trop long : coupé", one(text("a.exe", "t".repeat(280))).title.length === 200);
check("sans nom de programme : le titre le remplace", one(text("", "Jeu")).exe === "Jeu");

// Une erreur ailleurs (journal, pages ouvertes) ne remonte pas.
w = make({ onChange: () => { throw new Error("boum"); }, log: () => { throw new Error("journal"); } });
put(text("jeu.exe"));
let thrown = null;
try { run(30); } catch (err) { thrown = err; }
check("erreur pendant l'annonce : le serveur continue", !thrown, thrown);

// Hark! relancé en pleine partie : le jeu est là tout de suite, avec la même heure (la notification ne revient pas).
put(text("jeu.exe", "Jeu")); events = [];
w = make(); run(1); const since = w.status().game.since;
w = make(); events = []; w.start(); w.stop();
check("jeu déjà là au démarrage : annoncé tout de suite, même heure qu'avant", events.join() === "jeu.exe" && w.status().game.since === since, JSON.stringify([events, w.status(), since]));
run(5);
check("jeu déjà là au démarrage : pas annoncé deux fois", events.length === 1, events);
drop(); w = make(); events = []; w.start(); w.stop();
check("pas de jeu au démarrage : rien", events.length === 0 && w.status().game === null);
put(text("jeu.exe"));

// Toutes les captures (hark.lua depuis la 0.8.6) : genre, programme connu, visible, compte, depuis quand, nom, programme, titre.
drop();
const choices = path.join(dir, "game-sources.json");
const cap = (kind, known, on, name, exe = "", title = "", at = 5000) => [kind, +known, +on, +on, on ? at : 0, name, exe, title].join("\t");
const list = (...lines) => ["hark-jeu 2", ...lines, "fin", ""].join("\n");
const G = (on, exe = "jeu.exe") => cap("game", true, on, "Capture de jeu", on ? exe : "", on ? "Mon jeu" : "");
const F = (on, title = "Page") => cap("window", true, on, "Fenêtre", on ? "firefox" : "", on ? title : "");
const E = (on) => cap("screen", false, on, "Écran");
events = []; w = make({ choices });
put(list(G(false), F(true), E(true))); run(15);
check("fenêtre et écran pas cochés : pas de jeu", events.length === 0 && w.status().captures.map((c) => c.counts).join() === "true,false,false", w.status());
put(list(G(true), F(true), E(true))); run(1);
check("capture de jeu : compte d'office, avec l'heure notée par OBS", events.join() === "jeu.exe" && w.status().game.since === 5000000 && w.status().game.title === "Mon jeu", w.status());
w.choose({ "Capture de jeu": false });
check("source décochée : le jeu est terminé tout de suite", events.length === 2 && events[1] === null, events);
w.choose({ "Écran": true });
check("écran coché et à l'antenne : en jeu, sous le nom de la source", events[2] === "Écran" && w.status().game.title === "Écran", events);
put(list(G(true), F(true), E(false))); run(9);
check("écran masqué : le délai de fin s'applique aussi", w.status().game !== null); run(2);
check("écran masqué plus longtemps : terminé", w.status().game === null);
w.choose({ "Fenêtre": true }); events = [];
put(list(G(true), F(true, "Autre page"), E(false))); run(5);
check("fenêtre : son titre change, pas d'annonce", events.length === 0 && w.status().game.title === "Autre page", w.status());
check("choix gardés après un redémarrage", make({ choices }).status().captures === null && (() => { const n = make({ choices }); n.tick(); return n.status().captures.map((c) => c.counts).join() === "false,true,true"; })());
w.choose({ "Capture de jeu": true, "Fenêtre": false }); put(list(G(true), F(false), E(true))); run(1); events = [];
put(list(G(false), F(false), E(true))); run(8); put(list(G(true), F(false), E(true))); run(5);
check("Alt+Tab avec un écran coché : pas d'annonce", events.length === 0, events);
events = []; put(list("n'importe quoi", "game\t1", cap("autre", true, true, "X", "x.exe"))); run(1);
check("lignes inattendues : ignorées", w.status().captures.length === 0);
put(list(G(true)).replace("fin\n", "")); w.tick();
check("liste coupée : ignorée", w.status().captures.length === 0);
w.choose({ a: "oui", b: 3, "": true }); w.choose(null);
check("choix inattendus : ignorés", !/"a"|"b"|"":/.test(fs.readFileSync(choices, "utf8")), fs.readFileSync(choices, "utf8"));
drop(); w.tick();
check("script d'OBS arrêté ou plus ancien : liste inconnue", w.status().captures === null);

w = make({ enabled: false });
w.start();
check("lancé sans OBS : détection indisponible", w.status().available === false && w.status().game === null);

// Jeu fermé (son programme n'existe plus) : terminé tout de suite. Encore ouvert : il a le temps de revenir.
(async () => {
  const wait = () => new Promise((r) => setImmediate(r));
  let dead = new Set(), asked = 0;
  const open = async (pids) => {
    drop(); dead = new Set(); asked = 0; events = [];
    w = make({ choices: null, find: async () => { asked++; return pids; }, closed: (pid) => dead.has(pid) });
    put(text("jeu.exe")); run(1); await wait();
  };
  await open([10, 11]);
  drop(); run(9); put(text("jeu.exe")); run(1);
  check("Alt+Tab, programme encore ouvert : pas de fin", events.join() === "jeu.exe", events);
  dead.add(10); drop(); run(5);
  check("un de ses programmes tourne encore : le délai reste", events.length === 1, events);
  put(text("jeu.exe")); run(1); dead.add(11); run(5);
  check("programme fermé mais encore capturé : pas de fin", events.length === 1, events);
  drop(); run(1);
  check("jeu fermé : terminé en 1 s", events.length === 2 && events[1] === null, events);
  check("programme cherché une seule fois par jeu", asked === 1, asked);
  await open([]); drop(); run(9);
  check("programme inconnu : le délai reste", events.length === 1, events); run(2);
  check("programme inconnu : terminé après le délai", events.length === 2, events);
  await open([10]); dead.add(10); put(text("autre.exe")); run(1); await wait(); dead.clear(); drop(); run(5);
  check("autre jeu : c'est son programme qui compte", events.join() === "jeu.exe,autre.exe", events);
  drop(); events = []; w = make({ find: async () => { throw new Error("boum"); } }); put(text("jeu.exe")); run(1); await wait(); drop(); run(11);
  check("recherche impossible : le délai s'applique", events.length === 2, events);

  // Linux : programme d'une fenêtre, d'après les réponses de xprop.
  const windows = {
    "0x1a": 'WM_CLASS(STRING) = "steam_app_620", "steam_app_620"\n_NET_WM_PID(CARDINAL) = 4242\n',
    "0x2b": 'WM_CLASS(STRING) = "instance", "Mon \\"Jeu\\" Unity"\n_NET_WM_PID(CARDINAL) = 77\n',
    "0x3c": 'WM_CLASS(STRING) = "sansnumero", "SansNumero"\n_NET_WM_PID:  not found.\n',
  };
  const xprop = async (args) => (args[0] === "-root" ? `_NET_CLIENT_LIST(WINDOW): window id # ${Object.keys(windows).join(", ")}\n` : windows[args[1]]);
  check("Linux : programme de la fenêtre Proton", (await windowPrograms("steam_app_620", xprop)).join() === "4242");
  check("Linux : les deux noms de la classe comptent", (await windowPrograms("instance", xprop)).join() === "77");
  check("Linux : fenêtre sans numéro, inconnue ou xprop absent, rien", !(await windowPrograms("sansnumero", xprop)).length && !(await windowPrograms("autre", xprop)).length && !(await windowPrograms("x", async () => "")).length);
  if (process.platform === "linux") {
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore", env: { ...process.env, SteamAppId: "99887766" } });
    await new Promise((r) => setTimeout(r, 300));
    check("Linux : jeu Steam retrouvé par son numéro", (await findPrograms("steam_app_99887766")).join() === String(child.pid) && !(await findPrograms("steam_app_9988776")).length);
    child.kill("SIGKILL");
  }

  // Avec un vrai programme.
  if (process.platform === "win32" || process.platform === "linux") {
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
    const pids = await findPrograms(path.basename(process.execPath).toUpperCase());
    check("vrai programme : trouvé par son nom", pids.includes(child.pid) && !isClosed(child.pid), pids);
    await new Promise((r) => { child.on("exit", r); child.kill("SIGKILL"); });
    await new Promise((r) => setTimeout(r, 200));
    check("vrai programme : vu comme fermé", isClosed(child.pid));
    check("programme absent : rien", (await findPrograms("hark-introuvable.exe")).length === 0);
  }

  fs.rmSync(dir, { recursive: true, force: true });
  finish();
})();
