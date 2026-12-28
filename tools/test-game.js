// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests de la détection du jeu (server/core/game.js) : fichier écrit par hark.lua, délais avant l'annonce et la fin,
// fichiers abîmés, et aucune erreur qui remonte au serveur.
//   node tools/test-game.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createGameWatch, parseGame, FILE } = require("../server/core/game");
const { check, finish } = require("./test-lib");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hark-jeu-"));
const file = path.join(dir, FILE);
const text = (exe, title = "Titre", cls = "Classe") => ["hark-jeu 1", exe, title, cls, "fin", ""].join("\n");
const put = (t) => fs.writeFileSync(file, t);
const drop = () => fs.rmSync(file, { force: true, recursive: true });

let clock = 1000000;
let events = [], logs = [];
const make = (extra = {}) => createGameWatch({ serverDir: dir, enabled: true, log: (...a) => logs.push(a.join(" ")), onChange: (g) => events.push(g && g.exe), now: () => clock, ...extra });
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

check("caractères de contrôle retirés", parseGame(text("a\u0007b.exe", "T\u0000\u001b[31m")).exe === "a b.exe" && !/[\u0000-\u001f]/.test(parseGame(text("a.exe", "T\u0000\u001b[31m")).title));
check("texte trop long : coupé", parseGame(text("a.exe", "t".repeat(280))).title.length === 200);
check("sans nom de programme : le titre le remplace", parseGame(text("", "Jeu")).exe === "Jeu");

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

w = make({ enabled: false });
w.start();
check("lancé sans OBS : détection indisponible", w.status().available === false && w.status().game === null);

fs.rmSync(dir, { recursive: true, force: true });
finish();
