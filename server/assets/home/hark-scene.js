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

  const api = (path, body) => (body ? post("/api/hark-scenes" + path, body) : get("/api/hark-scenes" + path));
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
    const src = `/scene/${encodeURIComponent(cur.id)}?edit=1`;
    if ($("hs-preview").dataset.src !== src) { $("hs-preview").dataset.src = src; $("hs-preview").src = src; }
    $("hs-name").value = cur.name;
    $("hs-url").value = cur.url;
    renderObs();
    renderAddList();
    renderBg();
    render();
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

  // Taille de l'aperçu : toute la largeur, sans dépasser la hauteur de la fenêtre (sur une moitié d'écran, le panneau est
  // dessous : l'aperçu lui laisse de la place).
  const half = matchMedia("(max-width: 1280px)");
  function sizeStage() {
    const avail = $("hs-stage").parentElement.clientWidth || 600;
    const k = Math.min(avail / W, Math.max(290, innerHeight - (half.matches ? 560 : 260)) / H);
    Object.assign($("hs-stage").style, { width: Math.round(W * k) + "px", height: Math.round(H * k) + "px" });
    Object.assign($("hs-preview").style, { width: W + "px", height: H + "px" });
  }
  function render() {
    sizeStage();
    const k = scale();
    $("hs-preview").style.transform = `scale(${k})`;
    $("hs-preview").style.visibility = $("hs-live").checked ? "" : "hidden";
    const boxes = $("hs-boxes");
    boxes.replaceChildren(...cur.items.map((it, z) => {
      const b = el("div", { class: "hs-box" + (it.id === selected ? " on" : "") + (it.hidden ? " off" : "") + (it.missing ? " missing" : ""), tabindex: "0",
        role: "button", "aria-label": labelOf(it) + ` (${it.x}, ${it.y}, ${it.w}×${it.h})`, "data-id": it.id });
      Object.assign(b.style, { left: it.x * k + "px", top: it.y * k + "px", width: it.w * k + "px", height: it.h * k + "px", zIndex: String(z + 1) });
      b.title = labelOf(it); // nom au survol (plus d'étiquette sur l'aperçu)
      b.append(el("span", { class: "hs-handle", "aria-hidden": "true" }));
      b.addEventListener("pointerdown", (e) => startDrag(e, it, e.target.classList.contains("hs-handle")));
      b.addEventListener("keydown", (e) => keyMove(e, it));
      b.addEventListener("focus", () => { if (selected !== it.id) { selected = it.id; renderList(); markSelected(); } });
      return b;
    }));
    renderList();
  }
  const markSelected = () => $("hs-boxes").querySelectorAll(".hs-box").forEach((b) => b.classList.toggle("on", b.dataset.id === selected));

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
      li.append(name, vis);
      if (it.id === selected) {
        const i = cur.items.indexOf(it);
        const up = btn("chevron-up", "Monter (passer devant)", () => { cur.items.splice(i, 1); cur.items.splice(i + 1, 0, it); changed(); });
        up.disabled = i === cur.items.length - 1;
        const down = btn("chevron-down", "Descendre (passer derrière)", () => { cur.items.splice(i, 1); cur.items.splice(i - 1, 0, it); changed(); });
        down.disabled = i === 0;
        const del = btn("x", "Retirer de la scène", () => { cur.items.splice(i, 1); selected = null; changed(); }, "danger");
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
          el("div", { class: "hs-sel-head" }, [el("h2", { text: labelOf(it) }), up, down, btn("copy", "Dupliquer (Ctrl+D)", () => duplicate(it)), del]),
          el("div", { class: "hs-nums" }, [num("x", "X", -W, W), num("y", "Y", -H, H), num("w", "Largeur", 20, W * 2), num("h", "Hauteur", 20, H * 2)]),
          aligns,
          el("label", { class: "hs-field" }, [el("span", { text: "Version affichée" }), vsel]),
          el("label", { class: "hs-switch" }, [el("span", {}, ["Adapter au cadre", el("small", { text: "Agrandit ou réduit le contenu sans le déformer." })]), adapt]),
          ...(base ? [base] : []),
        );
      }
      return li;
    });
    list.replaceChildren(...(rows.length ? rows : [el("li", { class: "sub", text: "Aucun overlay : choisis-en un, puis « Ajouter »." })]));
  }
  const clampNum = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };

  // --- Déplacer, redimensionner ------------------------------------------------------------------
  // Aimant : grille de 20 px, et les bords / le centre de la scène (à 12 px près).
  function snap(v, size, limit, on) {
    if (!on) return Math.round(v);
    for (const t of [0, limit / 2 - size / 2, limit - size]) if (Math.abs(v - t) <= 12) return Math.round(t);
    return Math.round(v / GRID) * GRID;
  }
  function startDrag(e, it, resize) {
    if (e.button !== 0) return;
    e.preventDefault();
    selected = it.id;
    const box = e.currentTarget;
    box.focus({ preventScroll: true });
    markSelected();
    const k = scale();
    const start = { x: e.clientX, y: e.clientY, it: { ...it } };
    const ratio = start.it.w / start.it.h;
    try { box.setPointerCapture(e.pointerId); } catch {}
    const move = (ev) => {
      const dx = (ev.clientX - start.x) / k;
      const dy = (ev.clientY - start.y) / k;
      // Sans aimant par défaut ; Ctrl pendant le geste l'inverse (Alt aussi, comme avant).
      const on = $("hs-snap").checked !== (ev.ctrlKey || ev.altKey);
      if (resize) {
        let w = Math.max(20, start.it.w + dx);
        let h = Math.max(20, start.it.h + dy);
        if (ev.shiftKey) h = w / ratio;
        w = on ? snap(start.it.x + w, 0, W, true) - start.it.x : Math.round(w);
        h = ev.shiftKey ? Math.round(w / ratio) : on ? snap(start.it.y + h, 0, H, true) - start.it.y : Math.round(h);
        it.w = Math.max(20, w); it.h = Math.max(20, h);
      } else {
        // Un overlay peut dépasser du bord, mais 40 px au moins restent dans la scène (pour pouvoir le rattraper).
        it.x = Math.min(W - 40, Math.max(40 - it.w, snap(start.it.x + dx, it.w, W, on)));
        it.y = Math.min(H - 40, Math.max(40 - it.h, snap(start.it.y + dy, it.h, H, on)));
      }
      place(box, it);
      preview();
    };
    const up = () => {
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerup", up);
      box.removeEventListener("pointercancel", up);
      if (it.x !== start.it.x || it.y !== start.it.y || it.w !== start.it.w || it.h !== start.it.h) changed();
      else renderList();
    };
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
  }
  function place(box, it) {
    const k = scale();
    Object.assign(box.style, { left: it.x * k + "px", top: it.y * k + "px", width: it.w * k + "px", height: it.h * k + "px" });
    box.setAttribute("aria-label", labelOf(it) + ` (${it.x}, ${it.y}, ${it.w}×${it.h})`);
  }
  function keyMove(e, it) {
    const d = e.shiftKey ? 10 : 1;
    const moves = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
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
    if (full && !light) render();
    clearTimeout(saveTimer);
    status("…");
    saveTimer = setTimeout(save, light ? 600 : 300);
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const layout = { id: cur.id, name: cur.name, format: cur.format, bg: cur.bg,
      items: cur.items.map(({ id, plugin, page, version, x, y, w, h, hidden, fit, bw, bh }) => ({ id, plugin, page, version, x, y, w, h, hidden, fit, bw, bh })) };
    saving = saving.then(async () => {
      try {
        const r = await api("/save", { layout });
        data.layouts = r.layouts;
        if (cur && cur.id === r.layout.id) { cur.url = r.layout.url; cur.items.forEach((it) => { const n = r.layout.items.find((x) => x.id === it.id); if (n) it.missing = n.missing; }); }
        status("✓ Enregistré", "ok");
      } catch (err) { status(err.message, "err"); }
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
    let name = base ? base.name + " (copie)" : "Scène " + (data.layouts.length + 1);
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = (base ? base.name + " (copie " + n + ")" : "Scène " + (data.layouts.length + n));
    try {
      const r = await api("/save", { layout: { name, items: base ? base.items : [] } });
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

  // --- Fond de l'aperçu ---------------------------------------------------------------------------
  // Capture de la scène d'OBS (reprise toutes les 3 s tant que l'onglet est affiché) ou image du PC. Seulement dans
  // l'éditeur : la page de la scène (et donc le stream) ne l'affiche jamais.
  let bgTimer = 0;
  let bgBusy = false;
  function renderBg() {
    const bg = cur.bg || (cur.bg = { mode: "none", scene: "", opacity: 60 });
    const o = data.obs;
    $("hs-bg-mode").value = bg.mode;
    const sc = $("hs-bg-scene");
    sc.replaceChildren(...o.scenes.map((s) => el("option", { value: s, text: s })));
    if (!o.scenes.includes(bg.scene)) bg.scene = o.current || o.scenes[0] || "";
    sc.value = bg.scene;
    sc.hidden = $("hs-bg-refresh").hidden = bg.mode !== "obs";
    sc.disabled = $("hs-bg-refresh").disabled = !o.connected;
    $("hs-bg-pick").hidden = bg.mode !== "image";
    $("hs-bg-clear").hidden = bg.mode !== "image" || !bg.image;
    $("hs-bg-op-label").hidden = bg.mode === "none";
    $("hs-bg-op").value = bg.opacity;
    $("hs-bg").style.opacity = bg.opacity / 100;
    clearInterval(bgTimer);
    bgTimer = 0;
    if (bg.mode === "image" && bg.image) showBg(`/api/hark-scenes/${encodeURIComponent(cur.id)}/fond?t=${Date.now()}`);
    else if (bg.mode === "obs" && o.connected && bg.scene) { capture(); bgTimer = setInterval(() => { if (!pane.hidden && !document.hidden) capture(); }, 3000); }
    else showBg(null);
    if (bg.mode === "obs" && !o.connected) status("OBS n'est pas connecté : pas de fond.");
  }
  function showBg(src) {
    $("hs-bg").hidden = !src;
    if (src) $("hs-bg").src = src; else $("hs-bg").removeAttribute("src");
  }
  async function capture() {
    if (bgBusy || !cur || cur.bg.mode !== "obs") return;
    bgBusy = true;
    const want = cur.id;
    try {
      const r = await api("/capture", { scene: cur.bg.scene });
      if (cur && cur.id === want && cur.bg.mode === "obs") showBg(r.image);
    } catch (err) { status(err.message, "err"); clearInterval(bgTimer); bgTimer = 0; }
    finally { bgBusy = false; }
  }
  const bgChanged = () => { renderBg(); changed(false); };
  $("hs-bg-mode").addEventListener("change", () => { cur.bg.mode = $("hs-bg-mode").value; bgChanged(); });
  $("hs-bg-scene").addEventListener("change", () => { cur.bg.scene = $("hs-bg-scene").value; bgChanged(); });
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
  for (const id of ["hs-snap", "hs-live"]) {
    const saved = localStorage.getItem("hark-" + id);
    if (saved !== null) $(id).checked = saved === "1";
    $(id).addEventListener("change", () => localStorage.setItem("hark-" + id, $(id).checked ? "1" : "0"));
  }

  $("hs-live").addEventListener("change", () => { $("hs-preview").style.visibility = $("hs-live").checked ? "" : "hidden"; });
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
    render();
    clearTimeout(saveTimer);
    status("…");
    saveTimer = setTimeout(save, 300);
  }
  function undo() { if (!undoStack.length) return status("Rien à annuler"); redoStack.push(lastState); restore(undoStack.pop()); }
  function redo() { if (!redoStack.length) return status("Rien à refaire"); undoStack.push(lastState); restore(redoStack.pop()); }
  function duplicate(it) {
    if (cur.items.length >= 30) return toast("triangle-exclamation-point", "Scène Hark!", "30 overlays au maximum par mise en page.");
    const copy = { ...it, id: "i" + Math.random().toString(36).slice(2, 8), x: Math.min(W - 40, it.x + 40), y: Math.min(H - 40, it.y + 40) };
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
      e.preventDefault(); cur.items = cur.items.filter((x) => x !== it); selected = null; return changed();
    }
    if (e.key === "Escape" && it) { selected = null; markSelected(); renderList(); }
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
