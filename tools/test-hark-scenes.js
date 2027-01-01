// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests des mises en page de la scène Hark! (server/core/hark-scenes.js) : nettoyage de ce qui arrive de l'accueil,
// identifiants lisibles et uniques, noms en double refusés, overlays gardés dans la scène, suppression, limites.
//   node tools/test-hark-scenes.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createHarkScenes, cleanLayouts, MAX_ITEMS, itemFor } = require("../server/core/hark-scenes");
const { check, finish } = require("./test-lib");

const throws = (fn) => { try { fn(); return null; } catch (err) { return err.message; } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hark-scenes-"));
const hs = createHarkScenes({ dataDir: dir });

check("aucune mise en page au départ", hs.list().length === 0);
let r = hs.save({ name: "  Fin de   live ", items: [{ plugin: "chat", page: "chat.html", x: 10.4, y: 20, w: 800, h: 1000 }] });
check("ajout : identifiant lisible tiré du nom", r.layout.id === "fin-de-live" && r.layout.name === "Fin de live", JSON.stringify(r.layout));
check("ajout : overlay gardé, coordonnées entières, identifiant donné", r.layout.items[0].x === 10 && /^i[a-z0-9]+$/.test(r.layout.items[0].id));
check("ajout : écrit dans scenes-hark.json", fs.existsSync(path.join(dir, "scenes-hark.json")));
const fin = r.layout;

r = hs.save({ name: "Écran d'accueil" });
check("accents retirés de l'identifiant", r.layout.id === "ecran-d-accueil", r.layout.id);
check("nom déjà pris refusé (sans tenir compte des majuscules)", /déjà/.test(throws(() => hs.save({ name: "fin de LIVE" })) || ""));
check("nom vide refusé", !!throws(() => hs.save({ name: "   " })));
r = hs.save({ id: "nouveau-id", name: "Fin" });
check("id inconnu = nouvelle mise en page", r.layouts.length === 3 && r.layout.id === "fin");

r = hs.save({ ...fin, name: "Fin de live", items: [...fin.items, { plugin: "alertes", page: "alerts.html", x: 0, y: 0, w: 800, h: 600 }] });
check("modification : même id, gardée à sa place", r.layout.id === "fin-de-live" && r.layouts[0].items.length === 2);
check("modification : l'id de l'overlay existant est gardé", r.layout.items[0].id === fin.items[0].id);

const dirty = cleanLayouts([{ name: "A", items: [
  { plugin: "../x", page: "a.html" },
  { plugin: "chat", page: "../../config.json" },
  { plugin: "chat", page: "https://example.com/x.html" },
  { plugin: "objectifs", page: "goal.html?goal=follows", version: "Pas Bon!", x: 99999, y: -99999, w: 5, h: 999999 },
  { id: "dup1", plugin: "chat", page: "chat.html" }, { id: "dup1", plugin: "chat", page: "chat.html", hidden: 1 },
] }, { name: "A2", id: "a" }, "pas un objet", { name: "" }]);
const its = dirty[0].items;
check("nettoyage : plugin et page douteux écartés", its.length === 3 && its[0].plugin === "objectifs", JSON.stringify(its));
check("nettoyage : page avec paramètres gardée", its[0].page === "goal.html?goal=follows");
check("nettoyage : version invalide retirée", its[0].version === null);
check("nettoyage : taille mini 20 px, maxi 2 fois la scène", its[0].w === 20 && its[0].h === 2160);
check("nettoyage : overlay ramené pour qu'une partie reste dans la scène", its[0].x === 1900 && its[0].y === -2140, `${its[0].x} ${its[0].y}`);
check("nettoyage : identifiants d'overlay en double refaits", its[1].id === "dup1" && its[2].id !== "dup1" && its[2].hidden === true);
check("nettoyage : identifiant de mise en page en double refait, entrées invalides écartées", dirty.length === 2 && dirty[0].id === "a" && dirty[1].id !== "a", JSON.stringify(dirty.map((l) => l.id)));

const many = cleanLayouts([{ name: "B", items: Array.from({ length: MAX_ITEMS + 5 }, () => ({ plugin: "chat", page: "chat.html" })) }]);
check(`au plus ${MAX_ITEMS} overlays par mise en page`, many[0].items.length === MAX_ITEMS);

// Formats : vertical (1080×1920) borne les overlays à sa taille ; format inconnu = 1080p.
const fmt = cleanLayouts([{ name: "V", format: "vertical", items: [{ plugin: "chat", page: "chat.html", x: 1900, y: 1800, w: 3000, h: 4000 }] },
  { name: "X", format: "8k" }]);
check("format vertical gardé, overlay borné à 1080×1920", fmt[0].format === "vertical" && fmt[0].items[0].x === 1060 && fmt[0].items[0].y === 1800 && fmt[0].items[0].w === 2160 && fmt[0].items[0].h === 3840, JSON.stringify(fmt[0].items[0]));
check("format inconnu = 1080p", fmt[1].format === "1080p");

// « Adapter le contenu » et fond de l'aperçu.
const fit = cleanLayouts([{ name: "F", bg: { mode: "obs", scene: "Jeu", source: "Décor", opacity: 500 }, items: [
  { plugin: "compteurs", page: "counter.html", w: 1000, h: 320, fit: 1, bw: 500, bh: 160 },
  { plugin: "chat", page: "chat.html", w: 400, h: 300, bw: 1 },
] }, { name: "G", bg: { mode: "pirate" } }]);
check("adapter : fit et taille prévue gardés", fit[0].items[0].fit === true && fit[0].items[0].bw === 500 && fit[0].items[0].bh === 160);
check("adapter : taille prévue absente = taille du cadre, mini 100 px", fit[0].items[1].fit === false && fit[0].items[1].bw === 100 && fit[0].items[1].bh === 300, JSON.stringify(fit[0].items[1]));
check("fond : mode, scène, source, opacité bornée", fit[0].bg.source === "Décor" && fit[1].bg.source === "" && fit[0].bg.mode === "obs" && fit[0].bg.scene === "Jeu" && fit[0].bg.opacity === 100);
check("fond : mode inconnu = aucun", fit[1].bg.mode === "none" && fit[1].bg.opacity === 60);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
hs.setImage("ecran-d-accueil", jpeg);
check("image de fond enregistrée", hs.hasImage("ecran-d-accueil") && fs.readFileSync(hs.imagePath("ecran-d-accueil")).equals(jpeg));
check("image de fond : autre chose qu'un JPEG refusé", /JPEG/.test(throws(() => hs.setImage("ecran-d-accueil", Buffer.from("<svg>"))) || ""));
check("image de fond : mise en page inconnue refusée", /introuvable/.test(throws(() => hs.setImage("../config", jpeg)) || ""));
check("image de fond : trop lourde refusée", /lourde/.test(throws(() => hs.setImage("ecran-d-accueil", Buffer.concat([jpeg, Buffer.alloc(2 * 1024 * 1024)]))) || ""));
check("image de fond : nom douteux jamais lu", !hs.hasImage("../scenes-hark"));

// Scène automatique : une mise en page par scène d'OBS, une seule pour toutes les autres.
check("anciennes mises en page : liées à rien, la scène automatique est vide", hs.list().every((l) => !l.scenes.length && !l.fallback) && hs.forScene("Jeu") === null);
hs.save({ ...hs.get("fin"), scenes: ["Jeu", "Jeu", "", 3, "Pause"] });
hs.save({ ...hs.get("fin-de-live"), scenes: ["Pause"], fallback: true });
check("lien : la scène passe à la dernière mise en page choisie, valeurs douteuses écartées", hs.get("fin").scenes.join() === "Jeu" && hs.get("fin-de-live").scenes.join() === "Pause");
check("scène en cours : sa mise en page, sinon celle de toutes les autres", hs.forScene("Jeu").id === "fin" && hs.forScene("Pause").id === "fin-de-live" && hs.forScene("Inconnue").id === "fin-de-live" && hs.forScene(null).id === "fin-de-live");
hs.save({ ...hs.get("fin"), fallback: true });
check("une seule mise en page pour toutes les autres scènes", hs.list().filter((l) => l.fallback).map((l) => l.id).join() === "fin");
hs.save({ id: "fin", name: "Fin", items: [] });
check("enregistrement sans les liens (ancienne page ouverte) : gardés", hs.get("fin").scenes.join() === "Jeu" && hs.get("fin").fallback);
check("fichier modifié à la main : liens en double ignorés", ((l) => l[1].scenes.join() === "B" && !l[1].fallback)(cleanLayouts([{ name: "1", scenes: ["A"], fallback: true }, { name: "2", scenes: ["A", "B"], fallback: true }])));
check("« auto » reste un nom possible, sans prendre l'adresse automatique", cleanLayouts([{ name: "Auto", id: "@auto" }])[0].id === "auto");

const seen = [], late = createHarkScenes({ dataDir: dir, onAutoScene: (s) => seen.push(s) });
late.follow("Jeu"); late.follow("Pause");
check("scène automatique : sans délai, tout de suite", seen.join() === "Jeu,Pause" && late.autoScene() === "Pause");
late.setAutoDelay(5000); late.follow("Jeu");
check("scène automatique : avec un délai, l'ancienne reste en attendant", late.autoScene() === "Pause");
late.follow("Pause");
check("scène automatique : retour avant la fin du délai, sans attendre", late.autoScene() === "Pause" && seen.join() === "Jeu,Pause,Pause");
late.setAutoDelay(0);

r = hs.remove("ecran-d-accueil");
check("suppression : image de fond effacée aussi", !hs.hasImage("ecran-d-accueil") && !fs.existsSync(path.join(dir, "scenes-hark", "ecran-d-accueil.jpg")));
check("suppression", r.layouts.length === 2 && !hs.get("ecran-d-accueil") && !!hs.get("fin-de-live"));
for (let i = hs.list().length; i < 20; i++) hs.save({ name: "Scène " + i });
check("au plus 20 mises en page", /20/.test(throws(() => hs.save({ name: "Une de trop" })) || ""));

// Éditeur : déplacer, redimensionner, repères (assets/home/scene-geometry.js).
const Q = global.HarkQuad = require("../server/assets/scene/quad.js");
const bent = [0.1, 0.2, -0.1, 0, 0, 0.3, 0.05, -0.1];
const through = (m, x, y) => { const v = m.match(/-?[\d.]+(?:e-?\d+)?/g).slice(1).map(Number), w = v[3] * x + v[7] * y + v[15]; return [(v[0] * x + v[4] * y + v[12]) / w, (v[1] * x + v[5] * y + v[13]) / w]; };
const target = Q.corners({ x: 0, y: 0, w: 800, h: 400, persp: bent }), css = Q.matrix(bent, 1600, 800, 800, 400);
const got = [[0, 0], [1600, 0], [1600, 800], [0, 800]].map(([x, y]) => through(css, x, y));
check("perspective : chaque coin arrive à sa place, même avec un contenu adapté", got.every((p, i) => Math.hypot(p[0] - target[i][0], p[1] - target[i][1]) < 0.05), JSON.stringify({ got, target }));
check("perspective : à plat, abîmée ou coins croisés, rien n'est gardé", [Array(8).fill(0), [1, 2], null, "x", [NaN, 0, 0, 0, 0, 0, 0, 0], [9, 0, 0, 0, 0, 0, 0, 0], [1.5, 0, 0, 0, 0, 0, 0, 0], [0.9, 0.9, 0, 0, 0, 0, 0, 0]].every((p) => Q.clean(p) === null));
hs.remove(hs.list().at(-1).id); // une place
r = hs.save({ name: "Décor", items: [{ plugin: "chat", page: "chat.html", x: 10, y: 20, w: 800, h: 400, persp: bent }, { plugin: "chat", page: "chat.html", persp: [5, 5] }] });
check("perspective : enregistrée et relue", createHarkScenes({ dataDir: dir }).get("decor").items[0].persp.join() === bent.join() && r.layout.items[1].persp === null);
hs.remove("decor");
// Disposition « avec un jeu » (jeu capturé par OBS).
const base = { id: "aa", plugin: "chat", page: "chat.html", version: "entree", x: 10, y: 20, w: 400, h: 300, persp: bent };
r = hs.save({ name: "Jeu", items: [{ ...base, game: { x: 99999, version: null, persp: null } }, { ...base, id: "bb", game: { x: 10 } }, { ...base, id: "cc", game: "x" }] });
const [aa, bb, cc] = r.layout.items;
check("avec un jeu : place bornée, version et perspective remises à zéro, le reste comme sans jeu", aa.game.x === 1900 && aa.game.version === null && aa.game.persp === null && aa.game.w === 400 && aa.x === 10 && aa.version === "entree", JSON.stringify(aa));
check("avec un jeu : pareil que sans jeu ou abîmé, rien n'est gardé", bb.game === null && cc.game === null);
check("avec un jeu : l'overlay affiché", itemFor(aa, true).x === 1900 && itemFor(aa, false).x === 10 && itemFor(bb, true) === bb);
r = hs.save({ ...r.layout, items: r.layout.items.map(({ game, ...it }) => ({ ...it, y: 30 })) });
check("avec un jeu : gardé si une ancienne page ne l'envoie pas", r.layout.items[0].game?.x === 1900 && r.layout.items[0].y === 30, JSON.stringify(r.layout.items[0]));
r = hs.save({ ...r.layout, items: r.layout.items.map((it) => ({ ...it, game: null })) });
check("avec un jeu : retiré sur demande", r.layout.items.every((it) => it.game === null));
hs.remove(r.layout.id);
hs.save({ name: "Cadenas", items: [{ plugin: "chat", page: "chat.html", locked: true }, { plugin: "chat", page: "chat.html" }] });
check("cadenas : enregistré et relu", createHarkScenes({ dataDir: dir }).get("cadenas").items.map((i) => i.locked).join() === "true,false");
hs.remove("cadenas");
hs.remove("decor");
global.window = {};
require("../server/assets/home/scene-geometry.js");
const G = window.HarkSceneGeometry, at = (o) => [o.x, o.y, o.w, o.h].join();
const other = { id: "b", x: 1000, y: 500, w: 200, h: 100 }, lines = G.linesOf([other], 1920, 1080), it = { id: "a", x: 300, y: 200, w: 400, h: 200 };
const off = { lines, W: 1920, H: 1080, tol: 1, grid: 0 }, on = { ...off, tol: 12, grid: 20 };
check("éditeur : sans aimant, la place suit la souris", at(G.move(it, 33, 17, off)) === "333,217,400,200");
check("éditeur : avec l'aimant, collé au bord d'un autre overlay", at(G.move(it, 293, 0, on)) === "600,200,400,200");
check("éditeur : avec l'aimant, sinon la grille", at(G.move(it, 33, 17, on)) === "340,220,400,200");
check("éditeur : 40 px restent toujours dans la scène", at(G.move(it, -9999, 9999, off)) === "-360,1040,400,200");
const ends = { nw: "310,220,390,180", n: "300,220,400,180", ne: "300,220,410,180", e: "300,200,410,200", se: "300,200,410,220", s: "300,200,400,220", sw: "310,200,390,220", w: "310,200,390,200" };
for (const [dir, want] of Object.entries(ends)) check(`éditeur : poignée ${dir}, le côté d'en face ne bouge pas`, at(G.resize(it, dir, 10, 20, off)) === want, at(G.resize(it, dir, 10, 20, off)));
check("éditeur : proportions gardées depuis un coin", at(G.resize(it, "nw", -200, 0, { ...off, keep: true })) === "100,100,600,300");
check("éditeur : proportions gardées depuis un côté (centré)", at(G.resize(it, "e", 200, 0, { ...off, keep: true })) === "300,150,600,300");
check("éditeur : jamais plus petit que 20 px, sans se retourner", at(G.resize(it, "nw", 5000, 5000, off)) === "680,380,20,20");
const pulled = G.corner(it, 2, 100, 40, off);
check("éditeur : un coin tiré seul, les autres ne bougent pas", Q.corners({ ...it, persp: pulled.persp }).join(";") === "300,200;700,200;800,440;300,400", JSON.stringify(pulled));
check("éditeur : coins croisés refusés", G.corner(it, 0, 500, 300, off) === null);
check("éditeur : coin ramené à sa place, l'overlay est à plat", G.corner({ ...it, persp: pulled.persp }, 2, -100, -40, off).persp === null);
check("éditeur : la perspective suit la taille", at(Q.bounds({ x: 0, y: 0, w: 800, h: 400, persp: pulled.persp })) === "0,0,1000,480");
const shown = G.touching({ x: 600, y: 500, w: 400, h: 80 }, lines);
check("éditeur : repères montrés seulement s'ils sont touchés", shown.x.join() === "1000" && shown.y.join() === "540,500", JSON.stringify(shown));
const out = [0.1, 0, 0.1, 0, 0.1, 0, 0.1, 0], slid = { ...it, persp: out }, wide = (r) => Q.bounds({ ...slid, ...r });
check("perspective : 40 px de ce qu'on voit restent dans la scène", wide(G.move(slid, 9999, 0, { ...off, seen: Q.bounds(slid) })).x === 1880 && wide({ x: it.x + G.moveAll([slid], 9999, 0, off).dx }).x === 1880 && wide(G.fitTo({ ...slid, x: 5000 }, 1.5, 1.5, 1920, 1080)).x <= 1880);
const edge = require("../server/core/hark-scenes").cleanLayouts([{ id: "a", name: "A", items: [{ plugin: "chat", page: "chat.html", x: 1900, y: 0, w: 400, h: 200, persp: out }] }])[0].items[0];
check("perspective : pareil à l'enregistrement", Q.bounds(edge).x === 1900, JSON.stringify(edge));
const three = [{ x: 0, y: 0, w: 100, h: 50 }, { x: 500, y: 100, w: 200, h: 100 }, { x: 150, y: 300, w: 100, h: 50 }];
const moved = (d, list = three) => list.map((i, n) => `${i.x + d[n].dx},${i.y + d[n].dy}`).join(" ");
check("plusieurs : cadre de l'ensemble", at(G.union(three)) === "0,0,700,350");
check("plusieurs : aligner entre eux", moved(G.align(three, "right", G.union(three))) === "600,0 500,100 600,300" && moved(G.align(three, "middle", G.union(three))) === "0,150 500,125 150,150");
check("plusieurs : espacer régulièrement, bords gardés", moved(G.spread(three, "x")) === "0,0 500,100 250,300" && moved(G.spread(three, "y")) === "0,0 500,125 150,300");
check("plusieurs : l'ensemble s'aimante, et chacun garde 40 px dans la scène", JSON.stringify(G.moveAll(three, 295, 0, on)) === '{"dx":300,"dy":0}' && JSON.stringify(G.moveAll(three, -9999, 0, off)) === '{"dx":-60,"dy":0}');
check("plusieurs : cadre tracé, seulement ceux qui sont entièrement dedans", G.within(three, { x: 0, y: 0, w: 260, h: 360 }).length === 2);
check("autre format : même proportion, taille à l'échelle", at(G.fitTo(it, 2 / 3, 2 / 3, 1280, 720)) === "200,133,267,133" && at(G.fitTo({ ...it, x: -385 }, 1, 1, 1920, 1080)) === "-385,200,400,200");
check("plusieurs : après un alignement, 40 px restent visibles", at({ ...it, ...G.hold({ ...it, x: -500 }, 1920, 1080) }) === "-360,200,400,200" && wide(G.hold({ ...slid, x: 1900 }, 1920, 1080)).x === 1880);
// Modèle de départ d'une version verticale : hors des zones que le téléphone recouvre.
const V = (list) => G.vertical(list.map(([plugin, w, h, more]) => ({ plugin, w, h, ...more }))), S = G.SAFE;
const inSafe = (p) => p.x >= S.x && p.y >= S.y && p.x + p.w <= S.x + S.w && p.y + p.h <= S.y + S.h;
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
const badges = Array.from({ length: 5 }, () => ["badges-twitch", 540, 190]);
const full = V([["chat", 520, 680], ["alertes", 800, 600], ["fin-de-live", 1920, 1080, { full: true }], ...badges, ["objectifs", 800, 120], ["raids", 1200, 520], ["inconnu", 300, 100]]);
const [vChat, vAlert, vEnd, ...vRest] = full, vInfo = [...vRest.slice(0, 6), vRest[7]], vRaid = vRest[6];
check("modèle vertical : tout dans la zone libre, le générique en plein écran", [vChat, vAlert, ...vRest].every(inSafe) && at(vEnd) === "0,0,1080,1920", JSON.stringify(full));
check("modèle vertical : les infos en haut, les alertes au milieu, le chat en bas", vInfo.every((p) => p.y + p.h <= vAlert.y && p.y + p.h <= vRaid.y) && vAlert.y + vAlert.h <= vChat.y && vRaid.y + vRaid.h <= vChat.y);
check("modèle vertical : ce qui reste à l'écran ne se chevauche pas", vInfo.every((a, i) => vInfo.every((b, j) => i === j || apart(a, b))));
check("modèle vertical : proportions gardées, le chat prend la largeur", [vAlert, ...vRest].every((p) => p.fit && Math.abs(p.w / p.h - p.bw / p.bh) < 0.1) && !vChat.fit && vChat.w === S.w);
check("modèle vertical : beaucoup d'overlays, ils tiennent encore", V(Array.from({ length: 12 }, () => ["badges-twitch", 540, 190]).concat([["alertes", 800, 600], ["chat", 800, 1000]])).every(inSafe));
check("modèle vertical : un overlay masqué ne prend la place de personne", at(V([["badges-twitch", 540, 190, { hidden: true }], ["badges-twitch", 540, 190]])[1]) === at(V([["badges-twitch", 540, 190]])[0]) && V([]).length === 0);
const pile = [{ ...it, id: "1" }, { ...it, id: "2" }, other, { ...it, id: "3" }];
check("éditeur : un nouveau clic descend dans la pile, puis repart du dessus", ["3", "2", "1"].map((id) => G.below(pile, id, 400, 300).id).join() === "2,1,3" && G.below(pile, "b", 1100, 550) === null);

// Version verticale : une mise en page rattachée à l'horizontale, qui suit ses liens, son nom et sa suppression.
const vdir = fs.mkdtempSync(path.join(os.tmpdir(), "hark-scenes-v-")), vs = createHarkScenes({ dataDir: vdir });
const main = vs.save({ name: "Jeu", scenes: ["Partie"], items: [{ id: "aa", plugin: "chat", page: "chat.html", x: 1500, y: 0, w: 400, h: 900 }] }).layout;
r = vs.save({ name: "peu importe", of: main.id, format: "1080p", scenes: ["Pause"], fallback: true, items: [{ id: "aa", plugin: "chat", page: "chat.html", x: 40, y: 1200, w: 1000, h: 600 }] });
const vert = r.layout;
check("verticale : rattachée, en 1080×1920, nommée d'après l'horizontale, sans lien à elle", vert.of === "jeu" && vert.id === "jeu-vertical" && vert.format === "vertical" && vert.name === "Jeu (vertical)" && !vert.scenes.length && !vert.fallback, JSON.stringify(vert));
check("verticale : ses places sont à elle", vs.get("jeu").items[0].x === 1500 && vs.verticalOf(main).items[0].y === 1200);
check("verticale : jamais choisie pour une scène d'OBS, l'horizontale oui", vs.forScene("Partie").id === "jeu" && vs.forScene("Pause") === null && vs.verticalOf(null) === null);
check("verticale : une seule, et pas de verticale d'une verticale", /déjà/.test(throws(() => vs.save({ name: "x", of: "jeu" })) || "") && !!throws(() => vs.save({ name: "x", of: vert.id })) && !!throws(() => vs.save({ name: "x", of: "absente" })));
check("verticale : l'horizontale ne peut plus devenir verticale", /verticale/.test(throws(() => vs.save({ ...main, format: "vertical" })) || "") && vs.get("jeu").format === "1080p");
r = vs.save({ id: vert.id, name: "Autre", items: [] });
check("verticale : reste rattachée même si une page ne l'envoie pas", r.layout.of === "jeu" && r.layout.name === "Jeu (vertical)" && r.layout.format === "vertical");
r = vs.save({ ...main, name: "Partie en cours" });
check("verticale : son nom suit celui de l'horizontale, pas son adresse", vs.get(vert.id).name === "Partie en cours (vertical)" && r.layouts.length === 2);
vs.save({ name: "Debout", format: "vertical" });
check("verticale : pas de version verticale d'une mise en page déjà verticale", /déjà verticale/.test(throws(() => vs.save({ name: "x", of: "debout" })) || ""));
for (let i = 2; i < 20; i++) vs.save({ name: "M " + i });
check("verticale : ne compte pas dans les 20 mises en page", /20/.test(throws(() => vs.save({ name: "Trop" })) || "") && vs.save({ name: "x", of: "m-19" }).layout.of === "m-19" && vs.list().length === 22);
vs.setImage(vert.id, jpeg);
r = vs.remove("jeu");
check("verticale : supprimée avec l'horizontale, image comprise", !r.layouts.some((l) => l.id.startsWith("jeu")) && !vs.hasImage(vert.id));
r = vs.remove("m-19-vertical");
check("verticale : supprimée seule, l'horizontale reste", r.layouts.some((l) => l.id === "m-19") && !vs.verticalOf(vs.get("m-19")));
const lost = cleanLayouts([{ id: "v", name: "Seule", of: "partie", format: "vertical", scenes: ["A"] }, { id: "a", name: "A" }, { id: "b", name: "B", of: "a", format: "vertical" }, { id: "c", name: "C", of: "a", format: "vertical" }]);
check("fichier modifié à la main : verticale sans horizontale ou en double, gardée comme mise en page ordinaire", lost.map((l) => l.of).join() === ",,a," && lost[0].scenes.join() === "A" && lost[3].name === "C", JSON.stringify(lost.map((l) => [l.id, l.of])));
fs.rmSync(vdir, { recursive: true, force: true });

fs.rmSync(dir, { recursive: true, force: true });
finish();
