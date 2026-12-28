// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Alerte « Jeu détecté » de l'accueil, et choix des sources qui comptent comme un jeu (voir core/game.js).
// L'alerte : une seule fois par jeu et par onglet ; en plein jeu, elle attend que tu reviennes sur la page.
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
  // Fenêtre « Quand es-tu en jeu ? », ouverte depuis l'éditeur de la Scène Hark!.
  const { $, el, get, post } = HarkDom;
  const dialog = $("game-dialog");
  const KINDS = { game: "Capture de jeu", window: "Capture de fenêtre", screen: "Capture d'écran" };
  let drawn = "", timer = 0, saving = 0;

  function stateOf(c) {
    if (c.known) return c.on ? `montre ${c.title || c.exe || "un programme"}` : c.shown ? "ne montre rien" : "masquée, ou pas dans la scène en cours";
    return c.on ? "à l'antenne" : "masquée, ou pas à l'antenne";
  }
  function row(c) {
    const box = el("input", { type: "checkbox", role: "switch", checked: c.counts });
    box.addEventListener("change", async () => {
      saving++;
      try { const r = await post("/api/game/sources", { sources: { [c.name]: box.checked } }); saving--; draw(r); } catch (err) {
        saving--; box.checked = !box.checked;
        $("game-now").textContent = "Pas enregistré : " + err.message;
      }
    });
    const label = el("label", { class: "hs-switch" });
    const text = el("span", { text: c.name });
    text.append(el("small", { text: `${KINDS[c.kind]} · ${stateOf(c)}` }));
    if (!c.known) text.append(el("small", { text: "OBS ne dit pas ce qu'elle montre : cochée, elle compte dès qu'elle est à l'antenne." }));
    label.append(text, box);
    return label;
  }
  function draw(r) {
    if (saving) return;
    const now = JSON.stringify(r);
    if (now === drawn) return;
    drawn = now;
    const list = r.captures || [];
    $("game-now").textContent = !r.available ? "La détection marche seulement quand c'est OBS qui lance Hark!."
      : !r.captures ? "Aucune information d'OBS. Redémarre OBS une fois ; si ça ne change rien, regarde dans Outils › Scripts que la détection du jeu est cochée."
      : !list.length ? "Aucune source de capture dans OBS pour l'instant."
      : r.game ? "En ce moment : en jeu (" + (r.game.title || r.game.exe) + ")." : "En ce moment : pas en jeu.";
    const focused = [...$("game-list").querySelectorAll("input")].indexOf(document.activeElement); // la liste est redessinée : le clavier garde sa place
    $("game-list").replaceChildren(...list.map(row));
    if (focused >= 0) $("game-list").querySelectorAll("input")[focused]?.focus();
  }
  const refresh = () => get("/api/game").then(draw).catch(() => {});
  $("hs-when-sources").addEventListener("click", async () => {
    drawn = "";
    await refresh();
    dialog.showModal();
    clearInterval(timer);
    timer = setInterval(refresh, 1000);
  });
  $("game-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => clearInterval(timer));

  // Page ouverte après le début du jeu, ou Hark! relancé.
  HarkLive.on("open", () => HarkDom.get("/api/game").then((r) => show(r.game)).catch(() => {}));
})();
