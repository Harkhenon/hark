// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Jeu capturé par OBS : hark.lua note dans le fichier « jeu-capture », à côté de server.js, ce que montrent les sources
// de capture (obs-websocket ne transmet pas cette information). Lancé autrement que par OBS, Hark! ne l'a pas.
// Les captures de jeu comptent d'office ; celles de fenêtre et d'écran, si le streamer les coche (game-sources.json).
// Un jeu est annoncé dès qu'un second relevé le confirme (environ 1 s après OBS). Une capture lâche et reprend souvent
// (Alt+Tab, écran de chargement) : il n'est terminé que s'il ne revient pas, ou tout de suite si son programme est fermé. Déjà là quand Hark! démarre (relancé en
// pleine partie : hark.lua efface celui d'un ancien OBS avant de lancer Hark!) : annoncé tout de suite. Aucune erreur d'ici ne doit remonter au serveur.

const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { readJson, writeJson } = require("./files");

const FILE = "jeu-capture";
const CHOICES = "game-sources.json"; // dans le dossier des données
const MAX_BYTES = 65536;
const KINDS = ["game", "window", "screen"]; // dans l'ordre de préférence
const READ_EVERY = 500;
const START_AFTER = 400; // un relevé de confirmation (un peu moins que READ_EVERY : la minuterie n'est pas exacte)
const END_AFTER = 10000; // et absent ce temps-là pour être terminé, si son programme tourne encore (ou si on ne sait pas)

const clean = (s) => s.replace(/[\u0000-\u001f\u007f\ufffd]/g, " ").trim().slice(0, 200);

// Contenu du fichier : { captures: [{ name, kind, known, shown, on, since, exe, title }] }, ou undefined s'il est incomplet
// ou inattendu. known : OBS dit quel programme est accroché. on : la capture montre quelque chose (voir hark.lua).
function parseGame(text) {
  const lines = String(text).split("\n");
  if (lines[0] === "hark-jeu 1" && lines[4] === "fin") {
    // Script d'avant la 0.8.6, encore ouvert dans OBS : le jeu seulement, sans la liste des sources.
    const title = clean(lines[2]), exe = clean(lines[1]) || title;
    return exe ? { old: true, captures: [{ name: "", kind: "game", known: true, shown: true, on: true, since: 0, exe, title }] } : undefined;
  }
  const end = lines.indexOf("fin");
  if (lines[0] !== "hark-jeu 2" || end < 0) return undefined;
  const captures = [];
  for (const line of lines.slice(1, end)) {
    const [kind, known, shown, on, since, name, exe, title] = line.split("\t");
    if (title === undefined || !KINDS.includes(kind) || !clean(name)) continue;
    captures.push({ name: clean(name), kind, known: known === "1", shown: shown === "1", on: on === "1", since: (Number(since) || 0) * 1000, exe: clean(exe) || clean(title), title: clean(title) });
  }
  return { captures };
}

// Ce qu'écrit un programme, "" s'il manque ou échoue.
const output = (file, args) => new Promise((resolve) => execFile(file, args, { windowsHide: true, timeout: 10000, maxBuffer: 8 * 1024 * 1024 }, (err, text) => resolve(err ? "" : String(text))));

// Linux (X11) : OBS donne la classe de la fenêtre, souvent différente du programme (« steam_app_620 » avec Proton). Le
// serveur d'affichage, lui, sait à quel programme est chaque fenêtre ; xprop le demande (absent : []).
async function windowPrograms(name, run = (args) => output("xprop", args)) {
  const ids = ((await run(["-root", "_NET_CLIENT_LIST"])).match(/0x[0-9a-f]+/gi) || []).slice(0, 200);
  const found = new Set();
  for (const id of ids) {
    const text = await run(["-id", id, "WM_CLASS", "_NET_WM_PID"]);
    const classes = [...(/^WM_CLASS\(.*?\) = (.*)$/m.exec(text)?.[1] || "").matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].toLowerCase());
    const pid = Number(/^_NET_WM_PID\(.*?\) = (\d+)$/m.exec(text)?.[1]);
    if (pid > 1 && classes.includes(name)) found.add(pid);
  }
  return [...found];
}

// Numéros des programmes ouverts qui portent ce nom ; [] si on ne peut pas savoir (macOS, nom de fenêtre au lieu d'un programme).
// Environ une demi-seconde sous Windows : demandé une seule fois par jeu, sans attendre la réponse.
async function findPrograms(exe) {
  const name = exe.toLowerCase();
  if (process.platform === "win32") {
    const out = await output(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tasklist.exe"), ["/FO", "CSV", "/NH"]);
    return out.split("\n").map((l) => /^"([^"]+)","(\d+)"/.exec(l)).filter((m) => m && m[1].toLowerCase() === name).map((m) => Number(m[2]));
  }
  if (process.platform !== "linux") return [];
  // Un jeu isolé (Flatpak) annonce un numéro qui n'est pas le sien ici : gardé seulement s'il existe.
  const owners = (await windowPrograms(name)).filter((pid) => !isClosed(pid));
  if (owners.length) return owners;
  const steam = /^steam_app_(\d+)$/.exec(name)?.[1]; // jeu lancé par Steam : son numéro est dans son environnement
  const found = [];
  for (const pid of await fs.promises.readdir("/proc")) {
    if (!/^\d+$/.test(pid)) continue;
    // Le premier mot de la commande : chemin Linux, ou Windows pour un jeu lancé par Proton.
    const cmd = await fs.promises.readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "");
    if (cmd.split("\0")[0].split(/[\\/]/).pop().toLowerCase() === name) found.push(Number(pid));
    else if (steam && (await fs.promises.readFile(`/proc/${pid}/environ`, "utf8").catch(() => "")).split("\0").includes("SteamAppId=" + steam)) found.push(Number(pid));
  }
  return found;
}

