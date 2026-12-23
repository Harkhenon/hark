// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Disposition de l'accueil, à la manière des docks d'OBS. Chaque conteneur affiche un visuel (« Ta chaîne », la page
// d'accueil d'un outil…) choisi dans la liste de son titre ; choisir un visuel déjà affiché ailleurs échange les deux.
// « Disposer l'accueil » déverrouille la grille : on déplace un conteneur en le tirant par son titre, on change sa
// largeur (sur 12 colonnes) et sa hauteur par son coin, on en ajoute ou on en retire. Enregistré côté serveur
// (/api/home-layout) : le dock d'OBS et le navigateur ont la même disposition, et elle entre dans les sauvegardes.
// Les visuels sont les <details class="home-box" data-box> créés par dashboard.js, start.js et home.html ; ceux qui ne
// sont dans aucun conteneur attendent dans #home-pool (caché).
(() => {
  const grid = document.getElementById("home-grid"), pool = document.getElementById("home-pool");
  if (!grid || !pool) return;
  const { el, get, post, toast } = HarkDom;
  const COLS = 12, MIN_W = 2, DEFAULT_W = 4;
  const CORE_ORDER = ["live", "bilan", "rehearsal", "plugins-info", "lives", "tech"]; // après les pages des outils, dans la disposition d'origine
  const WIDE = { tech: COLS };

  let layout = null; // null : disposition d'origine (suit les outils activés)
  let editing = false;

  // --- Visuels disponibles --------------------------------------------------------------------------
  const contents = () => {
    const all = [...grid.querySelectorAll(":scope > details.home-box[data-box]"), ...pool.querySelectorAll("details.home-box[data-box]")];
    const map = new Map();
    for (const d of all) {
      if (!d.dataset.title) d.dataset.title = d.querySelector(":scope > summary h2")?.textContent.trim() || d.dataset.box;
      map.set(d.dataset.box, d);
    }
    return map;
  };
  const defaultSlots = (map) => {
    const ids = [...map.keys()];
    const order = [...ids.filter((id) => id.startsWith("plugin-")), ...CORE_ORDER.filter((id) => map.has(id)),
      ...ids.filter((id) => !id.startsWith("plugin-") && !CORE_ORDER.includes(id))];
    return order.map((id) => ({ id, w: WIDE[id] || DEFAULT_W, h: 0 }));
  };
  // Disposition modifiable (copie de celle d'origine au premier changement).
  const own = () => {
    if (!layout) { const map = contents(); layout = { slots: defaultSlots(map), known: [...map.keys()] }; }
    return layout;
  };

  // --- Titre : liste des visuels --------------------------------------------------------------------
  function titleSelect(d, map, slots) {
    const sum = d.querySelector(":scope > summary");
    let sel = sum.querySelector(":scope > select.slot-pick");
    if (!sel) {
      sel = el("select", { class: "slot-pick", "aria-label": "Visuel affiché dans ce conteneur" });
      const h2 = sum.querySelector(":scope > h2");
      if (h2) h2.hidden = true;
      sum.prepend(sel);
      // Ouvrir la liste ne replie pas la carte.
      sel.addEventListener("click", (e) => e.preventDefault());
      sel.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") e.stopPropagation(); });
      sel.addEventListener("change", () => pick(sel.dataset.slot, sel.value));
    }
    sel.dataset.slot = d.dataset.box;
    const shown = new Set(slots.map((s) => s.id));
    const opts = [...map.values()].sort((a, b) => a.dataset.title.localeCompare(b.dataset.title, "fr")).map((x) => {
      const id = x.dataset.box;
      const o = el("option", { value: id, text: x.dataset.title + (id !== d.dataset.box && shown.has(id) ? " ⇄" : "") });
      if (id !== d.dataset.box && shown.has(id)) o.title = "Déjà affiché : les deux conteneurs échangent leur visuel";
      return o;
    });
    const sig = opts.map((o) => o.value + o.textContent).join("|");
    if (sel.dataset.sig !== sig) { sel.replaceChildren(...opts); sel.dataset.sig = sig; }
    sel.value = d.dataset.box;
  }

  function pick(from, to) {
    if (from === to) return;
    const l = own();
    const a = l.slots.find((s) => s.id === from), b = l.slots.find((s) => s.id === to);
    if (!a) return;
    if (b) b.id = from; // échange
    a.id = to;
    save();
    renderAnimated();
  }

  // --- Animation : chaque conteneur glisse de son ancienne place vers la nouvelle, sa taille suit en douceur ---------
  // (on note les places, on change la page, puis chaque conteneur part de là où il était). Sauf « réduire les animations ».
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  function flip(change, skip) {
    if (reduce.matches) return change();
    const shown = (x) => x.getClientRects().length > 0;
    const items = [...grid.children].filter((x) => x !== skip && shown(x));
    const before = new Map(items.map((x) => [x, x.getBoundingClientRect()]));
    change();
    for (const [x, a] of before) {
      if (!x.isConnected || !shown(x) || x.style.position === "fixed") continue;
      const b = x.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top, dw = Math.abs(a.width - b.width), dh = Math.abs(a.height - b.height);
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && dw < 1 && dh < 1) continue;
      x._harkFlip?.cancel();
      const frames = { transform: [`translate(${dx}px, ${dy}px)`, "none"] };
      if (dw >= 1 || dh >= 1) { frames.width = [a.width + "px", b.width + "px"]; frames.height = [a.height + "px", b.height + "px"]; }
      x._harkFlip = x.animate(frames, { duration: 220, easing: "cubic-bezier(.2, .8, .2, 1)" });
    }
  }
  const renderAnimated = (skip) => flip(render, skip);

  // --- Placement -------------------------------------------------------------------------------------
  const half = () => document.documentElement.classList.contains("half-screen");
  function render() {
    const map = contents();
    if (layout) { // visuels apparus depuis (outil activé) : ajoutés à la fin, une seule fois
      const fresh = [...map.keys()].filter((id) => !layout.known.includes(id));
      if (fresh.length) {
        for (const id of fresh) { layout.known.push(id); if (!layout.slots.some((s) => s.id === id)) layout.slots.push({ id, w: WIDE[id] || DEFAULT_W, h: 0 }); }
        save();
      }
    }
    const slots = (layout ? layout.slots : defaultSlots(map)).filter((s) => map.has(s.id)); // outil en pause : sa place reste
    slots.forEach((s, i) => {
      const d = map.get(s.id);
      d.classList.add("home-slot");
      d.style.setProperty("--w", s.w);
      d.style.setProperty("--wh", s.w > COLS / 2 ? COLS : COLS / 2);
      d.classList.toggle("sized", s.h > 0);
      d.style.setProperty("--h", s.h > 0 ? s.h + "px" : "auto");
      titleSelect(d, map, slots);
      if (grid.children[i] !== d) grid.insertBefore(d, grid.children[i] || null);
    });
    for (const d of [...grid.children].slice(slots.length)) {
      d.classList.remove("home-slot", "sized");
      pool.append(d);
    }
    for (const d of grid.children) d.querySelector(":scope > summary > .slot-tools") || addTools(d);
    grid.classList.toggle("editing", editing);
    bar();
  }

  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; post("/api/home-layout", layout || { reset: true }).catch((e) => toast("triangle-exclamation-point", "Disposition non enregistrée", e.message)); }, 300);
  }

  // --- Mode « Disposer » : barre, déplacement, taille ---------------------------------------------------
  const barEl = el("div", { class: "home-layout-bar" });
  grid.before(barEl);
  function bar() {
    const map = contents();
    const used = new Set((layout ? layout.slots : defaultSlots(map)).map((s) => s.id));
    const free = [...map.keys()].filter((id) => !used.has(id));
    if (!editing) {
      const b = el("button", { type: "button", class: "btn small ghost", "data-icon": "layout-template", text: "Disposer l'accueil", title: "Déplacer, redimensionner, ajouter ou retirer des conteneurs" });
      b.addEventListener("click", () => { editing = true; render(); });
      barEl.replaceChildren(b);
      return;
    }
    const add = el("button", { type: "button", class: "btn small", "data-icon": "plus", text: "Ajouter un conteneur" });
    add.disabled = !free.length;
    add.title = free.length ? "Affiche « " + map.get(free[0]).dataset.title + " » ; la liste de son titre en propose d'autres" : "Tous les visuels sont déjà affichés";
    add.addEventListener("click", () => { own().slots.push({ id: free[0], w: WIDE[free[0]] || DEFAULT_W, h: 0 }); save(); renderAnimated(); });
    const reset = el("button", { type: "button", class: "btn small ghost", text: "Disposition d'origine" });
    reset.disabled = !layout;
    reset.addEventListener("click", () => {
      layout = null;
      for (const d of grid.children) d.style.removeProperty("--h");
      save(); renderAnimated();
    });
    const done = el("button", { type: "button", class: "btn small primary", "data-icon": "check", text: "Terminé" });
    done.addEventListener("click", () => { editing = false; render(); });
    barEl.replaceChildren(el("span", { class: "sub", text: "Tire un conteneur par son titre pour le déplacer, par son coin pour changer sa taille." }), add, reset, done);
  }

  function addTools(d) {
    const sum = d.querySelector(":scope > summary");
    const remove = el("button", { type: "button", class: "slot-remove", title: "Retirer ce conteneur (le visuel reste disponible)", "aria-label": "Retirer ce conteneur", text: "×" });
    remove.addEventListener("click", (e) => {
      e.preventDefault();
      const l = own();
      l.slots = l.slots.filter((s) => s.id !== d.dataset.box);
      save(); renderAnimated();
    });
    sum.append(el("span", { class: "slot-tools" }, [remove]));
    sum.prepend(el("span", { class: "slot-grip", title: "Tirer pour déplacer", "aria-hidden": "true" }));
    const grip = el("span", { class: "slot-resize", title: "Changer la taille (double-clic : hauteur automatique)", "aria-hidden": "true" });
    d.append(grip);
    grip.addEventListener("pointerdown", (e) => resizeStart(e, d));
    grip.addEventListener("dblclick", () => { const s = own().slots.find((x) => x.id === d.dataset.box); if (s) { s.h = 0; save(); renderAnimated(); } });
    sum.addEventListener("pointerdown", (e) => moveStart(e, d));
  }
  // En mode « Disposer », le titre sert de poignée : il ne replie plus la carte.
  grid.addEventListener("click", (e) => {
    if (editing && e.target.closest("summary") && !e.target.closest("select, button")) e.preventDefault();
  }, true);

  // Largeur d'une colonne de la grille (écart compris).
  const colWidth = () => {
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    return (grid.clientWidth + gap) / COLS;
  };

  function resizeStart(e, d) {
    if (!editing || e.button !== 0) return;
    e.preventDefault();
    const s = own().slots.find((x) => x.id === d.dataset.box);
    if (!s) return;
    const r = d.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, col = colWidth();
    const w0 = half() ? (s.w > COLS / 2 ? COLS : COLS / 2) : s.w;
    d.classList.add("resizing");
    const move = (ev) => {
      let w = Math.round(w0 + (ev.clientX - x0) / col);
      w = Math.min(COLS, Math.max(MIN_W, w));
      if (half()) w = w > COLS * 0.75 ? COLS : COLS / 2;
      const h = Math.max(80, Math.round((r.height + ev.clientY - y0) / 10) * 10);
      if (w !== s.w || h !== s.h) { s.w = w; s.h = h; d.open = true; renderAnimated(d); } // le conteneur tiré suit la souris, ses voisins glissent
    };
    const up = () => {
      d.classList.remove("resizing");
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      save();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  }

  function moveStart(e, d) {
    if (!editing || e.button !== 0 || e.target.closest("select, button")) return;
    d.querySelector(":scope > summary > select")?.blur();
    e.preventDefault();
    // Comme les docks d'OBS : le conteneur suit la souris, un emplacement en surbrillance montre où il atterrira, et
    // les autres conteneurs se décalent en direct. Le conteneur reste à sa place dans la page (en position fixe) :
    // la page d'un outil ne se recharge pas pendant le geste.
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false, ph = null, dx = 0, dy = 0, last = 0;
    const others = () => [...grid.children].filter((x) => x !== d && x !== ph);
    const begin = () => {
      const r = d.getBoundingClientRect();
      dx = x0 - r.left; dy = y0 - r.top;
      ph = el("div", { class: "slot-drop", "aria-hidden": "true" });
      ph.style.cssText = d.style.cssText;
      ph.style.height = r.height + "px";
      d.after(ph);
      Object.assign(d.style, { position: "fixed", left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", zIndex: 50, pointerEvents: "none" });
      d.classList.add("dragging");
    };
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!moved) { moved = true; begin(); }
      d.style.left = ev.clientX - dx + "px";
      d.style.top = ev.clientY - dy + "px";
      if (performance.now() - last < 180) return; // laisse les conteneurs finir de glisser
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("#home-grid > details");
      if (!over || over === d) return;
      const r = over.getBoundingClientRect();
      const ref = ev.clientX > r.left + r.width / 2 ? over.nextElementSibling : over;
      if (ref === ph || ref === ph.nextElementSibling) return; // déjà là
      flip(() => grid.insertBefore(ph, ref));
      last = performance.now();
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      if (!moved) return;
      const order = [];
      for (const x of grid.children) {
        if (x === ph) order.push(d.dataset.box);
        else if (x !== d) order.push(x.dataset.box);
      }
      // Le conteneur lâché glisse de la souris jusqu'à sa place.
      const l = own();
      l.slots.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      flip(() => {
        ph.remove();
        d.classList.remove("dragging");
        for (const p of ["position", "left", "top", "width", "height", "zIndex", "pointerEvents"]) d.style[p] = "";
        render();
      });
      save();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  }

  window.HarkLayout = Object.freeze({ render });
  // Disposition relue au retour sur la page : changée entre-temps dans le dock d'OBS ou dans un autre onglet.
  const load = () => {
    if (editing || saveTimer) return;
    get("/api/home-layout").then((l) => { if (!editing) { layout = l && l.slots ? l : null; render(); } }).catch(() => {});
  };
  render();
  load();
  addEventListener("focus", load);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
})();
