// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Bots et pseudos exclus : une seule liste pour tout Hark! (Paramètres › Connexions). Le cœur s'en sert pour l'historique des
// lives, et chaque outil la reçoit (hark.excluded, voir plugin-host.js) pour ne pas compter ni citer ces comptes.
// Elle ne donne aucun droit : la modération (Sécurité du chat) n'en tient pas compte.

const path = require("path");
const { readJson, writeJson } = require("./files");

const FILE = "pseudos-exclus.json";
const COMMON = ["Nightbot", "StreamElements", "Streamlabs", "Moobot", "Fossabot", "WizeBot", "Streamer.bot"];
const MAX = 200, MAX_LENGTH = 50;

const keyOf = (name) => String(name ?? "").trim().replace(/^@/, "").toLowerCase();

// Texte (virgules, espaces, lignes) ou tableau -> pseudos propres, sans doublon.
function cleanNames(value) {
  const list = Array.isArray(value) ? value.filter((x) => typeof x === "string") : typeof value === "string" ? [value] : [];
  const out = new Map();
  for (const name of list.flatMap((x) => x.split(/[\s,;]+/))) {
    const clean = name.replace(/^@+/, "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, MAX_LENGTH), key = keyOf(clean);
    if (key && !out.has(key)) out.set(key, clean);
    if (out.size >= MAX) break;
  }
  return [...out.values()];
}

function createExcluded({ dataDir, log = () => {}, onChange = () => {} }) {
  const file = path.join(dataDir, FILE);
  let names, keys;
  const use = (list) => { names = list; keys = new Set(list.map(keyOf)); };

  const kept = readJson(file, null);
  if (Array.isArray(kept?.names)) use(cleanNames(kept.names));
  else {
    // Premier lancement avec cette liste : les bots courants, et ceux déjà réglés dans l'outil Jeux (« Bots ignorés »).
    use(cleanNames([...COMMON, String(readJson(path.join(dataDir, "plugins", "jeux", "settings.json"), {})?.ignored || "")]));
    try { writeJson(file, { names }); } catch (err) { log("Liste des pseudos exclus non enregistrée :", err.message); }
  }

  return {
    list: () => [...names],
    // Un compte est exclu si l'un de ses noms (identifiant ou pseudo affiché) est dans la liste.
    has: (...who) => who.some((n) => keys.has(keyOf(n))),
    set(value) {
      const list = cleanNames(value);
      writeJson(file, { names: list }); // en cas d'échec, l'ancienne liste reste en service
      use(list);
      onChange([...names]);
      return [...names];
    },
  };
}

module.exports = { createExcluded, cleanNames, COMMON, FILE };
