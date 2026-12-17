// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Mode clair / sombre de Hark! (onglet Réglages de l'accueil) : « auto », « light » ou « dark ».
// Automatique : suit le réglage de l'ordinateur (prefers-color-scheme) ; si le navigateur ne le donne pas,
// clair de 7 h à 19 h et sombre le reste du temps. Un thème peut ne proposer qu'un seul des deux modes.
// Résultat : <html data-mode="light|dark">, que le CSS du cœur et des thèmes utilise.
// - Pages du cœur (accueil, panel) : réglages fournis par le serveur (data-appearance), mis à jour en direct.
// - Onglets des plugins : réglages reçus du panel, ou demandés au serveur (/theme/@appearance.json).
(() => {
  const root = document.documentElement;
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const light = matchMedia("(prefers-color-scheme: light)");
  const coreOrigin = location.protocol + "//localhost:" + location.port;
  const isCore = location.origin === coreOrigin && root.hasAttribute("data-appearance");
  // Moitié d'écran : la fenêtre fait au plus 62 % de la largeur de l'écran (quelle que soit sa définition), ou moins de
  // 900 px. Classe « half-screen » sur <html>, utilisée par le CSS de l'accueil, du panel et des réglages des outils.
  const halfScreen = () => {
    const avail = (window.screen && screen.availWidth) || 0;
    const half = innerWidth < 900 || (avail > 0 && Math.max(outerWidth || 0, innerWidth) <= avail * 0.62);
    document.documentElement.classList.toggle("half-screen", half);
    return half;
  };
  halfScreen();
  addEventListener("resize", halfScreen);
  // Menu principal réduit aux icônes : choisi par le bouton en haut du menu (retenu pour l'accueil et le panel), ou
  // d'office quand la fenêtre fait la moitié d'un écran. Posé avant l'affichage pour éviter un saut de mise en page.
  function sideMode() {
    let mini = halfScreen();
    try { mini = mini || localStorage.getItem("hark-side") === "mini"; } catch {}
    root.classList.toggle("side-mini", mini);
  }
  if (isCore) { sideMode(); addEventListener("resize", sideMode); }
  let look = null;

  const read = (text) => { try { return JSON.parse(text); } catch { return null; } };
  if (isCore) look = read(root.dataset.appearance);
  else try { look = read(localStorage.getItem("hark-appearance")); } catch {}

  function systemMode() {
    if (dark.matches) return "dark";
    if (light.matches) return "light";
    const hour = new Date().getHours();
    return hour >= 7 && hour < 19 ? "light" : "dark";
  }

  function effectiveMode(a) {
    const modes = a && Array.isArray(a.modes) && a.modes.length ? a.modes : ["dark", "light"];
    let mode = a && (a.mode === "light" || a.mode === "dark") ? a.mode : systemMode();
    if (!modes.includes(mode)) mode = modes[0];
    return mode;
  }

  function apply(next) {
    if (next) look = next;
    const mode = effectiveMode(look);
    if (root.dataset.mode !== mode) root.dataset.mode = mode;
    root.dataset.modeSetting = (look && look.mode) || "auto";
    if (!isCore && next) try { localStorage.setItem("hark-appearance", JSON.stringify(next)); } catch {}
    // Onglets des plugins affichés dans cette page (panel) : même apparence.
    for (const frame of document.querySelectorAll("iframe")) {
      try { frame.contentWindow.postMessage({ type: "hark-appearance", appearance: look }, "*"); } catch {}
    }
    window.dispatchEvent(new CustomEvent("hark-appearance", { detail: { appearance: look, mode } }));
  }

  apply();
  dark.addEventListener("change", () => apply());
  light.addEventListener("change", () => apply());
  setInterval(() => apply(), 60 * 1000); // mode automatique réglé sur l'heure

  if (isCore) {
    // Changement fait ailleurs (onglet Réglages, autre fenêtre) : le mode s'applique aussitôt,
    // un nouveau thème recharge la page (ses styles et gabarits viennent du serveur).
    try {
      new EventSource("/api/events").addEventListener("appearance", (e) => {
        const next = read(e.data);
        if (!next) return;
        if (look && next.stamp !== look.stamp) location.reload();
        else apply(next);
      });
    } catch {}
    // Les iframes chargées plus tard reçoivent aussi l'apparence.
    document.addEventListener("load", (e) => { if (e.target.tagName === "IFRAME") apply(); }, true);
  } else {
    window.addEventListener("message", (e) => {
      if (e.source === window.parent && e.origin === coreOrigin && e.data && e.data.type === "hark-appearance") apply(e.data.appearance);
    });
    fetch("/theme/@appearance.json", { cache: "no-store" }).then((r) => r.json()).then((a) => apply(a)).catch(() => {});
  }

  window.HarkAppearance = Object.freeze({ apply, mode: () => effectiveMode(look), get: () => look });
})();
