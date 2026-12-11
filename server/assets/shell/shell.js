// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Coquille commune à l'accueil et au panel : horloge, notifications, et quelques secrets
// (le « ! » du logo n'aime pas trop qu'on le chatouille).
(() => {
  const root = document.documentElement;

  // --- Notifications : HarkShell.toast("🏆", "Succès débloqué", "texte") ---
  let box = null;
  function toast(icon, title, text) {
    if (!box) { box = document.createElement("div"); box.className = "toasts"; box.setAttribute("role", "status"); document.body.append(box); }
    const t = document.createElement("div");
    t.className = "toast";
    const i = document.createElement("span"); i.className = "toast-ico"; i.textContent = icon;
    const body = document.createElement("div");
    const b = document.createElement("b"); b.textContent = title;
    body.append(b, text);
    t.append(i, body);
    box.append(t);
    setTimeout(() => t.remove(), 3600);
  }

  // --- Horloge de la barre du haut ---
  const clock = document.getElementById("clock");
  if (clock) {
    const tick = () => { clock.textContent = new Date().toLocaleTimeString("fr-FR"); };
    tick();
    setInterval(tick, 1000);
  }

  // --- Le « ! » du logo : un clic le fait sauter, plusieurs clics rapides font un combo ---
  let combo = 0, comboTimer = null;
  const COMBOS = { 5: ["🔥", "Combo ×5", "Le « ! » commence à avoir le tournis."], 10: ["⚡", "Combo ×10", "Doigts de speedrunner détectés."],
    25: ["👑", "Combo ×25", "Légende du clic. Le « ! » demande une pause."] };
  document.addEventListener("click", (e) => {
    const bang = e.target.closest(".logo span, .brand span");
    if (!bang) return;
    e.preventDefault();
    bang.classList.remove("jump");
    void bang.offsetWidth; // relance l'animation
    bang.classList.add("jump");
    combo++;
    clearTimeout(comboTimer);
    comboTimer = setTimeout(() => { combo = 0; }, 900);
    if (COMBOS[combo]) toast(...COMBOS[combo]);
  });
  document.addEventListener("animationend", (e) => { if (e.animationName === "jump") e.target.classList.remove("jump"); });

  // --- Code Konami : mode turbo pendant 10 secondes ---
  const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
  let pos = 0;
  document.addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    pos = e.key.toLowerCase() === KONAMI[pos].toLowerCase() ? pos + 1 : (e.key === KONAMI[0] ? 1 : 0);
    if (pos < KONAMI.length) return;
    pos = 0;
    root.classList.add("hark-turbo");
    toast("🎮", "Mode turbo", "↑↑↓↓←→←→BA : tu connais tes classiques.");
    setTimeout(() => root.classList.remove("hark-turbo"), 10000);
  });

  // --- Menu principal réduit aux icônes : bouton en haut du menu, choix retenu (accueil et panel) ---
  const side = document.querySelector(".sidebar .side-brand");
  if (side) {
    const root = document.documentElement;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "side-toggle";
    const sync = () => {
      const mini = root.classList.contains("side-mini");
      btn.textContent = mini ? "»" : "«";
      btn.title = mini ? "Agrandir le menu" : "Réduire le menu aux icônes";
      btn.setAttribute("aria-label", btn.title);
      btn.setAttribute("aria-expanded", String(!mini));
    };
    btn.addEventListener("click", () => {
      const mini = root.classList.toggle("side-mini");
      try { localStorage.setItem("hark-side", mini ? "mini" : "full"); } catch {}
      sync();
      window.dispatchEvent(new Event("resize")); // aperçus et cadres : nouvelle largeur
    });
    sync();
    side.append(btn);
    // Menu réduit : le nom de chaque entrée en bulle d'aide (entrées ajoutées en direct comprises).
    document.querySelector(".sidebar").addEventListener("mouseover", (e) => {
      const item = e.target.closest(".nav-item, .tab, .side-foot .chip");
      if (!item || item.title) return;
      const text = (item.querySelector(".nav-text") || item).textContent.trim();
      if (text) item.title = text;
    });
  }

  window.HarkShell = Object.freeze({ toast });
})();
