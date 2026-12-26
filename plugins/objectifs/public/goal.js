// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Overlay « Objectifs » : une barre (?goal=<identifiant>) ou toutes celles activées (?goal=all).
// Texte de la barre en modèle ({label}, {current}, {target}, {restant}, {pourcent}, {palier}…), repères des paliers,
// animation quand la barre avance, célébration (barre qui brille, confettis, son) quand un palier est franchi.
(() => {
  const params = new URLSearchParams(location.search);
  const WANT = params.get("goal") || "all";
  const PREVIEW = params.get("preview") === "1" || Hark.example;
  if (PREVIEW && !Hark.example) document.documentElement.classList.add("preview-bg");
  const box = document.getElementById("goals");
  let S = {};
  let snap = null;
  const shown = {}; // dernière valeur affichée, pour l'effet quand elle monte
  const rolling = {}; // défilement des nombres en cours (jeton par objectif)

  const fmt = (g, n) => (Number(n) || 0).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + (g.money ? " €" : "");
  const vars = (g, current) => ({ label: g.label, current: fmt(g, current), target: fmt(g, g.target), restant: fmt(g, Math.max(0, g.target - current)),
    pourcent: Math.min(100, Math.floor((current / g.target) * 100)), palier: g.next || "", atteint: g.reached || "", niveau: g.level || 0 });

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
    root.setProperty("--celebrate", (Number(S.celebrateSeconds) || 6) + "s");
    Hark.radius(S); // --radius et --radius-box (coin par coin)
    document.body.className = ["style-" + (S.style || "barre"), "fill-" + (S.fillAnim || "glisse"), S.celebrate ? "celebrate" : ""].join(" ");
    Hark.look(S, "600;700;800");
    render();
  }

  function labelOf(g, current) {
    if (g.done && S.doneText) return S.doneText;
    const tpl = S.labelTemplate == null ? "{label}" : S.labelTemplate;
    const text = tpl.trim() && window.HarkTemplate ? HarkTemplate.fill(tpl, vars(g, current)) : "";
    return text || g.label;
  }
  function countOf(g, current) {
    const parts = [];
    if (S.showNumbers !== false) parts.push(fmt(g, current) + " / " + fmt(g, g.target));
    if (S.showPercent) parts.push(Math.min(100, Math.floor((current / g.target) * 100)) + " %");
    return parts.join(" · ");
  }
  function writeText(node, g, current) {
    node.querySelector(".goal-label").textContent = labelOf(g, current);
    node.querySelector(".goal-count").textContent = countOf(g, current);
  }

  // Nombres qui défilent jusqu'à la nouvelle valeur.
  function roll(node, g, from) {
    const token = (rolling[g.id] = {});
    const t0 = performance.now();
    const step = (t) => {
      if (rolling[g.id] !== token) return;
      const k = Math.min(1, (t - t0) / 900);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = from + (g.current - from) * eased;
      writeText(node, g, g.money ? Math.round(v * 100) / 100 : Math.round(v));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function render() {
    if (!snap) return;
    let goals = snap.goals.filter((g) => (WANT === "all" ? g.enabled : g.id === WANT));
    // Aperçu du panel : un objectif désactivé est montré quand même, pour voir le style.
    if (PREVIEW && !goals.length) goals = snap.goals.filter((g) => g.id === WANT || WANT === "all");
    const ids = new Set(goals.map((g) => g.id));
    for (const node of [...box.children]) if (!ids.has(node.dataset.id)) node.remove();
    goals.forEach((g, index) => {
      let node = box.querySelector(`.goal[data-id="${CSS.escape(g.id)}"]`);
      if (!node) {
        node = document.createElement("div");
        node.className = "goal";
        node.dataset.id = g.id;
        node.innerHTML = '<div class="goal-track"><div class="goal-fill"></div><div class="goal-marks"></div>'
          + '<div class="goal-text"><span class="goal-icon"></span><span class="goal-label"></span><span class="goal-count"></span></div></div>';
      }
      if (box.children[index] !== node) box.insertBefore(node, box.children[index] || null);
      // Dispositions « dessus » / « fin » : le texte passe au-dessus de la barre.
      const text = node.querySelector(".goal-text");
      const track = node.querySelector(".goal-track");
      if (S.style === "dessus" || S.style === "fin") { if (text.parentElement !== node) node.append(text); }
      else if (text.parentElement !== track) track.append(text);

      // Échelle : jusqu'au prochain palier, ou jusqu'au dernier (repères des paliers sur la barre).
      const marks = Array.isArray(g.marks) ? g.marks : [];
      const all = S.barScale === "tous" && marks.length > 1;
      const max = all ? Math.max(g.target, marks[marks.length - 1].at) : g.target;
      node.querySelector(".goal-fill").style.width = Math.min(100, (g.current / max) * 100) + "%";
      node.querySelector(".goal-marks").replaceChildren(...(all ? marks.filter((m) => m.at < max) : []).map((m) => {
        const mark = document.createElement("i");
        mark.className = "goal-mark" + (g.current >= m.at ? " passed" : "");
        mark.style.left = (m.at / max) * 100 + "%";
        if (m.text) mark.title = m.text;
        return mark;
      }));
      const icon = node.querySelector(".goal-icon");
      icon.textContent = S.showIcon === false ? "" : g.icon || "";
      icon.hidden = !icon.textContent;
      node.classList.toggle("done", g.done);

      const before = shown[g.id];
      const up = before != null && g.current > before;
      if (up && S.fillAnim === "compte") roll(node, g, before);
      else { rolling[g.id] = null; writeText(node, g, g.current); }
      if (up && S.fillAnim !== "aucune") {
        node.classList.remove("bump");
        void node.offsetWidth;
        node.classList.add("bump");
      }
      shown[g.id] = g.current;
    });
  }

  // --- Célébration ---------------------------------------------------------------------------------
  const COLORS = () => [S.barColor || "#9147ff", S.barColor2 || "#bf94ff", "#ffd54a", "#ffffff", "#4fd1c5", "#ff6ec7"];
  function confetti(node) {
    const r = node.getBoundingClientRect();
    const layer = document.createElement("div");
    layer.className = "confetti";
    const colors = COLORS();
    // L'overlay est souvent bas (une barre) : les confettis s'étalent surtout en largeur, sans trop monter.
    const up = Math.max(30, Math.min(140, r.top + r.height / 2));
    for (let i = 0; i < 90; i++) {
      const p = document.createElement("i");
      const x = r.left + Math.random() * r.width;
      p.style.left = x + "px";
      p.style.top = r.top + r.height / 2 + "px";
      p.style.background = colors[i % colors.length];
      p.style.setProperty("--dx", (Math.random() - .5) * Math.min(400, r.width / 2) + "px");
      p.style.setProperty("--dy", -(up * (.3 + Math.random() * .7)) + "px");
      p.style.setProperty("--rot", (Math.random() * 720 - 360) + "deg");
      p.style.animationDelay = Math.random() * .25 + "s";
      layer.append(p);
    }
    document.body.append(layer);
    setTimeout(() => layer.remove(), 2600);
  }
  function celebrate(e) {
    if (!S.celebrate) return;
    const node = box.querySelector(`.goal[data-id="${CSS.escape(e.id)}"]`);
    if (!node) return;
    const kind = S.celebration || "brille";
    if (kind !== "confettis") {
      node.classList.remove("celebrating");
      void node.offsetWidth;
      node.classList.add("celebrating");
      clearTimeout(node._celebrate);
      node._celebrate = setTimeout(() => node.classList.remove("celebrating"), (Number(S.celebrateSeconds) || 6) * 1000);
    }
    if (kind !== "brille") confetti(node);
    if (S.doneSound && (!PREVIEW || e.test)) { // panel : le son seulement pendant un test
      const a = new Audio(S.doneSound);
      a.volume = Math.min(1, Math.max(0, (Number(S.doneVolume) ?? 70) / 100));
      a.play().catch(() => {});
    }
  }

  Hark.overlay(applySettings);
  Hark.on("goals", (s) => { snap = s; render(); });
  Hark.on("reached", celebrate);
  Hark.api("goals").then((s) => { snap = s; render(); }).catch(() => {});
})();
