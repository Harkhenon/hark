// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Script de style du thème actif, côté page (accueil, panel). Le script du thème est chargé dans une iframe
// isolée (sandbox sans « allow-same-origin », sans réseau : voir /theme/@sandbox.html et runtime.js).
// Il ne peut qu'envoyer ces demandes, vérifiées ici avant d'être appliquées :
//   { type: "setVar", name: "--…", value }     variable CSS sur <html> (sans url(), import ni expression)
//   { type: "setVars", vars: { "--…": … } }    plusieurs variables (50 max)
//   { type: "setClass", name: "theme-…", on }  classe sur <html>, uniquement préfixée « theme- »
// En retour, il reçoit le contexte (page, onglet, mode clair/sombre, heure, taille de la fenêtre…).
(() => {
  const look = window.HarkAppearance && window.HarkAppearance.get();
  if (!look || !look.theme || !look.theme.hasScript) return;

  const root = document.documentElement;
  const page = location.pathname === "/panel" ? "panel" : "home";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.hidden = true;
  frame.src = "/theme/@sandbox.html";
  document.body.append(frame);

  const VAR_NAME = /^--[a-z0-9][a-z0-9-]{0,48}$/i;
  const CLASS_NAME = /^theme-[a-z0-9-]{1,40}$/;
  const UNSAFE_VALUE = /url\s*\(|image-set|@import|expression\s*\(|javascript:|\\|[;{}<>]/i;
  const MAX_PER_SECOND = 120;
  let budget = MAX_PER_SECOND;
  setInterval(() => { budget = MAX_PER_SECOND; }, 1000);

  function setVar(name, value) {
    if (typeof name !== "string" || typeof value !== "string" || !VAR_NAME.test(name)) return;
    if (value.length > 300 || UNSAFE_VALUE.test(value)) return;
    root.style.setProperty(name, value);
  }

  window.addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow || !e.data || budget-- <= 0) return;
    const msg = e.data;
    if (msg.type === "setVar") setVar(msg.name, msg.value);
    else if (msg.type === "setVars" && msg.vars && typeof msg.vars === "object") {
      for (const [k, v] of Object.entries(msg.vars).slice(0, 50)) setVar(k, v);
    } else if (msg.type === "setClass" && typeof msg.name === "string" && CLASS_NAME.test(msg.name)) {
      root.classList.toggle(msg.name, !!msg.on);
    }
  });

  function section() {
    if (page === "home") return location.hash.slice(1) || "dashboard";
    const tab = document.querySelector(".tab.active");
    return tab ? tab.dataset.tab : "";
  }

  function sendContext() {
    const now = new Date();
    frame.contentWindow.postMessage({ type: "context", context: {
      page, section: section(), mode: root.dataset.mode || "dark", modeSetting: root.dataset.modeSetting || "auto",
      hour: now.getHours(), minute: now.getMinutes(), width: innerWidth, height: innerHeight, reducedMotion: reduced.matches,
    } }, "*");
  }

  let resizeTimer = null;
  frame.addEventListener("load", sendContext);
  window.addEventListener("hark-appearance", sendContext);
  window.addEventListener("hashchange", sendContext);
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(sendContext, 200); });
  document.addEventListener("click", (e) => { if (e.target.closest(".tab, .nav-item")) setTimeout(sendContext, 0); });
  reduced.addEventListener("change", sendContext);
  setInterval(sendContext, 60 * 1000);
})();
