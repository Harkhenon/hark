// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Description d'une Release GitHub : la partie du CHANGELOG.md de cette version (affichée aussi dans Hark!,
// « Nouveautés » de la mise à jour), puis le rappel pour télécharger.
//   node tools/release-notes.js 0.4.0 > notes.md

const fs = require("fs");
const path = require("path");

function notesFor(version, changelog) {
  const v = String(version).replace(/^v/, "");
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^## ${v.replace(/\./g, "\\.")}(\\s|$)`).test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  const title = lines[start].replace(/^##\s*/, "");
  const body = lines.slice(start + 1, end).join("\n").trim();
  return `## ${title}\n\n${body}`;
}

if (require.main === module) {
  const version = process.argv[2];
  if (!version) { console.error("Usage : node tools/release-notes.js <version>"); process.exit(2); }
  const changelog = fs.readFileSync(path.join(__dirname, "..", "CHANGELOG.md"), "utf8");
  const notes = notesFor(version, changelog);
  if (!notes) { console.error(`Version ${version} absente de CHANGELOG.md`); process.exit(1); }
  process.stdout.write(`${notes}\n\n---\n\nTéléchargez l'archive correspondant à votre système, puis suivez le README.\n`);
}

module.exports = { notesFor };
