// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Disposition de l'accueil, à la manière des docks d'OBS. Chaque conteneur affiche un visuel (« Ta chaîne », la page
// d'accueil d'un outil…) choisi dans la liste de son titre ; choisir un visuel déjà affiché ailleurs échange les deux.
// « Disposer l'accueil » déverrouille la grille : on déplace un conteneur en le tirant par son titre, on change sa
// largeur (sur 12 colonnes) et sa hauteur par son coin, on en ajoute ou on en retire. Enregistré côté serveur
// (/api/home-layout) : le dock d'OBS et le navigateur ont la même disposition, et elle entre dans les sauvegardes.
// L'accueil suit le moment : « Préparation » hors live, « En direct » dès que le live commence (Twitch ou OBS). Chaque
// conteneur s'affiche toujours, ou à l'un des deux moments (« when », choisi en mode « Disposer »).
// Les visuels sont les <details class="home-box" data-box> créés par dashboard.js, start.js et home.html ; ceux qui ne
// sont dans aucun conteneur attendent dans #home-pool (caché), sauf les détails techniques : Paramètres › Serveur.
(() => {
  const grid = document.getElementById("home-grid"), pool = document.getElementById("home-pool"), techHome = document.getElementById("home-tech");
  if (!grid || !pool) return;
  const { el, get, post, toast } = HarkDom;
  const COLS = 12, MIN_W = 2, DEFAULT_W = 4;
  const CORE_ORDER = ["live", "bilan", "rehearsal", "plugin-alertes", "plugins-info", "lives"]; // après les pages des autres outils, dans la disposition d'origine
  const WHEN = { live: "live", bilan: "before", rehearsal: "before", lives: "before" }; // les autres : toujours
  const MOMENTS = [["before", "Préparation", "Ce qui sert avant le live"], ["live", "En direct", "Ce qui sert pendant le live"]];
  const WIDE = { tech: COLS };

  let layout = null; // null : disposition d'origine (suit les outils activés)
  let editing = false;
  let onAir = false, moment = "before"; // moment affiché : suit le live, ou choisi en haut de l'accueil jusqu'au prochain changement

  // --- Visuels disponibles --------------------------------------------------------------------------
  const contents = () => {
    const all = [...grid.querySelectorAll(":scope > details.home-box[data-box]"), ...pool.querySelectorAll("details.home-box[data-box]"), ...(techHome?.children || [])];
    const map = new Map();
    for (const d of all) {
      if (!d.dataset.title) d.dataset.title = d.querySelector(":scope > summary h2")?.textContent.trim() || d.dataset.box;
      map.set(d.dataset.box, d);
    }
    return map;
  };
  const defaultSlots = (map) => {
    const ids = [...map.keys()].filter((id) => id !== "tech");
    const order = [...ids.filter((id) => id.startsWith("plugin-") && !CORE_ORDER.includes(id)), ...CORE_ORDER.filter((id) => map.has(id)),
      ...ids.filter((id) => !id.startsWith("plugin-") && !CORE_ORDER.includes(id))];
    return order.map(slotFor);
  };
  const slotFor = (id) => ({ id, w: WIDE[id] || DEFAULT_W, h: 0, when: WHEN[id] || "" });
  // Disposition enregistrée avant les moments : « Ta chaîne », placée par le streamer, reste toujours affichée.
  const whenOf = (s) => s.when ?? (s.id === "live" ? "" : WHEN[s.id] || "");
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
      const fresh = [...map.keys()].filter((id) => id !== "tech" && !layout.known.includes(id));
      if (fresh.length) {
        for (const id of fresh) { layout.known.push(id); if (!layout.slots.some((s) => s.id === id)) layout.slots.push(slotFor(id)); }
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
      const when = whenOf(s);
      d.classList.toggle("off-moment", !editing && !!when && when !== moment);
      titleSelect(d, map, slots);
      if (grid.children[i] !== d) grid.insertBefore(d, grid.children[i] || null);
    });
    for (const d of [...grid.children].slice(slots.length)) {
      d.classList.remove("home-slot", "sized", "off-moment");
      (d.dataset.box === "tech" && techHome ? techHome : pool).append(d);
    }
    for (const d of grid.children) {
      if (!d.querySelector(":scope > summary > .slot-tools")) addTools(d);
      d.querySelector(".slot-when").value = whenOf(slots.find((s) => s.id === d.dataset.box));
    }
    grid.classList.toggle("editing", editing);
    HarkDom.keepFocus(barEl, bar); // redessinée aussi quand un outil arrive ou que le live commence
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
      b.addEventListener("click", () => { editing = true; render(); barEl.querySelector("button:last-child").focus(); }); // sur « Terminé »
      const some = (layout ? layout.slots : defaultSlots(map)).some((s) => map.has(s.id) && whenOf(s));
      const tabs = el("div", { class: "home-moments", role: "radiogroup", "aria-label": "Moment affiché" }, MOMENTS.map(([id, text, title]) => {
        const t = el("button", { type: "button", role: "radio", "aria-checked": String(moment === id), "data-moment": id, title, text, tabindex: moment === id ? "0" : "-1" });
        const show = (next) => {
          moment = next;
          renderAnimated();
          barEl.querySelector(`[data-moment="${next}"]`)?.focus();
          window.dispatchEvent(new Event("hark-tab"));
        };
        t.addEventListener("click", () => show(id));
        t.addEventListener("keydown", (e) => {
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
          e.preventDefault();
          show(MOMENTS.find((m) => m[0] !== id)[0]);
        });
        return t;
      }));
      barEl.replaceChildren(...(some ? [tabs] : []), b);
      return;
    }
    const add = el("button", { type: "button", class: "btn small", "data-icon": "plus", text: "Ajouter un conteneur" });
    add.disabled = !free.length;
    add.title = free.length ? "Affiche « " + map.get(free[0]).dataset.title + " » ; la liste de son titre en propose d'autres" : "Tous les visuels sont déjà affichés";
    add.addEventListener("click", () => { own().slots.push({ ...slotFor(free[0]), when: "" }); save(); HarkDom.keepFocus(barEl, renderAnimated); });
    const reset = el("button", { type: "button", class: "btn small ghost", text: "Disposition d'origine" });
    reset.disabled = !layout;
    reset.addEventListener("click", () => {
      layout = null;
      for (const d of grid.children) d.style.removeProperty("--h");
      save(); HarkDom.keepFocus(barEl, renderAnimated);
    });
    const done = el("button", { type: "button", class: "btn small primary", "data-icon": "check", text: "Terminé" });
    done.addEventListener("click", () => { editing = false; render(); barEl.querySelector(":scope > button").focus(); });
    barEl.replaceChildren(el("span", { class: "sub", text: "Tire un conteneur par son titre pour le déplacer, par son coin pour changer sa taille. Au clavier : les flèches, sur sa poignée ou son coin (Origine : hauteur automatique)." }), add, reset, done);
  }

  function addTools(d) {
    const sum = d.querySelector(":scope > summary");
    const remove = el("button", { type: "button", class: "slot-remove", title: "Retirer ce conteneur (le visuel reste disponible)", "aria-label": "Retirer : " + d.dataset.title, text: "×" });
    remove.addEventListener("click", (e) => {
      e.preventDefault();
      const l = own(), at = [...grid.children].indexOf(d);
      l.slots = l.slots.filter((s) => s.id !== d.dataset.box);
      save(); renderAnimated();
      // Le clavier passe au conteneur suivant, ou à la barre s'il n'y en a plus.
      (grid.children[Math.min(at, grid.children.length - 1)]?.querySelector(".slot-remove") || barEl.querySelector("button:not(:disabled)"))?.focus({ preventScroll: true });
    });
    const slot = () => own().slots.find((x) => x.id === d.dataset.box);
    const when = el("select", { class: "slot-when", "aria-label": "Quand afficher : " + d.dataset.title, title: "Quand l'afficher" },
      [["", "Toujours"], ...MOMENTS].map(([id, text]) => el("option", { value: id, text })));
    when.addEventListener("change", () => { slot().when = when.value; save(); });
    sum.append(el("span", { class: "slot-tools" }, [when, remove]));
    const handle = el("button", { type: "button", class: "slot-grip", title: "Tirer pour déplacer", "aria-label": "Déplacer (flèches) : " + d.dataset.title });
    sum.prepend(handle);
    const grip = el("button", { type: "button", class: "slot-resize", title: "Changer la taille (double-clic ou Origine : hauteur automatique)", "aria-keyshortcuts": "Home", "aria-label": "Changer la taille (flèches) : " + d.dataset.title });
    d.append(grip);
    // Au clavier : une place à la fois, une colonne ou 20 px à la fois.
    handle.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      if (!step || !editing) return;
      e.preventDefault();
      const l = own(), shown = [...grid.children].map((x) => x.dataset.box), to = shown[shown.indexOf(d.dataset.box) + step];
      if (!to) return;
      const a = l.slots.findIndex((x) => x.id === d.dataset.box), b = l.slots.findIndex((x) => x.id === to);
      [l.slots[a], l.slots[b]] = [l.slots[b], l.slots[a]]; // un échange : la place d'un outil en pause entre les deux ne bouge pas
      save(); renderAnimated(); handle.focus();
    });
    const autoHeight = () => { const s = slot(); if (s) { s.h = 0; save(); renderAnimated(); } };
    grip.addEventListener("keydown", (e) => {
      if (e.key === "Home" && editing) { e.preventDefault(); return autoHeight(); }
      const [w, h] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key] || [];
      if (w === undefined || !editing) return;
      e.preventDefault();
      const s = slot();
      if (!s) return;
      if (w) s.w = half() ? (w > 0 ? COLS : COLS / 2) : Math.min(COLS, Math.max(MIN_W, s.w + w));
      if (h) s.h = Math.min(2000, Math.max(80, Math.round(d.getBoundingClientRect().height + h)));
      save(); render();
    });
    grip.addEventListener("pointerdown", (e) => resizeStart(e, d));
    grip.addEventListener("dblclick", autoHeight);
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
    if (!editing || e.button !== 0 || e.target.closest("select, button:not(.slot-grip)")) return;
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
      // Un outil en pause n'est pas dans la grille : sa place ne bouge pas.
      const shown = l.slots.filter((s) => order.includes(s.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      l.slots = l.slots.map((s) => (order.includes(s.id) ? shown.shift() : s));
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

  // Début ou fin du live (dashboard.js) : l'accueil passe au moment qui convient, sauf pendant qu'on le dispose.
  function setLive(on) {
    if (on === onAir) return;
    onAir = on;
    moment = on ? "live" : "before";
    if (!editing) { renderAnimated(); window.dispatchEvent(new Event("hark-tab")); }
  }
  window.HarkLayout = Object.freeze({ render, setLive });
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
