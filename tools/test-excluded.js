// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests des bots et pseudos exclus (server/core/excluded.js) : nettoyage, reprise de la liste de Jeux, enregistrement,
// historique des lives, sauvegarde, et vrai plugin prévenu en direct (hark.excluded).
//   node tools/test-excluded.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createExcluded, cleanNames, COMMON, FILE } = require("../server/core/excluded");
const { createLiveHistory } = require("../server/core/live-history");
const { createBackup } = require("../server/core/backup");
const { createPluginManager } = require("../server/core/plugins");
const { check, finish, until, interrupted } = require("./test-lib");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-exclus-"));
const folder = (name) => { const d = path.join(tmp, name); fs.mkdirSync(d, { recursive: true }); return d; };

(async () => {
  check("nettoyage : virgules, lignes, @, doublons", cleanNames(" @Nightbot, nightbot;Léa\n\n  @@Max ").join() === "Nightbot,Léa,Max");
  check("nettoyage : valeurs étranges sans erreur", [null, 3, {}, [null, 5, {}], ""].every((v) => cleanNames(v).length === 0));
  check("nettoyage : 200 pseudos au plus, 50 caractères chacun", cleanNames(Array.from({ length: 500 }, (_, i) => "n" + i)).length === 200 && cleanNames("a".repeat(900))[0].length === 50);

  let dir = folder("neuf");
  let x = createExcluded({ dataDir: dir });
  check("premier lancement : bots courants, enregistrés", x.list().join() === COMMON.join() && fs.existsSync(path.join(dir, FILE)));
  check("majuscules et @ sans importance", x.has("NIGHTBOT") && x.has("@nightbot") && !x.has("night") && !x.has("", null, undefined));
  check("un seul des noms suffit", x.has("inconnu", "Nightbot"));

  dir = folder("ancien");
  fs.mkdirSync(path.join(dir, "plugins", "jeux"), { recursive: true });
  fs.writeFileSync(path.join(dir, "plugins", "jeux", "settings.json"), JSON.stringify({ ignored: "Nightbot, @MonBot" }));
  x = createExcluded({ dataDir: dir });
  check("« Bots ignorés » de Jeux repris, sans doublon", x.has("monbot") && x.list().length === COMMON.length + 1, x.list());

  let told = null;
  x = createExcluded({ dataDir: dir, onChange: (l) => { told = l; } });
  x.set("");
  check("liste vidée : prise en compte et annoncée", !x.has("nightbot") && told.length === 0);
  x = createExcluded({ dataDir: dir });
  check("liste vidée : les bots courants et ceux de Jeux ne reviennent pas", x.list().length === 0);
  fs.writeFileSync(path.join(dir, FILE), "{abîmé");
  check("fichier abîmé : Hark! démarre avec les bots courants", createExcluded({ dataDir: dir }).has("nightbot"));
  x = createExcluded({ dataDir: dir });
  fs.rmSync(path.join(dir, FILE));
  fs.mkdirSync(path.join(dir, FILE + ".tmp"));
  let failed = false;
  try { x.set("Autre"); } catch { failed = true; }
  check("écriture impossible : erreur, l'ancienne liste reste", failed && x.has("nightbot") && !x.has("autre"));

  // --- Historique des lives et sauvegarde
  dir = folder("lives");
  x = createExcluded({ dataDir: dir });
  let at = Date.now();
  const start = new Date(at).toISOString();
  const twitch = { user: () => ({ id: "1" }), receives: () => true, helix: async (m, p) => (p.startsWith("/streams") ? { data: [{ id: "9", user_id: "1", type: "live", started_at: start, viewer_count: 5, title: "", game_name: "" }] } : { total: 10 }) };
  const history = createLiveHistory({ dataDir: dir, twitch, log: () => {}, now: () => at, isExcluded: (...n) => x.has(...n) });
  await history.poll();
  for (const who of ["Nightbot", "Lea", "Lea"]) history.onEvent("channel.chat.message", { chatter_user_id: who, chatter_user_login: who.toLowerCase(), chatter_user_name: who });
  at += 60000;
  await history.poll();
  history.stop();
  const c = JSON.parse(fs.readFileSync(path.join(dir, "live-history.json"), "utf8")).lives[0].counts;
  check("historique : les exclus ne comptent ni dans les messages ni dans les viewers du chat", c.messages === 2 && c.chatters === 1, c);
  check("sauvegarde : la liste y est", !!createBackup(dir, "0").files[FILE]);

  // --- Vrai plugin, dans son processus
  const rootDir = folder("app"), dataDir = folder("donnees"), logs = [];
  const p = path.join(rootDir, "plugins", "essai");
  fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(p, "plugin.json"), JSON.stringify({ id: "essai", name: "Essai", main: "main.js" }));
  fs.writeFileSync(path.join(p, "main.js"), `exports.start = (hark) => {
  const say = (when) => hark.log(when, hark.excluded.list().join("+"), String(hark.excluded.has("@NIGHTBOT")), String(hark.excluded.has("autre", "Mon_Bot")));
  say("départ");
  hark.on("excluded", (names) => { names.push("triche"); say("changé"); });
};\n`);
  let names = ["Nightbot"];
  const pm = createPluginManager({ rootDir, dataDir, outputDir: path.join(tmp, "out"), port: 3000, log: (...a) => logs.push(a.join(" ")), obs: { status: () => ({}) }, onPluginsChanged: () => {}, excluded: () => names });
  pm.scan();
  if (!pm.get("essai").child) pm.enable("essai");
  check("outil : liste connue dès le démarrage", await until(() => logs.some((l) => l.includes("départ Nightbot true false"))), logs);
  names = ["Mon_Bot"];
  pm.excludedChanged();
  check("outil : prévenu d'un changement, sans pouvoir toucher à la liste", await until(() => logs.some((l) => l.includes("changé Mon_Bot false true"))), logs);
  pm.stopAll();
  process.on("exit", () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} });
  finish();
})().catch(interrupted);
