// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests des thèmes (server/core/themes.js et packages.js) : contrôle de theme.json, installation d'un .zip et de ses
// refus (chemins, types de fichiers), thèmes officiels, activation et fichiers servis au navigateur.
//   node tools/test-themes.js
// HARK_TEST_DUMP=<fichier> : écrit aussi les réponses, pour comparer deux versions.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createThemeManager } = require("../server/core/themes");
const { makeZip } = require("./test-update-lib");
const { check, finish, refusal, readJson } = require("./test-lib");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-themes-"));
const rootDir = path.join(tmp, "app"), dataDir = path.join(tmp, "data");
const THEMES = path.join(rootDir, "themes"), BUNDLED = path.join(rootDir, "server", "themes-officiels");
fs.mkdirSync(dataDir, { recursive: true });

const theme = (id, more = {}) => JSON.stringify({ id, name: "Thème " + id, version: "1.2.0", ...more });
const zip = (files) => makeZip(Object.entries(files).map(([name, text]) => ({ name, data: Buffer.from(text) })));
function write(base, id, files) {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(base, id, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
}
const leftovers = () => fs.readdirSync(THEMES).filter((f) => f.startsWith(".install-"));

write(THEMES, "deja-la", { "theme.json": theme("deja-la") });
write(THEMES, "autre-nom", { "theme.json": theme("nom-different") });
write(THEMES, ".install-vieux", { "theme.json": theme("vieux") });
write(BUNDLED, "officiel", { "theme.json": theme("officiel", { icon: "🌈", styles: { all: "css/a.css" } }), "css/a.css": "a{}" });
write(BUNDLED, "abime", { "theme.json": "{" });
write(BUNDLED, "deja-la", { "theme.json": theme("deja-la") });

const logs = [], dump = {};
let changes = 0;
const tm = createThemeManager({ rootDir, dataDir, log: (...a) => logs.push(a.join(" ")), onChanged: () => changes++ });
const byId = (id) => tm.list().themes.find((t) => t.id === id);

check("démarrage : restes d'une installation effacés", leftovers().length === 0);
check("dossier mal nommé : invalide", byId("autre-nom").invalid && /nom-different/.test(byId("autre-nom").error));
check("officiels : seulement ceux qui ne sont pas installés", JSON.stringify(tm.list().bundled.map((b) => b.id)) === '["officiel"]', tm.list().bundled);
dump.start = tm.list();

// --- theme.json refusé ---
const bad = {
  "illisible": "pas du json", "sans id": JSON.stringify({ name: "x" }), "id invalide": theme("../x"), "sans nom": JSON.stringify({ id: "abc" }),
  "modes vides": theme("abc", { modes: ["rose"] }), "menu inconnu": theme("abc", { menu: "bas" }), "cible inconnue": theme("abc", { styles: { overlay: "a.css" } }),
  "style hors dossier": theme("abc", { styles: { all: "../a.css" } }), "style absent": theme("abc", { styles: { all: "b.css" } }),
  "style d'un autre type": theme("abc", { styles: { all: "a.js" } }), "emplacement inconnu": theme("abc", { templates: { ailleurs: "a.html" } }),
  "script absent": theme("abc", { script: "x.js" }), "aperçu d'un autre type": theme("abc", { preview: "a.css" }),
};
dump.bad = {};
for (const [name, json] of Object.entries(bad)) {
  const why = refusal(() => tm.prepareInstall(zip({ "theme.json": json, "a.css": "a{}", "a.js": "1" })));
  dump.bad[name] = why;
  check(`theme.json refusé : ${name}`, !!why && leftovers().length === 0, why);
}

// --- .zip refusé ---
const ok = theme("abc");
const badZip = {
  "pas un zip": Buffer.from("non"), "sans theme.json": zip({ "a.css": "" }), "deux dossiers": zip({ "a/theme.json": ok, "b/x.css": "" }),
  "programme": zip({ "theme.json": ok, "x.exe": "MZ" }), "programme dans un dossier": zip({ "abc/theme.json": ok, "abc/sub/x.bat": "" }),
  "sans extension": zip({ "theme.json": ok, "Makefile": "" }), "remonte": zip({ "theme.json": ok, "../x.css": "" }),
  "remonte au milieu": zip({ "abc/theme.json": ok, "abc/../../x.css": "" }), "chemin absolu": zip({ "theme.json": ok, "C:/x.css": "" }),
  "nom douteux": zip({ "theme.json": ok, "a b.css": "" }), "nom douteux dans un dossier": zip({ "abc/theme.json": ok, "abc/é.css": "" }),
  "antislash": zip({ "theme.json": ok, "..\\x.css": "" }),
};
for (const [name, buf] of Object.entries(badZip)) {
  const why = refusal(() => tm.prepareInstall(buf));
  dump.bad["zip " + name] = why;
  check(`.zip refusé : ${name}`, !!why && leftovers().length === 0 && !fs.existsSync(path.join(rootDir, "x.css")) && !fs.existsSync(path.join(THEMES, "x.css")), why);
}

// --- Installation en deux temps ---
const full = {
  "abc/theme.json": theme("abc", { author: "Moi", license: "MIT", licenseUrl: "javascript:alert(1)", modes: ["dark"], preview: "img/p.png", styles: { all: "a.css", home: ["h.css"] }, templates: { "home.footer": "f.html" }, script: "s.js" }),
  "abc/a.css": "a{}", "abc/h.css": "h{}", "abc/f.html": "<p onclick=x>Pied</p><script>1</script>", "abc/s.js": "1", "abc/img/p.png": "PNG", "abc/LICENSE": "Texte de licence",
};
let p = tm.prepareInstall(zip(full));
dump.prepared = { ...p, token: "" };
check("préparé : contenu montré, rien d'installé", p.theme.id === "abc" && !p.update && p.theme.contents.length >= 4 && !byId("abc") && leftovers().length === 1);
check("préparé : pas d'aperçu, lien de licence dangereux retiré, licence signalée", p.theme.preview === null && p.theme.licenseUrl === "" && p.theme.licenseFile);
tm.cancelInstall(p.token);
check("annulé : dossier préparé effacé", leftovers().length === 0);
check("annulé : le jeton ne sert plus", /expirée/.test(refusal(() => tm.confirmInstall(p.token, false))));
check("jeton inconnu : annulation sans effet", refusal(() => tm.cancelInstall("inconnu")) === null);

p = tm.prepareInstall(zip(full));
const before = changes;
tm.confirmInstall(p.token, false);
check("installé sans être activé", byId("abc") && !byId("abc").active && leftovers().length === 0 && changes === before + 1);
check("un jeton ne sert qu'une fois", /expirée/.test(refusal(() => tm.confirmInstall(p.token, true))));
check("installé : aperçu et licence servis", tm.previewImage("abc").type === "image/png" && tm.licenseText("abc") === "Texte de licence");

full["abc/theme.json"] = full["abc/theme.json"].replace("1.2.0", "1.3.0");
delete full["abc/LICENSE"];
p = tm.prepareInstall(zip(full));
check("mise à jour annoncée", p.update === true);
tm.confirmInstall(p.token, true);
check("mise à jour : ancien dossier remplacé, thème activé", byId("abc").version === "1.3.0" && byId("abc").active && tm.licenseText("abc") === null);
dump.installed = tm.list();

// --- Ce que reçoit le navigateur ---
check("styles : communs puis ceux de la page", /a\{\}[\s\S]*h\{\}/.test(tm.stylesheet("home")) && !/h\{\}/.test(tm.stylesheet("panel")));
check("fichiers : image et script servis", tm.file("img/p.png").type === "image/png" && tm.file("s.js").type === "application/javascript");
check("fichiers : fiche, gabarit et chemins douteux refusés", ["theme.json", "f.html", "../deja-la/theme.json", "img/../../deja-la/theme.json", "absent.css"].every((f) => tm.file(f) === null));
const footer = tm.slot("home.footer", { credits: "<b>Crédits</b>" }, "défaut");
check("gabarit nettoyé, bloc obligatoire ajouté", /Pied/.test(footer) && !/script|onclick/.test(footer) && /Crédits/.test(footer), footer);
dump.slot = footer;

// --- Officiels ---
for (const id of ["inconnu", "../officiel", "", null, "constructor"]) check(`officiel introuvable : ${id}`, /introuvable/.test(refusal(() => tm.prepareBundled(id))));
p = tm.prepareBundled("officiel");
dump.bundled = { ...p, token: "" };
tm.confirmInstall(p.token, false);
check("officiel installé, plus proposé", byId("officiel").icon === "🌈" && tm.list().bundled.length === 0 && fs.existsSync(path.join(THEMES, "officiel", "css", "a.css")));

tm.uninstall("abc");
check("désinstallé : retour au thème par défaut", !byId("abc") && tm.list().active === null && tm.stylesheet("home") === "");
check("réglage gardé dans appearance.json", readJson(path.join(dataDir, "appearance.json"), {}).theme === null);
dump.logs = logs;

if (process.env.HARK_TEST_DUMP) fs.writeFileSync(process.env.HARK_TEST_DUMP, JSON.stringify(dump, null, 1).replace(/[0-9a-f]{24}/g, "<jeton>").split(JSON.stringify(tmp).slice(1, -1)).join("<tmp>"));
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
finish();
