// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Objectifs (avec un faux « hark ») : objectif libre à la main, ou qui suit un compteur du plugin Compteurs.
//   node tools/test-objectifs.js

const plugin = require("../plugins/objectifs/main.js");
const manifest = require("../plugins/objectifs/plugin.json");
const { check, finish, wait, interrupted } = require("./test-lib");

function fakeHark(settings) {
  const files = {}, routes = {}, handlers = {}, broadcasts = [];
  let counters = [{ id: "pompes", label: "Pompes", icon: "💪", value: 40, session: 12 }];
  let compteursOn = true;
  const S = { ...manifest.settings, ...settings };
  const hark = {
    settings: { get: () => S },
    storage: { read: (f, def) => (f in files ? structuredClone(files[f]) : def), write: (f, v) => { files[f] = structuredClone(v); } },
    twitch: { broadcaster: null, helix: async () => ({}) },
    output: { write: async () => {} },
    dependencies: {
      has: (id) => id === "compteurs" && compteursOn,
      read: async (id, route) => { if (!compteursOn) throw new Error("Plugin compteurs indisponible"); return route === "/counters" ? structuredClone(counters) : null; },
    },
    broadcast: (ev, data) => broadcasts.push({ ev, data }),
    http: { get: (r, fn) => { routes["GET " + r] = fn; }, post: (r, fn) => { routes["POST " + r] = fn; } },
    on: (ev, fn) => { handlers[ev] = fn; },
    log: () => {},
  };
  plugin.start(hark);
  const call = async (key, json) => { const r = await routes[key]({ json, query: {} }); return r.json ?? r; };
  const custom = async () => (await call("GET /goals")).goals.find((g) => g.id === "custom");
  return { call, custom, S, handlers, setCounters: (c) => { counters = c; }, off: () => { compteursOn = false; } };
}

(async () => {
  check("Compteurs déclaré comme dépendance facultative", manifest.dependencies?.some((d) => d.plugin === "compteurs" && !d.required));

  let h = fakeHark({ customEnabled: true });
  await h.call("POST /adjust", { goal: "custom", delta: 3 });
  check("objectif libre à la main", (await h.custom()).current === 3 && (await h.custom()).mode === "manuel");

  h = fakeHark({ customEnabled: true, customCounter: "pompes" });
  await wait(50);
  let g = await h.custom();
  check("relié à un compteur : suit son total", g.current === 40 && g.mode === "compteur" && g.counter.label === "Pompes" && !g.counter.missing, g);
  const refused = await h.call("POST /adjust", { goal: "custom", delta: 1 });
  check("relié : les boutons + / − sont refusés", refused.status === 409);
  h.S.customCounterValue = "session";
  h.handlers.settings();
  await wait(50);
  check("relié : valeur du live", (await h.custom()).current === 12);
  h.setCounters([{ id: "pompes", label: "Pompes", value: 50, session: 22 }]);
  await wait(2200);
  check("relié : suit les changements (relu toutes les 2 s)", (await h.custom()).current === 22);
  check("liste des compteurs pour le panel", (await h.call("GET /counters"))[0]?.label === "Pompes");
  h.setCounters([]);
  await wait(2200);
  g = await h.custom();
  check("compteur supprimé : signalé, dernière valeur gardée", g.counter.missing && g.current === 22, g);
  h.off();
  check("Compteurs en pause : liste vide", (await h.call("GET /counters")).length === 0);

  finish();
})().catch(interrupted);