// Seul « ce programme n'existe pas » compte : un refus d'accès (jeu lancé en administrateur) veut dire qu'il tourne.
function isClosed(pid) {
  try { process.kill(pid, 0); return false; } catch (err) { return err.code === "ESRCH"; }
}

// Choix enregistrés : au plus 200, les plus récents.
const cleanChoices = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {})
  .filter(([name, on]) => name && typeof on === "boolean").map(([name, on]) => [clean(name), on]).slice(-200));

function createGameWatch({ serverDir, choices = null, enabled, log = () => {}, onChange = () => {}, now = Date.now, find = findPrograms, closed = isClosed }) {
  const file = path.join(serverDir, FILE);
  let current = null; // { exe, title, since } ; since : quand hark.lua l'a noté, donc le même si Hark! est relancé
  let seen = { key: "", since: 0 }; // dernier relevé, et depuis quand il ne change plus
  let programs = []; // numéros du programme du jeu en cours ; vide : inconnus
  let timer = null;
  let captures = null; // null : inconnues (OBS n'a pas lancé Hark!, ou script d'avant la 0.8.6)
  let chosen = cleanChoices((choices && readJson(choices, null))?.sources); // nom de la source -> compte ou non ; absente : selon son genre

  const counts = (c) => (Object.hasOwn(chosen, c.name) ? chosen[c.name] : c.kind === "game");

  // Jeu noté par hark.lua, null s'il n'y en a pas, undefined si on ne peut pas savoir (on attend le relevé suivant).
  function read() {
    const r = readFile();
    if (r === undefined) return undefined;
    captures = r && !r.old ? r.captures : null;
    return r ? pick(r.captures) : null;
  }

  // Le jeu parmi les captures qui comptent. Plusieurs à la fois : celui en cours, sinon jeu, puis fenêtre, puis écran.
  function pick(list) {
    const found = list.filter((c) => c.on && counts(c))
      .map((c) => ({ exe: c.exe || c.name, title: c.exe ? c.title : c.name, since: c.since, loose: !c.known, rank: KINDS.indexOf(c.kind) }))
      .sort((a, b) => a.rank - b.rank);
    const same = current && found.find((g) => g.exe.toLowerCase() === current.exe.toLowerCase());
    return same || found[0] || null;
  }

  function readFile() {
    let fd;
    try { fd = fs.openSync(file, "r"); } catch (err) { return err.code === "ENOENT" ? null : undefined; }
    try {
      const buf = Buffer.alloc(MAX_BYTES);
      return parseGame(buf.toString("utf8", 0, fs.readSync(fd, buf, 0, MAX_BYTES, 0)));
    } catch { return undefined; } finally { try { fs.closeSync(fd); } catch {} }
  }

  function announced(g) {
    let since = g.since;
    if (!since) try { since = Math.round(fs.statSync(file).mtimeMs); } catch { since = now(); }
    return { exe: g.exe, title: g.title, since, known: !g.loose }; // known : OBS a dit quel programme c'est
  }

  function change(next) {
    if (current) log(`Jeu terminé : ${current.exe}.`);
    current = next;
    programs = [];
    if (next) find(next.exe).then((pids) => { if (current === next) programs = pids; }, () => {});
    if (next) log(`Jeu détecté : ${next.exe}.`);
    onChange(current);
  }

  function tick() {
    try {
      const g = read();
      if (g === undefined) return;
      const key = g ? g.exe.toLowerCase() : "";
      if (key !== seen.key) seen = { key, since: now() };
      const currentKey = current ? current.exe.toLowerCase() : "";
      if (key === currentKey) {
        if (g) current.title = g.title; // certains jeux changent le titre de leur fenêtre
        return;
      }
      // Jeu lâché alors qu'une capture sans programme connu (écran…) tourne aussi : il a le temps de revenir.
      const wait = g && !(current && g.loose) ? START_AFTER : END_AFTER;
      const over = !!programs.length && programs.every(closed); // jeu fermé, pas seulement lâché : il ne reviendra pas
      if (now() - seen.since >= (over ? Math.min(wait, START_AFTER) : wait)) change(g ? announced(g) : null);
    } catch (err) {
      try { log("Détection du jeu :", err.message); } catch {}
    }
  }

  return {
    start() {
      if (!enabled || timer) return;
      const already = read();
      if (already) {
        seen = { key: already.exe.toLowerCase(), since: now() };
        try { change(announced(already)); } catch {}
      }
      timer = setInterval(tick, READ_EVERY);
      timer.unref?.();
    },
    stop() { clearInterval(timer); timer = null; },
    tick,
    status: () => ({ available: !!enabled, game: current && { ...current }, captures: enabled && captures ? captures.map((c) => ({ ...c, counts: counts(c) })) : null }),
    // Sources qui comptent comme un jeu : { nom: true | false }. Appliqué tout de suite.
    choose(sources) {
      const next = cleanChoices({ ...chosen, ...cleanChoices(sources) });
      writeJson(choices, { sources: next });
      chosen = next;
      if (!enabled) return;
      const g = read();
      if (g === undefined) return;
      seen = { key: g ? g.exe.toLowerCase() : "", since: now() };
      if (seen.key !== (current ? current.exe.toLowerCase() : "")) change(g ? announced(g) : null);
    },
  };
}

module.exports = { createGameWatch, parseGame, findPrograms, windowPrograms, isClosed, FILE, CHOICES, START_AFTER, END_AFTER };
