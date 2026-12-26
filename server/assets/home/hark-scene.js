// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Scène Hark! » de l'accueil : éditeur des mises en page (plusieurs overlays dans une seule source OBS).
// L'aperçu est la vraie page /scene/<id> (mise à l'échelle) ; les cadres posés dessus se déplacent à la souris.
// Chaque changement est envoyé tout de suite à l'aperçu, et enregistré une fraction de seconde plus tard.
(() => {
  const { $, el, get, post, toast } = HarkDom;
  const pane = document.querySelector('[data-pane="scene"]');
  if (!pane) return;
  // Taille de la mise en page ouverte (format : 1920×1080 par défaut, 1440p, 720p ou vertical).
  let W = 1920;
  let H = 1080;
  const GRID = 20;

  let data = null; // { layouts, catalog, obs }
  let cur = null; // mise en page en cours (copie modifiable)
  let selected = null; // id de l'overlay choisi
  let saveTimer = 0;
  // Annuler / refaire (Ctrl+Z, Ctrl+Y) : états successifs de la mise en page ouverte (format et overlays).
  let undoStack = [];
  let redoStack = [];
  let lastState = "";
  let lastPush = 0;
  const snapshot = () => (cur ? JSON.stringify({ format: cur.format, width: cur.width, height: cur.height, items: cur.items }) : "");
  let saving = Promise.resolve();

  const api = (path, body) => (body ? post("/api/hark-scenes" + path, body, 15000) : get("/api/hark-scenes" + path));
  const status = (text, kind) => { $("hs-status").textContent = text || ""; $("hs-status").className = "hark-status" + (kind ? " " + kind : ""); };

  // --- Chargement -------------------------------------------------------------------------
  async function load(keep) {
    try { data = await api(""); } catch (err) { showEditor(false); $("hs-empty").textContent = "Impossible de lire les scènes Hark! : " + err.message; return; }
    const want = keep || cur?.id || location.hash.split("/")[1] || data.layouts[0]?.id;
    open(data.layouts.find((l) => l.id === want) || data.layouts[0] || null);
  }

  // Sans mise en page : seulement le message et « Nouvelle ».
  function showEditor(on) {
    $("hs").classList.toggle("vide", !on);
    $("hs-empty").hidden = on;
    $("hs-main").hidden = !on;
  }

  function open(layout) {
    cur = layout ? JSON.parse(JSON.stringify(layout)) : null;
    if (cur && !cur.items.some((it) => it.id === selected)) selected = null;
    renderTabs();
    showEditor(!!cur);
    if (!cur) {
      $("hs-empty").textContent = data.catalog.length
        ? "Aucune mise en page pour l'instant : clique sur « Nouvelle » pour commencer."
        : "Aucune mise en page. Active d'abord un outil qui s'affiche dans OBS (Mes outils), puis crée une mise en page.";
      return;
    }
    W = cur.width || 1920;
    H = cur.height || 1080;
    undoStack = []; redoStack = []; lastState = snapshot();
    const fsel = $("hs-format");
    fsel.replaceChildren(...Object.entries(data.formats || {}).map(([id, f]) => el("option", { value: id, text: f.label })));
    fsel.value = cur.format || "1080p";
    loadPreview();
    $("hs-name").value = cur.name;
    $("hs-url").value = cur.url;
    renderObs();
    renderAddList();
    renderBg();
    renderLinks();
    render();
  }

  function loadPreview() {
    const src = `/scene/${encodeURIComponent(cur.id)}?edit=1${$("hs-examples").checked ? "&exemples=1" : ""}`;
    if ($("hs-preview").dataset.src !== src) { $("hs-preview").dataset.src = src; $("hs-preview").src = src; }
  }

  function renderTabs() {
    $("hs-layouts").replaceChildren(...data.layouts.map((l) => el("option", { value: l.id, text: l.name })));
    $("hs-layouts").value = cur?.id || "";
    $("hs-layouts").hidden = !data.layouts.length;
  }
  $("hs-layouts").addEventListener("change", () => { const id = $("hs-layouts").value; flush().then(() => open(data.layouts.find((x) => x.id === id))); });

  function renderObs() {
    const o = data.obs;
    const sel = $("hs-obs-scene");
    sel.replaceChildren(...o.scenes.map((s) => el("option", { value: s, text: s + (s === o.current ? " (en cours)" : "") })));
    if (o.current) sel.value = o.current;
    sel.disabled = $("hs-obs-add").disabled = !o.connected || !o.scenes.length;
    $("hs-obs-add").title = `Crée une source navigateur ${W}×${H} dans la scène d'OBS choisie (une seule par scène)`;
    $("hs-obs-scene").hidden = !o.connected;
    $("hs-obs-help").hidden = o.connected;
    $("hs-obs-help").textContent = `OBS n'est pas connecté : copie l'adresse dans une source navigateur de ${W}×${H}, ou connecte OBS (Connexions).`;
  }

  function renderAddList() {
    const opts = [];
    for (const p of data.catalog) for (const s of p.sources) {
      opts.push(el("option", { value: p.id + "|" + s.page, text: `${s.icon || p.icon || ""} ${p.sources.length > 1 ? p.name + " · " + s.label : p.name}`.trim() }));
    }
    $("hs-add-src").replaceChildren(...(opts.length ? opts : [el("option", { value: "", text: "Aucun outil actif qui s'affiche dans OBS" })]));
    $("hs-add-src").disabled = $("hs-add").disabled = !opts.length;
  }

  // --- Scène : aperçu et cadres -----------------------------------------------------------------
  const scale = () => $("hs-stage").clientWidth / W || 0.3;
  const labelOf = (it) => {
    const p = data.catalog.find((x) => x.id === it.plugin);
    const s = p && p.sources.find((x) => x.page === it.page);
    if (!s) return it.label || it.plugin;
    const v = it.version && p.versions.find((x) => x.id === it.version);
    return `${s.icon || p.icon || ""} ${p.sources.length > 1 ? p.name + " · " + s.label : p.name}${v ? " · " + v.name : ""}`.trim();
  };

  // Taille de l'aperçu : toute la largeur, sans dépasser la hauteur de la fenêtre (sur une moitié d'écran, les panneaux sont
  // dessous : l'aperçu leur laisse de la place).
  const half = { get matches() { return document.documentElement.classList.contains("half-screen"); } }; // /core/appearance.js
  function sizeStage() {
    const avail = $("hs-stage").parentElement.clientWidth || 600;
    const k = Math.min(avail / W, Math.max(290, innerHeight - (half.matches ? 600 : 260)) / H);
    Object.assign($("hs-stage").style, { width: Math.round(W * k) + "px", height: Math.round(H * k) + "px" });
    Object.assign($("hs-preview").style, { width: W + "px", height: H + "px" });
  }
  // Le bouton ou le cadre qui avait la main a disparu (retiré, désélectionné, annulé) : elle passe à l'overlay choisi,
  // sinon au premier de la liste, sinon au choix d'un overlay à ajouter.
  function keepHere(draw) {
    const had = document.activeElement, inside = pane.contains(had);
    draw();
    if (!inside || had.isConnected || pane.contains(document.activeElement)) return;
    ((selected && $("hs-boxes").querySelector(`[data-id="${selected}"]`)) || $("hs-items").querySelector(".hs-item-name") || $("hs-add-src")).focus({ preventScroll: true });
  }
  function render() {
    sizeStage();
    const k = scale();
    $("hs-preview").style.transform = `scale(${k})`;
    $("hs-preview").style.visibility = $("hs-live").checked ? "" : "hidden";
    const boxes = $("hs-boxes");
    boxes.replaceChildren(...cur.items.map((it, z) => {
      const b = el("div", { class: "hs-box" + (it.id === selected ? " on" : "") + (it.hidden ? " off" : "") + (it.missing ? " missing" : "") + (it.locked ? " locked" : ""), tabindex: "0",
        role: "button", "aria-label": labelOf(it) + ` (${it.x}, ${it.y}, ${it.w}×${it.h})`, "data-id": it.id });
      Object.assign(b.style, frameStyle(it, k), { zIndex: String(z + 1) });
      b.title = labelOf(it); // nom au survol (plus d'étiquette sur l'aperçu)
      b.addEventListener("pointerdown", (e) => startDrag(e, it, ""));
      b.addEventListener("keydown", (e) => keyMove(e, it));
      b.addEventListener("focus", () => { if (selected !== it.id) { selected = it.id; renderList(); markSelected(); } });
      return b;
    }));
    placeGrips();
    renderList();
  }
  // Cadre de l'overlay dans l'aperçu, déformé comme lui s'il a une perspective.
  const frameStyle = (it, k) => ({ left: it.x * k + "px", top: it.y * k + "px", width: it.w * k + "px", height: it.h * k + "px",
    transform: it.persp ? HarkQuad.matrix(it.persp, it.w * k, it.h * k, it.w * k, it.h * k) : "" });
  const boxOf = (it) => $("hs-boxes").querySelector(`[data-id="${it.id}"]`);
  function markSelected() {
    $("hs-boxes").querySelectorAll(".hs-box").forEach((b) => b.classList.toggle("on", b.dataset.id === selected));
    placeGrips();
  }

  // Liste des overlays : le premier de la liste est dessus (l'inverse de l'ordre d'empilement).
  function renderList() {
    const list = $("hs-items");
    $("hs-sel").hidden = !cur.items.length;
    $("hs-sel").replaceChildren(el("h2", { text: "Réglages" }), el("p", { class: "sub", text: "Choisis un overlay, ici ou dans l'aperçu, pour le régler." }));
    const rows = [...cur.items].reverse().map((it) => {
      const p = data.catalog.find((x) => x.id === it.plugin);
      const li = el("li", { class: it.id === selected ? "on" : "" });
      const name = el("button", { type: "button", class: "hs-item-name", text: labelOf(it) + (it.missing ? " — outil désactivé" : "") });
      name.addEventListener("click", () => { selected = it.id; markSelected(); renderList(); $("hs-boxes").querySelector(`[data-id="${it.id}"]`)?.focus({ preventScroll: true }); });
      const vis = el("input", { type: "checkbox", role: "switch", title: "Visible", "aria-label": "Visible : " + labelOf(it) });
      vis.checked = !it.hidden;
      vis.addEventListener("change", () => { it.hidden = !vis.checked; changed(); });
      const btn = (icon, title, fn, cls = "") => { const b = el("button", { type: "button", class: "btn icon small " + cls, title, "aria-label": title + " : " + labelOf(it), "data-icon": icon }); b.addEventListener("click", fn); return b; };
      if (it.locked) name.prepend(el("span", { "data-icon": "lock", role: "img", "aria-label": "Verrouillé" }));
      li.append(name, vis);
      if (it.id === selected) {
        const i = cur.items.indexOf(it);
        const up = btn("chevron-up", "Monter (passer devant)", () => { cur.items.splice(i, 1); cur.items.splice(i + 1, 0, it); changed(); });
        up.disabled = i === cur.items.length - 1;
        const down = btn("chevron-down", "Descendre (passer derrière)", () => { cur.items.splice(i, 1); cur.items.splice(i - 1, 0, it); changed(); });
        down.disabled = i === 0;
        const del = btn("x", "Retirer de la scène", () => { cur.items.splice(i, 1); selected = null; changed(); }, "danger");
        // Cadenas : ni la souris, ni les flèches, ni Suppr n'y touchent ; dans l'aperçu, le clic va à celui du dessous.
        const lock = btn(it.locked ? "lock" : "lock-open", "Verrouiller la place", () => { it.locked = !it.locked; changed(); }, it.locked ? "on" : "");
        lock.setAttribute("aria-pressed", String(!!it.locked));
        const versions = p ? p.versions : [];
        const vsel = el("select", { "aria-label": "Version d'affichage" }, [el("option", { value: "", text: p?.follow ? "Principale (ou selon la scène d'OBS)" : "Principale" }),
          ...versions.map((v) => el("option", { value: v.id, text: v.name }))]);
        vsel.value = it.version || "";
        vsel.disabled = !versions.length;
        vsel.addEventListener("change", () => { it.version = vsel.value || null; changed(true); });
        const num = (key, label, min, max) => {
          const n = el("input", { type: "number", min, max, step: "1", value: it[key], "aria-label": label });
          n.addEventListener("change", () => { it[key] = clampNum(n.value, min, max, it[key]); changed(); });
          return el("label", { class: "hs-num" }, [label, n]);
        };
        const fit = btn("maximize", "Plein écran", () => { Object.assign(it, { x: 0, y: 0, w: W, h: H }); changed(); });
        // « Adapter le contenu » : la page garde la taille prévue ci-dessous et elle est agrandie ou réduite pour
        // remplir le cadre. Au premier choix, la taille prévue est celle du cadre (ce qui s'affiche ne change pas).
        const adapt = el("input", { type: "checkbox", role: "switch" });
        adapt.checked = !!it.fit;
        adapt.addEventListener("change", () => {
          it.fit = adapt.checked;
          if (it.fit) { it.bw = it.w; it.bh = it.h; }
          changed();
        });
        const base = it.fit ? el("div", { class: "hs-nums hs-base" }, [num("bw", "Largeur prévue", 100, 3840), num("bh", "Hauteur prévue", 100, 2160)]) : null;
        // Perspective : l'interrupteur montre les coins à tirer ; coupé, la déformation reste et les poignées règlent la taille.
        const tilt = el("input", { type: "checkbox", role: "switch" });
        tilt.checked = warp === it.id;
        tilt.addEventListener("change", () => { warp = tilt.checked ? it.id : null; placeGrips(); });
        const flat = it.persp ? el("div", { class: "hs-row" }, [el("button", { type: "button", class: "btn small", text: "Remettre à plat" })]) : null;
        flat?.firstChild.addEventListener("click", () => { it.persp = null; changed(); });
        // Alignement sur les bords et le centre de la scène.
        const align = (icon, title, fn) => btn(icon, title, () => { fn(); changed(); });
        const aligns = el("div", { class: "hs-align", role: "group", "aria-label": "Aligner dans la scène" }, [
          align("align-start-vertical", "Aligner à gauche", () => { it.x = 0; }),
          align("align-center-vertical", "Centrer horizontalement", () => { it.x = Math.round((W - it.w) / 2); }),
          align("align-end-vertical", "Aligner à droite", () => { it.x = W - it.w; }),
          align("align-start-horizontal", "Aligner en haut", () => { it.y = 0; }),
          align("align-center-horizontal", "Centrer verticalement", () => { it.y = Math.round((H - it.h) / 2); }),
          align("align-end-horizontal", "Aligner en bas", () => { it.y = H - it.h; }),
          fit,
        ]);
        $("hs-sel").replaceChildren(
          el("div", { class: "hs-sel-head" }, [el("h2", { text: labelOf(it) }), up, down, lock, btn("copy", "Dupliquer (Ctrl+D)", () => duplicate(it)), del]),
          el("fieldset", { class: "hs-place", disabled: it.locked, "aria-label": "Place et taille" }, [
          el("div", { class: "hs-nums" }, [num("x", "X", -W, W), num("y", "Y", -H, H), num("w", "Largeur", 20, W * 2), num("h", "Hauteur", 20, H * 2)]),
          aligns,
          el("label", { class: "hs-switch" }, [el("span", {}, ["Adapter au cadre", el("small", { text: "Agrandit ou réduit le contenu sans le déformer." })]), adapt]),
          ...(base ? [base] : []),
          el("label", { class: "hs-switch" }, [el("span", {}, ["Régler la perspective", el("small", { text: "Tire chaque coin pour coller l'overlay à ton décor." })]), tilt]),
          ...(flat ? [flat] : []),
          ]),
          el("label", { class: "hs-field" }, [el("span", { text: "Version affichée" }), vsel]),
        );
      }
      return li;
    });
    list.replaceChildren(...(rows.length ? rows : [el("li", { class: "sub", text: "Aucun overlay : choisis-en un, puis « Ajouter »." })]));
  }
  const clampNum = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };

  // --- Déplacer, redimensionner ------------------------------------------------------------------
  // Repères : lignes montrées quand l'overlay s'aligne avec la scène ou un autre overlay. Aimant mis : il y est attiré à
  // 12 px près, sinon la grille de 20 px. Aimant coupé (par défaut) : seulement au pixel de l'écran près, sans l'attirer.
  const Geo = HarkSceneGeometry;
  const linesFor = (it) => Geo.linesOf(cur.items.filter((o) => o !== it && !o.hidden).map(HarkQuad.bounds), W, H);

  // Perspective : « warp » est l'overlay dont on règle les coins (interrupteur de ses réglages). Un autre choisi : fini.
  const CORNERS = ["nw", "ne", "se", "sw"]; // même ordre que quad.js
  const CORNER_NAMES = { nw: "en haut à gauche", ne: "en haut à droite", se: "en bas à droite", sw: "en bas à gauche" };
  let warp = null;
  // r : résultat de Geo.corner ; null, le coin reste à sa dernière place possible.
  function moveCorner(it, r, lines) {
    if (!r) return;
    it.persp = r.persp;
    place(boxOf(it), it);
    showGuides(lines && Geo.touching({ x: r.x, y: r.y, w: 0, h: 0 }, lines));
    if (lines) measure(it, `Coin : X ${r.x}  Y ${r.y}`);
    preview();
  }
  function cornerKey(e, dir) {
    const it = cur.items.find((x) => x.id === selected), d = e.shiftKey ? 10 : 1;
    const step = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
    if (!step || !it || warp !== it.id) return;
    e.preventDefault();
    moveCorner(it, Geo.corner(it, CORNERS.indexOf(dir), ...step, { lines: { x: [], y: [] }, tol: 0, grid: 0 }));
    changed(false, true);
  }

  function startDrag(e, it, dir) {
    if (e.button !== 0) return;
    e.preventDefault();
    const again = selected === it.id; // déjà choisi : un simple clic passe à l'overlay du dessous
    selected = it.id;
    const box = boxOf(it), held = e.currentTarget;
    const point = dir && warp === it.id ? CORNERS.indexOf(dir) : -1; // perspective : un coin seul
    (point >= 0 ? held : box).focus({ preventScroll: true });
    markSelected();
    const k = scale();
    const start = { x: e.clientX, y: e.clientY, it: { x: it.x, y: it.y, w: it.w, h: it.h, persp: it.persp } };
    const before = JSON.stringify(start.it), seen = HarkQuad.bounds(it);
    const lines = linesFor(it);
    let moving = false; // un clic qui tremble un peu ne déplace rien
    try { held.setPointerCapture(e.pointerId); } catch {}
    const move = (ev) => {
      if (!moving && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 3) return;
      moving = true;
      const dx = (ev.clientX - start.x) / k, dy = (ev.clientY - start.y) / k;
      const on = $("hs-snap").checked !== (ev.ctrlKey || ev.altKey); // Ctrl pendant le geste l'inverse (Alt aussi, comme avant)
      const o = { lines, W, H, seen, tol: on ? 12 : 1 / k, grid: on ? GRID : 0, keep: ev.shiftKey };
      if (point >= 0) return moveCorner(it, Geo.corner(start.it, point, dx, dy, o), lines);
      Object.assign(it, dir ? Geo.resize(start.it, dir, dx, dy, o) : Geo.move(start.it, dx, dy, o));
      place(box, it);
      showGuides(Geo.touching(dir ? it : HarkQuad.bounds(it), lines, dir));
      measure(it);
      preview();
    };
    const up = (ev) => {
      held.removeEventListener("pointermove", move);
      held.removeEventListener("pointerup", up);
      held.removeEventListener("pointercancel", up);
      showGuides(null);
      measure(null);
      if (JSON.stringify({ x: it.x, y: it.y, w: it.w, h: it.h, persp: it.persp }) !== before) changed();
      else {
        const r = $("hs-boxes").getBoundingClientRect();
        const next = again && !dir && !moving && ev.type === "pointerup" && Geo.below(cur.items.filter((i) => !i.locked), it.id, (ev.clientX - r.left) / k, (ev.clientY - r.top) / k);
        if (next) { selected = next.id; markSelected(); boxOf(next).focus({ preventScroll: true }); }
        renderList();
      }
      // Panneau qui défile tout seul (moitié d'écran) : les réglages de l'overlay choisi viennent à l'écran.
      const side = $("hs-sel").parentElement;
      const below = $("hs-sel").getBoundingClientRect().top - side.getBoundingClientRect().top;
      if (half.matches && side.scrollHeight > side.clientHeight) side.scrollTo({ top: side.scrollTop + below, behavior: "smooth" });
    };
    held.addEventListener("pointermove", move);
    held.addEventListener("pointerup", up);
    held.addEventListener("pointercancel", up);
  }
  function place(box, it) {
    const k = scale();
    Object.assign(box.style, frameStyle(it, k));
    box.setAttribute("aria-label", labelOf(it) + ` (${it.x}, ${it.y}, ${it.w}×${it.h})`);
    placeGrips();
  }

  // Poignées de l'overlay choisi, au-dessus de la scène et jamais coupées par son bord : s'il en dépasse, elles restent au bord.
  const grips = new Map(["nw", "n", "ne", "e", "se", "s", "sw", "w"].map((dir) => {
    const g = el("span", { class: "hs-grip " + dir });
    g.addEventListener("pointerdown", (e) => { const it = cur.items.find((x) => x.id === selected); if (it) startDrag(e, it, dir); });
    g.addEventListener("keydown", (e) => cornerKey(e, dir));
    $("hs-grips").append(g);
    return [dir, g];
  }));
  // Cadres des overlays en perspective (l'overlay choisi en dernier, donc devant).
  function drawQuads() {
    const k = scale(), bent = (cur ? cur.items : []).filter((i) => i.persp).sort((a, b) => (a.id === selected) - (b.id === selected));
    $("hs-quads").replaceChildren(...bent.map((i) => {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      p.setAttribute("points", HarkQuad.corners(i).map(([x, y]) => `${x * k},${y * k}`).join(" "));
      p.setAttribute("class", [i.id === selected && "on", i.hidden && "off", i.missing && "missing"].filter(Boolean).join(" "));
      return p;
    }));
    $("hs-boxes").querySelectorAll(".hs-box").forEach((b) => b.classList.toggle("bent", bent.some((i) => i.id === b.dataset.id)));
  }
  const inside = (v, max) => Math.min(max, Math.max(0, v));
  function placeGrips() {
    drawQuads();
    const it = cur && cur.items.find((x) => x.id === selected);
    $("hs-grips").hidden = !it || !!it.locked;
    if (!it) return;
    const k = scale();
    if (warp !== it.id || it.locked) warp = null;
    $("hs-grips").classList.toggle("warp", !!warp);
    // Overlay déformé dont on règle la taille : son cadre d'origine, en pointillés, là où sont les poignées.
    $("hs-flat").hidden = !!warp || !it.persp;
    Object.assign($("hs-flat").style, frameStyle({ ...it, persp: null }, k));
    const quad = warp && HarkQuad.corners(it);
    for (const [dir, g] of grips) {
      const i = warp ? CORNERS.indexOf(dir) : -1;
      const attrs = { tabindex: "0", role: "button", "aria-label": `Coin ${CORNER_NAMES[dir]}, à déplacer avec les flèches` };
      for (const [name, v] of Object.entries(attrs)) if (i >= 0) g.setAttribute(name, v); else g.removeAttribute(name);
      g.setAttribute("aria-hidden", String(i < 0)); // à la souris seulement, sauf les coins de la perspective
      if (i < 0) { if (warp) g.hidden = true; continue; }
      g.hidden = false;
      g.style.left = inside(quad[i][0] * k, W * k) + "px";
      g.style.top = inside(quad[i][1] * k, H * k) + "px";
    }
    if (warp) return;
    const l = inside(it.x * k, W * k), r = inside((it.x + it.w) * k, W * k), t = inside(it.y * k, H * k), b = inside((it.y + it.h) * k, H * k);
    for (const [dir, g] of grips) {
      g.style.left = (dir.includes("w") ? l : dir.includes("e") ? r : (l + r) / 2) + "px";
      g.style.top = (dir.includes("n") ? t : dir.includes("s") ? b : (t + b) / 2) + "px";
      // Petit cadre : les coins seulement, pour laisser de quoi l'attraper au milieu.
      g.hidden = dir.length === 1 && (dir === "n" || dir === "s" ? r - l : b - t) < 48;
    }
  }
  function showGuides(g) {
    const k = scale();
    $("hs-guides").replaceChildren(...(g ? [
      ...g.x.map((v) => { const n = el("i", { class: "v" }); n.style.left = v * k + "px"; return n; }),
      ...g.y.map((v) => { const n = el("i", { class: "h" }); n.style.top = v * k + "px"; return n; }),
    ] : []));
  }
  // Position et taille à côté du cadre pendant le geste : dessous, sinon dessus, sinon dans le cadre.
  function measure(it, text) {
    const m = $("hs-measure");
    m.hidden = !it;
    if (!it) return;
    m.textContent = text || `X ${it.x}  Y ${it.y}  ·  ${it.w} × ${it.h}`;
    const k = scale(), b = HarkQuad.bounds(it), top = b.y * k, bottom = (b.y + b.h) * k, half = m.offsetWidth / 2;
    m.style.left = Math.min(W * k - half - 4, Math.max(half + 4, (b.x + b.w / 2) * k)) + "px";
    m.style.top = (bottom + 38 <= H * k ? bottom + 12 : top >= 38 ? top - 36 : inside(bottom, H * k) - 40) + "px";
  }
  const sayLocked = (it) => status(`« ${labelOf(it)} » est verrouillé : ouvre son cadenas pour le changer.`);
  function keyMove(e, it) {
    const d = e.shiftKey ? 10 : 1;
    const moves = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
    if (it.locked && (moves[e.key] || e.key === "Delete")) { e.preventDefault(); return sayLocked(it); }
    if (moves[e.key]) {
      e.preventDefault();
      it.x += moves[e.key][0]; it.y += moves[e.key][1];
      place(e.currentTarget, it);
      changed(false, true);
    } else if (e.key === "Delete") {
      e.preventDefault();
      cur.items = cur.items.filter((x) => x !== it);
      selected = null;
      changed();
    }
  }

  // --- Enregistrement ----------------------------------------------------------------------------
  // Aperçu immédiat (la page de la scène redessine sans recharger les overlays), puis enregistrement.
  function preview() {
    const frame = $("hs-preview").contentWindow;
    if (!frame) return;
    const items = cur.items.map((it) => {
      const p = data.catalog.find((x) => x.id === it.plugin);
      const s = p && p.sources.find((x) => x.page === it.page);
      const v = s && it.version && p.versions.find((x) => x.id === it.version);
      const url = s ? s.url + (s.url.includes("?") ? "&" : "?") + (v ? "v=" + v.id : "hark-scene=1") : null;
      return { ...it, url, label: labelOf(it) };
    });
    frame.postMessage({ type: "hark:scene-preview", scene: { ...cur, items } }, location.origin);
  }
  function changed(full = true, light = false) {
    const now = snapshot();
    if (now !== lastState) {
      // Les petits pas aux flèches qui se suivent ne font qu'un seul retour en arrière.
      if (!(light && Date.now() - lastPush < 800)) { undoStack.push(lastState); if (undoStack.length > 100) undoStack.shift(); }
      lastPush = Date.now();
      redoStack = [];
      lastState = now;
    }
    preview();
    if (full && !light) {
      const want = selected;
      keepHere(() => HarkDom.keepFocus(["hs-boxes", "hs-sel"].map($).find((n) => n.contains(document.activeElement)) || $("hs-items"), render));
      // Le clavier est revenu sur le cadre d'avant (Ctrl+D, ajout) : il passe à l'overlay choisi.
      if (want && selected !== want) boxOf({ id: want })?.focus({ preventScroll: true });
    }
    clearTimeout(saveTimer);
    status("…");
    saveTimer = setTimeout(save, light ? 600 : 300);
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const layout = { id: cur.id, name: cur.name, format: cur.format, bg: cur.bg, scenes: cur.scenes, fallback: cur.fallback,
      items: cur.items.map(({ id, plugin, page, version, x, y, w, h, hidden, fit, bw, bh, persp, locked }) => ({ id, plugin, page, version, x, y, w, h, hidden, fit, bw, bh, persp, locked })) };
    saving = saving.then(async () => {
      try {
        const r = await api("/save", { layout });
        data.layouts = r.layouts;
        if (cur && cur.id === r.layout.id) { cur.url = r.layout.url; cur.items.forEach((it) => { const n = r.layout.items.find((x) => x.id === it.id); if (n) it.missing = n.missing; }); }
        status("✓ Enregistré", "ok");
      } catch (err) { status("Pas enregistré : " + err.message, "err"); }
    });
    return saving;
  }
  const flush = () => (saveTimer ? save() : saving);

  // --- Actions -------------------------------------------------------------------------------
  $("hs-add").addEventListener("click", () => {
    const [plugin, page] = $("hs-add-src").value.split("|");
    const p = data.catalog.find((x) => x.id === plugin);
    const s = p && p.sources.find((x) => x.page === page);
    if (!s) return;
    let w = Math.min(W, s.width || 800);
    let h = Math.min(H, s.height || 600);
    // Décalé à chaque ajout, pour ne pas empiler les cadres exactement au même endroit.
    const n = cur.items.length % 8;
    const it = { id: "i" + Math.random().toString(36).slice(2, 8), plugin, page, version: null, x: Math.round((W - w) / 2) + n * 40 - 140, y: Math.round((H - h) / 2) + n * 40 - 140, w, h, hidden: false };
    it.x = Math.max(0, Math.min(W - w, it.x)); it.y = Math.max(0, Math.min(H - h, it.y));
    cur.items.push(it);
    selected = it.id;
    changed();
  });

  $("hs-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("hs-name").blur(); } });
  $("hs-name").addEventListener("change", async () => {
    const name = $("hs-name").value.replace(/\s+/g, " ").trim();
    if (!name) { $("hs-name").value = cur.name; return; }
    cur.name = name;
    await save();
    renderTabs();
  });

  async function create(base) {
    await flush();
    const taken = new Set(data.layouts.map((l) => l.name.toLowerCase()));
    let name = base ? base.name + " (copie)" : "Mise en page " + (data.layouts.length + 1);
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = (base ? base.name + " (copie " + n + ")" : "Mise en page " + (data.layouts.length + n));
    try {
      const r = await api("/save", { layout: { name, format: base?.format, items: base ? base.items : [] } });
      data.layouts = r.layouts;
      open(r.layout);
      $("hs-name").focus();
      $("hs-name").select();
    } catch (err) { toast("triangle-exclamation-point", "Scène Hark!", err.message); }
  }
  $("hs-new").addEventListener("click", () => create(null));
  $("hs-dup").addEventListener("click", () => create(cur));

  $("hs-del").addEventListener("click", async () => {
    if (!confirm(`Supprimer la mise en page « ${cur.name} » ? Une source d'OBS qui l'affiche deviendra vide.`)) return;
    clearTimeout(saveTimer); saveTimer = 0;
    try {
      const r = await api("/delete", { id: cur.id });
      data.layouts = r.layouts;
      open(data.layouts[0] || null);
    } catch (err) { status(err.message, "err"); }
  });

  $("hs-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(cur.url); status("✓ Adresse copiée", "ok"); }
    catch { $("hs-url").select(); status("Copie avec Ctrl+C"); }
  });

  $("hs-obs-add").addEventListener("click", async () => {
    await flush();
    try {
      const r = await api("/obs", { id: cur.id, scene: $("hs-obs-scene").value });
      status(r.already ? `Déjà dans « ${r.scene} »` : `✓ Ajoutée dans « ${r.scene} »`, "ok");
      toast("clapperboard", "Scène Hark!", r.already ? `« ${cur.name} » est déjà dans la scène « ${r.scene} ».` : `« ${r.source} » ajoutée dans la scène « ${r.scene} ».`);
    } catch (err) { status(err.message, "err"); }
  });

  // --- Scène automatique : mises en page liées aux scènes d'OBS -------------------------------------
  // Une scène n'est liée qu'à une mise en page : la cocher ici la retire de l'autre (le serveur fait de même).
  function renderLinks() {
    const o = data.obs;
    const owner = (s) => data.layouts.find((l) => l.id !== cur.id && (l.scenes || []).includes(s));
    const linked = data.layouts.flatMap((l) => (l.id === cur.id ? [] : l.scenes || [])).concat(cur.scenes);
    const names = [...new Set([...o.scenes, ...linked])];
    $("hs-links").replaceChildren(...(names.length ? names.map((s) => {
      const c = el("input", { type: "checkbox" });
      c.checked = cur.scenes.includes(s);
      c.addEventListener("change", () => {
        cur.scenes = c.checked ? [...cur.scenes, s] : cur.scenes.filter((x) => x !== s);
        saveLinks();
      });
      const other = !c.checked && owner(s);
      const note = o.connected && !o.scenes.includes(s) ? "absente d'OBS" : other ? `→ ${other.name}` : "";
      return el("label", {}, [c, el("span", { text: s }), ...(note ? [el("small", { text: note })] : [])]);
    }) : [el("p", { class: "sub", text: "OBS n'est pas connecté : ses scènes apparaîtront ici." })]));
    $("hs-fallback").checked = !!cur.fallback;
    $("hs-auto-add").disabled = !o.connected;
    $("hs-delay").value = data.autoDelay || 0;
  }
  async function saveLinks() { const id = cur.id; await save(); if (cur?.id === id) renderLinks(); }
  $("hs-fallback").addEventListener("change", () => { cur.fallback = $("hs-fallback").checked; saveLinks(); });
  $("hs-delay").addEventListener("change", async () => {
    try {
      data.autoDelay = (await api("/delay", { delay: $("hs-delay").value })).delay;
      status(data.autoDelay ? `✓ Changement ${data.autoDelay} ms après le début de la transition` : "✓ Changement dès le début de la transition", "ok");
    } catch (err) { status(err.message, "err"); }
    $("hs-delay").value = data.autoDelay || 0;
  });
  $("hs-auto-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(data.autoUrl); status("✓ Adresse de la scène automatique copiée", "ok"); }
    catch { status("Adresse : " + data.autoUrl); }
  });
  $("hs-auto-add").addEventListener("click", async () => {
    await flush();
    const scenes = data.obs.scenes.filter((s) => data.layouts.some((l) => (l.scenes || []).includes(s)));
    if (!scenes.length) return status("Lie d'abord une mise en page à une scène d'OBS.", "err");
    if (!confirm(`Ajouter la source « Scène automatique » dans OBS, dans ces scènes ?\n\n${scenes.join("\n")}\n\nTes autres sources ne changent pas.`)) return;
    const fixed = [];
    let added = 0;
    try {
      for (const scene of scenes) {
        const r = await api("/obs", { id: "@auto", scene });
        if (!r.already) added++;
        for (const name of r.fixed) fixed.push(`« ${name} » dans « ${scene} »`);
      }
      status(added ? `✓ Ajoutée dans ${added} scène${added > 1 ? "s" : ""}` : "Déjà dans toutes ces scènes", "ok");
      if (fixed.length) alert(`Ces scènes affichent aussi une scène Hark! fixe : tes overlays y seraient en double.\n\n${fixed.join("\n")}\n\nMasque ou retire ces sources dans OBS.`);
    } catch (err) { status(err.message, "err"); }
  });

  // --- Fond de l'aperçu ---------------------------------------------------------------------------
  // Image figée de la scène d'OBS, ou d'une seule de ses sources (à sa place dans la scène), ou image du PC. Reprise à
  // l'ouverture et avec « Actualiser » seulement : un fond qui bouge tout seul laisse un double des overlays que l'on
  // déplace. Seulement dans l'éditeur : la page de la scène (et donc le stream) ne l'affiche jamais.
  let bgAsk = 0; // numéro de la dernière image demandée (une réponse en retard est ignorée)
  function fillSources(sources) {
    const bg = cur.bg;
    const list = sources || (bg.source ? [{ name: bg.source, visible: true }] : []);
    $("hs-bg-source").replaceChildren(el("option", { value: "", text: "Toute la scène" }),
      ...list.map((s) => el("option", { value: s.name, text: s.name + (s.visible ? "" : " (masquée)") })));
    $("hs-bg-source").value = bg.source || "";
  }
  function renderBg() {
    const bg = cur.bg || (cur.bg = { mode: "none", scene: "", source: "", opacity: 60 });
    const o = data.obs;
    $("hs-bg-mode").value = bg.mode;
    const sc = $("hs-bg-scene");
    sc.replaceChildren(...o.scenes.map((s) => el("option", { value: s, text: s })));
    if (o.connected && !o.scenes.includes(bg.scene)) { bg.scene = o.current || o.scenes[0] || ""; bg.source = ""; }
    sc.value = bg.scene;
    fillSources(null);
    $("hs-bg-from").hidden = bg.mode !== "obs";
    sc.disabled = $("hs-bg-source").disabled = $("hs-bg-refresh").disabled = !o.connected;
    $("hs-bg-pick").hidden = bg.mode !== "image";
    $("hs-bg-clear").hidden = bg.mode !== "image" || !bg.image;
    $("hs-bg-op-label").hidden = bg.mode === "none";
    $("hs-bg-op").value = bg.opacity;
    $("hs-bg").style.opacity = bg.opacity / 100;
    bgAsk++;
    if (bg.mode === "image" && bg.image) showBg(`/api/hark-scenes/${encodeURIComponent(cur.id)}/fond?t=${Date.now()}`);
    else if (bg.mode === "obs" && o.connected && bg.scene) capture();
    else showBg(null);
    if (bg.mode === "obs" && !o.connected) status("OBS n'est pas connecté : pas de fond.");
  }
  // place : où poser l'image (source seule) ; sans elle, l'image remplit l'aperçu.
  function showBg(src, place) {
    $("hs-bg").hidden = !src;
    if (!src) return $("hs-bg-img").removeAttribute("src");
    const pc = (v) => v * 100 + "%";
    const p = place || { x: 0, y: 0, w: 1, h: 1, ox: 0, oy: 0, rotation: 0, crop: { left: 0, top: 0, w: 1, h: 1 } };
    const flip = `scale(${p.flipX ? -1 : 1}, ${p.flipY ? -1 : 1})`;
    Object.assign($("hs-bg-box").style, { left: pc(p.x), top: pc(p.y), width: pc(p.w), height: pc(p.h), transformOrigin: `${pc(p.ox)} ${pc(p.oy)}`, transform: p.rotation ? `rotate(${p.rotation}deg)` : "" });
    // Miroir autour du centre de la partie visible (rognage compris).
    const c = p.crop;
    Object.assign($("hs-bg-img").style, { left: pc(-c.left / c.w), top: pc(-c.top / c.h), width: pc(1 / c.w), height: pc(1 / c.h),
      transformOrigin: `${pc(c.left + c.w / 2)} ${pc(c.top + c.h / 2)}`, transform: p.flipX || p.flipY ? flip : "" });
    $("hs-bg-img").src = src;
  }
  async function capture() {
    if (!cur || cur.bg.mode !== "obs") return;
    const n = ++bgAsk;
    const btn = $("hs-bg-refresh");
    btn.disabled = true;
    try {
      const r = await api("/capture", { scene: cur.bg.scene, source: cur.bg.source || "" });
      if (n !== bgAsk) return;
      const gone = cur.bg.source && !r.source && cur.bg.source;
      cur.bg.source = r.source;
      fillSources(r.sources);
      showBg(r.image, r.place);
      if (gone) status(`« ${gone} » n'est plus dans cette scène : toute la scène est affichée.`);
      else if (!r.image) status(`« ${r.source} » n'affiche rien pour l'instant.`);
    } catch (err) { if (n === bgAsk) { showBg(null); status(err.message, "err"); } }
    finally { if (n === bgAsk) btn.disabled = !data.obs.connected; }
  }
  const bgChanged = () => { renderBg(); changed(false); };
  $("hs-bg-mode").addEventListener("change", () => { cur.bg.mode = $("hs-bg-mode").value; bgChanged(); });
  $("hs-bg-scene").addEventListener("change", () => { cur.bg.scene = $("hs-bg-scene").value; cur.bg.source = ""; bgChanged(); });
  $("hs-bg-source").addEventListener("change", () => { cur.bg.source = $("hs-bg-source").value; bgChanged(); });
  $("hs-bg-refresh").addEventListener("click", capture);
  $("hs-bg-op").addEventListener("input", () => { cur.bg.opacity = Number($("hs-bg-op").value); $("hs-bg").style.opacity = cur.bg.opacity / 100; });
  $("hs-bg-op").addEventListener("change", () => changed(false));
  $("hs-bg-pick").addEventListener("click", () => $("hs-bg-file").click());
  // Image du PC : réduite à la taille du format au plus (JPEG), puis envoyée à Hark! (gardée pour cette mise en page).
  $("hs-bg-file").addEventListener("change", async () => {
    const file = $("hs-bg-file").files[0];
    $("hs-bg-file").value = "";
    if (!file) return;
    try {
      const img = await createImageBitmap(file);
      const k = Math.min(1, W / img.width, H / img.height);
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      let q = 0.85;
      let url = c.toDataURL("image/jpeg", q);
      while (url.length > 2_600_000 && q > 0.4) { q -= 0.15; url = c.toDataURL("image/jpeg", q); }
      await api("/background", { id: cur.id, image: url });
      cur.bg.image = true;
      renderBg();
      status("✓ Image de fond enregistrée", "ok");
    } catch (err) { status("Image impossible à utiliser : " + err.message, "err"); }
  });
  $("hs-bg-clear").addEventListener("click", async () => {
    try { await api("/background", { id: cur.id, image: null }); cur.bg.image = false; renderBg(); } catch (err) { status(err.message, "err"); }
  });

  // Leviers retenus d'une visite à l'autre (aimant coupé par défaut).
  for (const id of ["hs-snap", "hs-live", "hs-examples"]) {
    const saved = localStorage.getItem("hark-" + id);
    if (saved !== null) $(id).checked = saved === "1";
    $(id).addEventListener("change", () => localStorage.setItem("hark-" + id, $(id).checked ? "1" : "0"));
  }

  $("hs-live").addEventListener("change", () => { $("hs-preview").style.visibility = $("hs-live").checked ? "" : "hidden"; });
  $("hs-examples").addEventListener("change", () => { if (cur) loadPreview(); });
  // L'aperçu (page de la scène) est prêt : il reçoit la mise en page en cours, même pas encore enregistrée.
  $("hs-preview").addEventListener("load", () => { if (cur) preview(); });
  new ResizeObserver(() => { if (cur && !pane.hidden) render(); }).observe($("hs-stage").parentElement);
  addEventListener("resize", () => { if (cur && !pane.hidden) render(); });

  function restore(state) {
    const s = JSON.parse(state);
    Object.assign(cur, { format: s.format, width: s.width, height: s.height, items: s.items });
    W = cur.width || 1920; H = cur.height || 1080;
    $("hs-format").value = cur.format || "1080p";
    if (!cur.items.some((it) => it.id === selected)) selected = null;
    lastState = state;
    renderObs();
    preview();
    keepHere(render);
    clearTimeout(saveTimer);
    status("…");
    saveTimer = setTimeout(save, 300);
  }
  function undo() { if (!undoStack.length) return status("Rien à annuler"); redoStack.push(lastState); restore(undoStack.pop()); }
  function redo() { if (!redoStack.length) return status("Rien à refaire"); undoStack.push(lastState); restore(redoStack.pop()); }
  function duplicate(it) {
    if (cur.items.length >= 30) return toast("triangle-exclamation-point", "Scène Hark!", "30 overlays au maximum par mise en page.");
    const copy = { ...it, id: "i" + Math.random().toString(36).slice(2, 8), x: Math.min(W - 40, it.x + 40), y: Math.min(H - 40, it.y + 40), locked: false };
    cur.items.splice(cur.items.indexOf(it) + 1, 0, copy);
    selected = copy.id;
    changed();
  }
  // Raccourcis de l'onglet (hors champs de saisie) : Ctrl+Z / Ctrl+Y (ou Ctrl+Maj+Z), Ctrl+D, Suppr, Échap.
  document.addEventListener("keydown", (e) => {
    if (pane.hidden || !cur || e.altKey) return;
    if (e.target.closest && e.target.closest("input, select, textarea, [contenteditable]")) return;
    const k = e.key.toLowerCase();
    const it = cur.items.find((x) => x.id === selected);
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); return redo(); }
    if ((e.ctrlKey || e.metaKey) && k === "d" && it) { e.preventDefault(); return duplicate(it); }
    if ((e.key === "Delete" || e.key === "Backspace") && it && !e.target.closest(".hs-box")) {
      e.preventDefault(); if (it.locked) return sayLocked(it);
      cur.items = cur.items.filter((x) => x !== it); selected = null; return changed();
    }
    if (e.key === "Escape" && it) { selected = null; markSelected(); keepHere(renderList); }
  });

  // Format de la mise en page : les overlays suivent (positions à la même proportion, tailles mises à l'échelle).
  $("hs-format").addEventListener("change", () => {
    const f = data.formats[$("hs-format").value];
    if (!f || !cur) return;
    const kx = f.width / W, ky = f.height / H, k = Math.min(kx, ky);
    for (const it of cur.items) {
      it.w = Math.max(20, Math.round(it.w * k)); it.h = Math.max(20, Math.round(it.h * k));
      it.x = Math.round(it.x * kx); it.y = Math.round(it.y * ky);
      it.x = Math.min(f.width - 40, Math.max(40 - it.w, it.x)); it.y = Math.min(f.height - 40, Math.max(40 - it.h, it.y));
    }
    cur.format = $("hs-format").value;
    cur.width = W = f.width; cur.height = H = f.height;
    renderObs();
    changed();
    toast("layout-template", "Scène Hark!", `Format ${f.label}. Pense à donner cette taille à la source navigateur dans OBS (« Ajouter à OBS » la règle pour une nouvelle source).`);
  });

  // Ouvert à l'onglet ; les outils activés / désactivés relisent la liste.
  window.addEventListener("hark-tab", () => { if (!pane.hidden) load(); });
  if (!pane.hidden) load();
  addEventListener("beforeunload", () => { if (saveTimer) save(); });
})();
