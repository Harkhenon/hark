// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Alerte « Jeu détecté » de l'accueil (voir core/game.js). Une seule fois par jeu et par onglet ; en plein jeu, elle
// attend que tu reviennes sur la page.
(() => {
  const KEY = "hark-game";
  let shown = null;

  function show(game) {
    if (!game || !game.exe) return;
    const id = game.exe + " " + game.since;
    try { if (sessionStorage.getItem(KEY) === id) return; sessionStorage.setItem(KEY, id); } catch {}
    shown?.remove();
    const text = game.title && game.title !== game.exe ? `${game.title} (${game.exe})` : game.exe;
    shown = HarkShell.toast("gamepad-2", "Jeu détecté", text, { untilSeen: true });
  }

  HarkLive.on("game", (e) => { try { show(JSON.parse(e.data)); } catch {} });
  // Page ouverte après le début du jeu, ou Hark! relancé.
  HarkLive.on("open", () => HarkDom.get("/api/game").then((r) => show(r.game)).catch(() => {}));
})();
