// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Outils communs des tests (tools/test-*.js) : vérifications comptées, attentes, fichiers JSON.

const fs = require("fs");

// Les tests tournent sous Node : on y autorise le lancement des plugins sans Deno (jamais en vrai, voir plugin-process.js).
process.env.HARK_TEST_NODE_PLUGINS = "1";

let passed = 0, failed = 0;

function check(name, ok, detail = "") {
  if (ok) passed++; else failed++;
  const text = typeof detail === "string" ? detail : detail instanceof Error ? detail.stack : JSON.stringify(detail);
  console.log(`${ok ? "✓" : "✗"} ${name}${!ok && text ? " — " + text.slice(0, 400) : ""}`);
}

// Fin du test : bilan, et code de sortie en échec si une vérification a raté.
function finish() {
  console.log(`\n${passed} réussi(s), ${failed} échec(s)`);
  process.exit(failed ? 1 : 0);
}
function interrupted(err) {
  console.log("✗ interrompu : " + (err?.stack || err));
  process.exit(1);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Attend que fn() renvoie quelque chose (une erreur compte comme « pas encore ») ; null si le temps est écoulé.
async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch {}
    await wait(50);
  }
  return null;
}

// Message d'erreur de fn(), ou null si elle passe.
const refusal = (fn) => { try { fn(); return null; } catch (err) { return err.message; } };

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));

// Faux « hark.excluded » : bots et pseudos exclus dans Hark!. La liste se modifie sur place.
const fakeExcluded = (names) => ({ list: () => [...names], has: (...who) => who.some((n) => names.some((x) => x.toLowerCase() === String(n ?? "").toLowerCase())) });

module.exports = { fakeExcluded, check, finish, interrupted, wait, until, refusal, readJson, writeJson };
