// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Overlay « Objectifs » : une barre (?goal=follows|subs|bits|custom) ou toutes celles activées (?goal=all).
(() => {
  const params = new URLSearchParams(location.search);
  const WANT = params.get("goal") || "all";
  const PREVIEW = params.get("preview") === "1";
  if (PREVIEW) document.documentElement.classList.add("preview-bg");
  const box = document.getElementById("goals");
  const nf = new Intl.NumberFormat("fr-FR");
  let S = {};
  let snap = null;
  const shown = {}; // dernière valeur affichée, pour l'effet quand elle monte

  function applySettings(s) {
    S = s || {};
    const root = document.documentElement.style;
    Hark.paint({ ...S, trackColor: S.trackColor || "#0f0f14" }, "trackColor", "track", Number(S.trackOpacity) || 0); // fond uni ou en dégradé
    root.setProperty("--bar", S.barColor || "#9147ff");
    root.setProperty("--bar2", S.barColor2 || S.barColor || "#bf94ff");
    // Barre : dégradé (réglage par défaut) ou couleur unie.
    root.setProperty("--bar-bg", S.barMode === "solid" ? "var(--bar)"
      : Hark.gradient({ from: "var(--bar)", to: "var(--bar2)", angle: Number.isFinite(Number(S.barAngle)) ? S.barAngle : 90, anim: S.barAnim, speed: S.barSpeed }));
    Hark.fill({ ...S, textColor: S.textColor || "#ffffff" }, "textColor", "text"); // uni ou dégradé
    root.setProperty("--font", `"${S.fontFamily || "Segoe UI"}"`);
    root.setProperty("--size", (Number(S.textSize) || 22) + "px");
    root.setProperty("--height", (Number(S.height) || 44) + "px");
    Hark.radius(S); // --radius et --radius-box (coin par coin)
    document.body.className = ["style-" + (S.style || "barre"), S.celebrate ? "celebrate" : ""].join(" ");
    Hark.look(S, "600;700;800");
    render();
  }

  function render() {
    if (!snap) return;
    let goals = snap.goals.filter((g) => (WANT === "all" ? g.enabled : g.id === WANT));
    // Aperçu du panel : un objectif désactivé est montré quand même, pour voir le style.
    if (PREVIEW && !goals.length) goals = snap.goals.filter((g) => g.id === WANT || WANT === "all");
    const ids = new Set(goals.map((g) => g.id));
    for (const node of [...box.children]) if (!ids.has(node.dataset.id)) node.remove();
    for (const g of goals) {
      let node = box.querySelector(`.goal[data-id="${g.id}"]`);
      if (!node) {
        node = document.createElement("div");
        node.className = "goal";
        node.dataset.id = g.id;
        node.innerHTML = '<div class="goal-track"><div class="goal-fill"></div><div class="goal-text"><span class="goal-label"></span><span class="goal-count"></span></div></div>';
        box.append(node);
      }
      // Ordre des pages « dessus » / « fin » : le texte passe au-dessus de la barre.
      const text = node.querySelector(".goal-text");
      const track = node.querySelector(".goal-track");
      if (S.style === "dessus" || S.style === "fin") { if (text.parentElement !== node) node.append(text); }
      else if (text.parentElement !== track) track.append(text);

      const pct = Math.min(100, (g.current / g.target) * 100);
      const done = g.current >= g.target;
      node.querySelector(".goal-fill").style.width = pct + "%";
      node.querySelector(".goal-label").textContent = done && S.doneText ? S.doneText : g.label;
      const parts = [];
      if (S.showNumbers !== false) parts.push(nf.format(g.current) + " / " + nf.format(g.target));
      if (S.showPercent) parts.push(Math.floor(pct) + " %");
      node.querySelector(".goal-count").textContent = parts.join(" · ");
      node.classList.toggle("done", done);
      if (shown[g.id] != null && g.current > shown[g.id]) {
        node.classList.remove("bump");
        void node.offsetWidth;
        node.classList.add("bump");
      }
      shown[g.id] = g.current;
    }
  }

  Hark.overlay(applySettings);
  Hark.on("goals", (s) => { snap = s; render(); });
  Hark.api("goals").then((s) => { snap = s; render(); }).catch(() => {});
})();
