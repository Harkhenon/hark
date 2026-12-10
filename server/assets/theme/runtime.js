// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Environnement du script de style d'un thème. Il tourne dans une iframe isolée (origine opaque) :
// aucun accès à la page de Hark!, ni à ses données, ni au réseau. Il ne peut qu'envoyer des demandes
// de style à la page, qui les vérifie (voir host.js). Objet disponible pour le script : HarkTheme.
//
//   HarkTheme.onContext((ctx) => { … })   ctx : { page, section, mode, modeSetting, hour, minute,
//                                                width, height, reducedMotion }
//   HarkTheme.context                       dernier contexte reçu (ou null)
//   HarkTheme.setVar("--theme-glow", "#ff00aa")      variable CSS (nom en --…)
//   HarkTheme.setVars({ "--theme-a": "1", … })       plusieurs variables d'un coup
//   HarkTheme.toggleClass("theme-nuit", true)        classe « theme-… » sur <html>
(() => {
  const handlers = [];
  let context = null;
  const send = (message) => parent.postMessage(message, "*");

  window.HarkTheme = Object.freeze({
    get context() { return context; },
    onContext(fn) {
      if (typeof fn !== "function") return;
      handlers.push(fn);
      if (context) fn(context);
    },
    setVar(name, value) { send({ type: "setVar", name: String(name), value: String(value) }); },
    setVars(vars) {
      const clean = {};
      for (const [k, v] of Object.entries(vars || {})) clean[String(k)] = String(v);
      send({ type: "setVars", vars: clean });
    },
    toggleClass(name, on = true) { send({ type: "setClass", name: String(name), on: !!on }); },
  });

  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || e.data.type !== "context") return;
    context = Object.freeze({ ...e.data.context });
    for (const fn of handlers) {
      try { fn(context); } catch (err) { console.error("Thème :", err); }
    }
  });
})();
