// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tipeurs de Harkhenon, affichés dans « À propos » : liste publique de Tipeee, relue à chaque lancement de Hark!
// et gardée dans supporters.json (dernière liste connue si Tipeee ne répond pas, ou hors ligne).
// Aucune donnée de l'utilisateur n'est envoyée : simple lecture de la liste publique (les tipeurs anonymes n'y ont pas de pseudo).

const fs = require("fs");

const TIPEEE_PAGE = "https://fr.tipeee.com/harkhenon/";
// Deux listes publiques de Tipeee (vérifiées le 11/12/2026) :
//  - top/tippers : les tipeurs mis en avant (une partie seulement), 100 par page, { pager, items: [{ pseudo… }] } ;
//  - tippers : tous les tipeurs, par montant total, 10 par page (perPage ignoré), { pager, items: [{ totalTip, user: { pseudo… } }] }.
// Les deux sont lues, la première d'abord, sans doublon. Tipeur anonyme : pas de pseudo, donc absent.
const LISTS = [
  { url: "https://api.tipeee.com/v2.0/projects/harkhenon/top/tippers", perPage: 100, maxPages: 10 },
  { url: "https://api.tipeee.com/v2.0/projects/harkhenon/tippers", perPage: 10, maxPages: 60 },
];
const MAX_NAMES = 1000;

// Pseudos des tipeurs (ordre de Tipeee), sans doublon ni caractère de contrôle.
function namesOf(items) {
  const out = [];
  for (const it of Array.isArray(items) ? items : []) {
    const who = it && typeof it.user === "object" && it.user ? it.user : it; // « tippers » : le tipeur est dans user
    const name = typeof who?.pseudo === "string" ? who.pseudo.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 60) : "";
    if (name) out.push(name);
  }
  return out;
}

function createSupporters({ file, log, fetchImpl = globalThis.fetch }) {
  let state = { names: [], updatedAt: null };
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(saved.names)) state = { names: saved.names.filter((n) => typeof n === "string").slice(0, MAX_NAMES), updatedAt: saved.updatedAt || null };
  } catch {}

  // Relit la liste sur Tipeee ; garde l'ancienne si le site ne répond pas.
  async function refresh() {
    try {
      const names = [];
      for (const list of LISTS) {
        for (let page = 1; page <= list.maxPages; page++) {
          const res = await fetchImpl(`${list.url}?page=${page}&perPage=${list.perPage}`, {
            headers: { Accept: "application/json", "User-Agent": "Hark" },
            signal: AbortSignal.timeout(10000),
          });
          if (!res.ok) throw new Error("Tipeee a répondu " + res.status);
          const data = await res.json();
          names.push(...namesOf(data.items));
          if (!data.pager?.next || new Set(names).size >= MAX_NAMES) break;
        }
      }
      const unique = [...new Set(names)].slice(0, MAX_NAMES);
      state = { names: unique, updatedAt: new Date().toISOString() };
      fs.writeFileSync(file + ".tmp", JSON.stringify(state, null, 2));
      fs.renameSync(file + ".tmp", file);
    } catch (err) {
      log(`Tipeurs : liste non mise à jour (${err.message}), dernière liste connue gardée.`);
    }
    return state;
  }

  return { refresh, list: () => state };
}

module.exports = { createSupporters, namesOf, TIPEEE_PAGE };
