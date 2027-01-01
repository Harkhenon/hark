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
  let extra = new Set(); // choix multiple : les autres overlays choisis avec lui
  let saveTimer = 0;
  // Annuler / refaire (Ctrl+Z, Ctrl+Y) : états successifs de la mise en page ouverte (format et overlays).
  let undoStack = [];
  let redoStack = [];
  let lastState = "";
  let lastPush = 0;
  const snapshot = () => (cur ? JSON.stringify({ format: cur.format, width: cur.width, height: cur.height, playing, items: cur.items }) : "");
  // « Sans jeu » / « Avec un jeu » (jeu capturé par OBS) : cur.items porte toujours la disposition affichée, que tout l'éditeur
  // modifie. Avec un jeu, celle d'origine est gardée dans it.base ; it.game n'est enregistré que s'il diffère (null : pareil).
  let playing = false;
  const placeOf = ({ version, x, y, w, h, hidden, fit, bw, bh, persp }) => ({ version: version || null, x, y, w, h, hidden: !!hidden, fit: !!fit, bw, bh, persp: persp || null });
  const differs = (it) => !!it.base && JSON.stringify(placeOf(it)) !== JSON.stringify(placeOf(it.base));
  function asSaved(it) {
    if (!it.base) return { ...it, game: it.game ? placeOf(it.game) : null };
    const { base, ...rest } = it;
    return { ...rest, ...placeOf(base), game: differs(it) ? placeOf(it) : null };
  }
  function setPlaying(on) {
    cur.items = cur.items.map(asSaved);
    playing = on;
    if (on) for (const it of cur.items) { it.base = placeOf(it); if (it.game) Object.assign(it, placeOf(it.game)); }
  }
  function renderWhen() {
    for (const [id, on] of [["hs-when-off", !playing], ["hs-when-on", playing]]) { $(id).classList.toggle("active", on); $(id).setAttribute("aria-pressed", String(on)); }
    $("hs-when-help").hidden = !playing;
    $("hs-glide").checked = data.glide !== false;
    $("hs-when-text").textContent = "Affiché quand OBS montre un jeu. Ce que tu ne changes pas reste comme sans jeu."
      + (data.game?.available ? "" : " Détection inactive pour l'instant : elle marche quand c'est OBS qui lance Hark!.");
  }
  for (const [id, on] of [["hs-when-off", false], ["hs-when-on", true]]) $(id).addEventListener("click", () => {
    if (!cur || playing === on) return;
    setPlaying(on);
    lastState = snapshot(); // changer de vue ne s'annule pas
    warp = null;
    renderWhen(); preview(); render();
  });
  $("hs-glide").addEventListener("change", async () => {
    try {
      data.glide = (await api("/glide", { glide: $("hs-glide").checked })).glide;
      status(data.glide ? "✓ Les overlays glisseront vers leur place" : "✓ Les overlays changeront de place d'un coup", "ok");
    } catch (err) { status(err.message, "err"); }
    $("hs-glide").checked = data.glide !== false;
  });
  let saving = Promise.resolve();
  let edits = 0; // compte les changements : une lecture commencée avant l'un d'eux est périmée
  let unsaved = false; // le dernier enregistrement a échoué

  const api = (path, body) => (body ? post("/api/hark-scenes" + path, body, 15000) : get("/api/hark-scenes" + path));
  const status = (text, kind) => { $("hs-status").textContent = text || ""; $("hs-status").className = "hark-status" + (kind ? " " + kind : ""); };

  // --- Choix : un overlay, ou plusieurs (Maj + clic, cadre tracé dans le vide, Ctrl+A) -----------------------
  function pick(id, others = []) { selected = id; extra = new Set(id ? others : []); extra.delete(id); if (id !== warp || extra.size) warp = null; }
  const isOn = (it) => it.id === selected || extra.has(it.id);
  // Overlays choisis ensemble ; un overlay verrouillé reste seul.
  function chosen() {
    const all = cur ? cur.items.filter(isOn) : [];
    return all.length > 1 ? all.filter((it) => !it.locked) : all;
  }
  const many = () => chosen().length > 1;
  function toggle(it) {
    if (it.locked) return sayLocked(it);
    const ids = chosen().filter((o) => !o.locked).map((o) => o.id), rest = ids.filter((id) => id !== it.id);
    if (rest.length < ids.length) pick(rest.at(-1) || null, rest); else pick(it.id, rest);
  }

  // --- Chargement -------------------------------------------------------------------------
  async function load(keep) {
    // Un changement pas encore enregistré (ou fait pendant la lecture) ne doit pas être remplacé par l'ancien état.
    let seen;
    try { do { await flush(); seen = edits; data = await api(""); } while (saveTimer || edits !== seen); } catch (err) { showEditor(false); $("hs-empty").textContent = "Impossible de lire les scènes Hark! : " + err.message; return; }
    if (unsaved && cur && data.layouts.some((l) => l.id === cur.id)) return renderTabs(); // garde ce qui n'a pas pu être enregistré
    const want = keep || cur?.id || location.hash.split("/")[1] || mains()[0]?.id;
    open(data.layouts.find((l) => l.id === want) || mains()[0] || null);
  }
  // Version verticale d'une mise en page : une mise en page à part, rattachée par « of » (core/hark-scenes.js).
  const mains = () => data.layouts.filter((l) => !l.of);
  const verticalOf = (l) => data.layouts.find((v) => v.of === l.id);

  // Sans mise en page : seulement le message et « Nouvelle ».
  function showEditor(on) {
    $("hs").classList.toggle("vide", !on);
    $("hs-empty").hidden = on;
    $("hs-main").hidden = !on;
  }

  function open(layout) {
    // D'une version à l'autre (horizontale, verticale) : même vue avec ou sans jeu, même overlay choisi.
    const near = !!layout && !!cur && (layout.of || layout.id) === (cur.of || cur.id);
    const same = playing && near;
    playing = false;
    if (!near) pick(null); // une copie garde les mêmes identifiants d'overlays
    cur = layout ? JSON.parse(JSON.stringify(layout)) : null;
    pick(cur && cur.items.some((it) => it.id === selected) ? selected : null);
    renderTabs();
    renderSide();
    showEditor(!!cur);
    if (!cur) {
      $("hs-empty").textContent = data.catalog.length
        ? "Aucune mise en page pour l'instant : clique sur « Nouvelle » pour commencer."
        : "Aucune mise en page. Active d'abord un outil qui s'affiche dans OBS (Mes outils), puis crée une mise en page.";
      return;
    }
    W = cur.width || 1920;
    H = cur.height || 1080;
    if (same) setPlaying(true);
    renderWhen();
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
    $("hs-layouts").replaceChildren(...mains().map((l) => el("option", { value: l.id, text: l.name })));
    $("hs-layouts").value = cur?.of || cur?.id || "";
    $("hs-layouts").hidden = !data.layouts.length;
  }
  $("hs-layouts").addEventListener("change", () => { const id = $("hs-layouts").value; flush().then(() => open(data.layouts.find((x) => x.id === id))); });

  // Horizontale / Verticale : le second bouton crée la version verticale tant qu'elle n'existe pas.
  function renderSide() {
    const v = !!cur?.of, made = v || (!!cur && !!verticalOf(cur));
    $("hs-side").hidden = !cur || (!v && cur.format === "vertical"); // déjà verticale : pas d'autre version
    for (const [id, on] of [["hs-side-h", !v], ["hs-side-v", v]]) { $(id).classList.toggle("active", on); $(id).setAttribute("aria-pressed", String(on)); }
    $("hs-side-v").textContent = made ? "Verticale" : "+ Verticale";
    $("hs-side-v").title = made ? "" : "Créer la version verticale, pour un live en 1080×1920 en même temps que l'horizontal";
    for (const id of ["hs-auto", "hs-only", "hs-name-row", "hs-dup"]) $(id).hidden = v;
    $("hs-model").hidden = !v;
    renderSafe();
    $("hs-vert").hidden = !v;
    $("hs-vert-url").value = data.autoVerticalUrl || "";
    if (v) loadCanvas();
    $("hs-del").textContent = v ? "Supprimer la version verticale" : "Supprimer";
  }
  // Places du modèle vertical (Geo.vertical) pour ces overlays enregistrés ; main : l'horizontale, pour leur taille d'origine.
  // Avec un jeu, seules la version et la visibilité diffèrent ; la perspective, faite pour un autre décor, est retirée.
  // Lecteur de Chillhop : du son seulement, donc rien à montrer dans une version muette.
  const soundOnly = (it) => it.plugin === "chillhop" && it.page.startsWith("player.html");
  function modelItems(items, main) {
    const places = Geo.vertical(items.map((it) => {
      const like = main?.items.find((o) => o.id === it.id && o.page === it.page) || null;
      const s = data.catalog.find((p) => p.id === it.plugin)?.sources.find((x) => x.page === it.page);
      const from = like ? (like.fit ? { w: like.bw, h: like.bh } : like) : { w: s?.width || it.w, h: s?.height || it.h };
      const full = (w, h, o) => w >= o.width * 0.9 && h >= o.height * 0.9;
      return { plugin: it.plugin, w: from.w, h: from.h, hidden: soundOnly(it) || (it.hidden && (!it.game || it.game.hidden)),
        full: like ? full(like.w, like.h, main) : full(from.w, from.h, { width: 1920, height: 1080 }) };
    }));
    return items.map((it, i) => {
      const at = { ...places[i], persp: null };
      return { ...it, ...at, game: it.game && { ...it.game, ...at } };
    });
  }
  // Au départ : les overlays de l'horizontale, rangés selon le modèle.
  async function makeVertical(main, copyOf = null) {
    const items = copyOf ? payload(copyOf).items : modelItems(payload(main).items, main).map((it) => ({ ...it, locked: false, ...(soundOnly(it) ? { hidden: true, game: null } : {}) }));
    const r = await api("/save", { layout: { name: main.name, of: main.id, format: "vertical", items } });
    data.layouts = r.layouts;
    return r.layout;
  }
  let switching = false;
  async function showSide(vertical) {
    if (!cur || switching || vertical === !!cur.of) return;
    switching = true;
    try {
      await flush();
      if (unsaved) return; // rien ne se perd : le message d'erreur est déjà affiché
      const main = data.layouts.find((l) => l.id === (cur.of || cur.id)), made = !vertical || !!verticalOf(main);
      open(made ? (vertical ? verticalOf(main) : main) : await makeVertical(main));
      if (!made) toast("layout-template", "Scène Hark!", `Version verticale de « ${main.name} » créée avec les mêmes overlays, déjà rangés. Déplace-les à ton goût : l'horizontale ne bouge pas.`);
    } catch (err) { toast("triangle-exclamation-point", "Scène Hark!", err.message); }
    finally { switching = false; }
  }
  // Cadre vertical d'OBS (Aitum Vertical) : ses scènes, à cocher pour y poser la source. Relu en revenant d'OBS.
  let canvasAsk = 0, adding = false;
  async function loadCanvas() {
    const n = ++canvasAsk;
    let r = null, why = "";
    try { r = await api("/vertical", {}); } catch (err) { why = err.message; }
    if (n !== canvasAsk || !cur?.of) return;
    const c = r?.canvas, scenes = c?.scenes || [], picked = new Set([...$("hs-canvas-scenes").querySelectorAll("input:checked:enabled")].map((i) => i.value));
    $("hs-canvas").hidden = !scenes.length;
    $("hs-canvas-name").textContent = c ? `Scènes de « ${c.name} »` : "";
    HarkDom.keepFocus($("hs-canvas-scenes"), () => $("hs-canvas-scenes").replaceChildren(...scenes.map((s) => {
      const i = el("input", { type: "checkbox", value: s.name, "data-id": s.name });
      i.checked = s.has || picked.has(s.name) || scenes.length === 1;
      i.disabled = s.has;
      i.addEventListener("change", canvasButton);
      return el("label", {}, [i, el("span", { text: s.name }), ...(s.has ? [el("small", { text: "déjà posée" })] : [])]);
    })));
    $("hs-canvas-row").hidden = !scenes.some((s) => !s.has);
    canvasButton();
    const help = why || (!r.connected ? "OBS n'est pas connecté : ouvre-le, et Hark! pourra y poser la source."
      : !c ? "Pas de cadre vertical trouvé dans OBS. Avec le plugin Aitum Vertical et un OBS à jour, Hark! y pose la source pour toi."
      : !scenes.length ? `« ${c.name} » n'a pas encore de scène : crées-en une dans OBS.` : "");
    $("hs-canvas-help").hidden = !help;
    $("hs-canvas-help").textContent = help;
    if (help) $("hs-vert-hand").open = true;
  }
  const toPose = () => [...$("hs-canvas-scenes").querySelectorAll("input:checked:enabled")].map((i) => i.value);
  function canvasButton() { $("hs-canvas-add").disabled = adding || !toPose().length; }
  $("hs-canvas-add").addEventListener("click", async () => {
    if (adding) return;
    adding = true; canvasButton();
    try {
      const r = await api("/vertical-add", { scenes: toPose() });
      toast("clapperboard", "Scène Hark!", r.added.length ? `« ${r.source} » ajoutée dans « ${r.canvas} » : ${r.added.join(", ")}.` : "Déjà dans ces scènes.");
    } catch (err) { toast("triangle-exclamation-point", "Scène Hark!", "Pas ajoutée : " + err.message); }
    adding = false;
    loadCanvas();
  });
  addEventListener("focus", () => { if (cur?.of && !pane.hidden) loadCanvas(); });

  // Zones recouvertes par l'application du téléphone, sur toute mise en page verticale.
  const safeOn = () => cur?.format === "vertical" && $("hs-safe-on").checked;
  function renderSafe() {
    const on = safeOn(), pc = (v, max) => (v / max) * 100 + "%", { top, right, bottom } = Geo.PHONE;
    $("hs-safe-row").hidden = cur?.format !== "vertical";
    $("hs-safe").hidden = $("hs-safe-help").hidden = !on;
    const [a, b, c] = $("hs-safe").children;
    Object.assign(a.style, { left: 0, right: 0, top: 0, height: pc(top, 1920) });
    Object.assign(b.style, { left: 0, right: 0, bottom: 0, height: pc(bottom, 1920) });
    Object.assign(c.style, { right: 0, top: pc(top, 1920), bottom: pc(bottom, 1920), width: pc(right, 1080) });
  }
  $("hs-safe-on").addEventListener("change", renderSafe);
  $("hs-model").addEventListener("click", () => {
    if (!cur?.of) return;
    const open = cur.items.filter((it) => !it.locked), saved = payload(cur).items;
    const placed = new Map(modelItems(saved, pairOf()).map((it) => [it.id, it]));
    for (const it of open) {
      const p = placed.get(it.id), at = { x: p.x, y: p.y, w: p.w, h: p.h, fit: p.fit, bw: p.bw, bh: p.bh, persp: null };
      for (const place of [it, it.base || it.game]) if (place) Object.assign(place, at);
    }
    warp = null;
    changed();
    toast("layout-template", "Scène Hark!", "Overlays remis à leur place de départ" + (open.length < cur.items.length ? ", sauf ceux qui sont verrouillés." : ".") + " Ctrl+Z pour annuler.");
  });
  $("hs-side-h").addEventListener("click", () => showSide(false));
  $("hs-side-v").addEventListener("click", () => showSide(true));
  $("hs-vert-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(data.autoVerticalUrl); status("✓ Adresse copiée", "ok"); }
    catch { $("hs-vert-url").select(); status("Copie avec Ctrl+C"); }
  });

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
    // D'abord les overlays de l'autre version (horizontale ou verticale) qui manquent ici.
    const pair = pairOf(), lacking = missingHere();
    if (lacking.length) opts.splice(0, opts.length, el("optgroup", { label: pair.of ? "Dans la version verticale" : "Dans la version horizontale" }, lacking.map((it) => el("option", { value: "@" + it.id, text: labelOf(it) }))),
      el("optgroup", { label: "Tous les overlays" }, [...opts]));
    // Refaite seulement si elle change, et sans perdre le choix en cours.
    const sig = JSON.stringify([cur.id, opts.map((o) => o.outerHTML)]), was = $("hs-add-src").value, gone = lacking.map((it) => it.id).join();
    const same = $("hs-add-src").dataset.of === cur.id && (!gone || $("hs-add-src").dataset.gone === gone); // un nouveau manquant : proposé
    if ($("hs-add-src").dataset.sig === sig) return;
    Object.assign($("hs-add-src").dataset, { sig, of: cur.id, gone });
    $("hs-add-src").replaceChildren(...(opts.length ? opts : [el("option", { value: "", text: "Aucun outil actif qui s'affiche dans OBS" })]));
    $("hs-add-src").disabled = $("hs-add").disabled = !opts.length;
    if (same && [...$("hs-add-src").options].some((o) => o.value === was)) $("hs-add-src").value = was;
  }
  const pairOf = () => (cur.of ? data.layouts.find((l) => l.id === cur.of) : verticalOf(cur));
  function missingHere() {
    const like = (a, b) => a.plugin === b.plugin && a.page === b.page && (a.version || "") === (b.version || "");
    return (pairOf()?.items || []).filter((it) => !it.missing && !cur.items.some((o) => o.id === it.id || like(o, it)));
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
    const now = document.activeElement;
    // Perdu aussi : un coin de perspective redevenu simple poignée, ou un cadre qui n'est plus choisi (les flèches y resteraient).
    const kept = had.isConnected && had.getClientRects().length && !(had.matches(".hs-grip") && !had.hasAttribute("tabindex")) && !(had.matches(".hs-box") && !had.classList.contains("on"));
    if (!inside || kept || (now !== had && pane.contains(now))) return;
    ((selected && $("hs-boxes").querySelector(`[data-id="${selected}"]`)) || $("hs-items").querySelector(`[data-id="${had.dataset.id || ""}"]`) || $("hs-items").querySelector(".hs-item-name") || $("hs-add-src")).focus({ preventScroll: true });
  }
  function render() {
    sizeStage();
    const k = scale();
    $("hs-preview").style.transform = `scale(${k})`;
    $("hs-preview").style.visibility = $("hs-live").checked ? "" : "hidden";
    const boxes = $("hs-boxes");
    boxes.replaceChildren(...cur.items.map((it, z) => {
      const b = el("div", { class: "hs-box" + (isOn(it) ? " on" : "") + (it.hidden ? " off" : "") + (it.missing ? " missing" : "") + (it.locked ? " locked" : ""), tabindex: "0",
        role: "button", "aria-label": labelOf(it) + ` (${it.x}, ${it.y}, ${it.w}×${it.h})`, "aria-pressed": String(isOn(it)), "data-id": it.id });
      Object.assign(b.style, frameStyle(it, k), { zIndex: String(z + 1) });
      b.title = labelOf(it); // nom au survol (plus d'étiquette sur l'aperçu)
      b.addEventListener("pointerdown", (e) => startDrag(e, it, ""));
      b.addEventListener("keydown", (e) => keyMove(e, it));
      b.addEventListener("focus", () => { if (!isOn(it)) { pick(it.id); renderList(); markSelected(); } });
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
    $("hs-boxes").querySelectorAll(".hs-box").forEach((b) => {
      const on = isOn({ id: b.dataset.id });
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    placeGrips();
  }

  // Liste des overlays : le premier de la liste est dessus (l'inverse de l'ordre d'empilement).
  function renderList() {
    const list = $("hs-items");
    $("hs-sel").hidden = !cur.items.length;
    $("hs-sel").replaceChildren(el("h2", { text: "Réglages" }), el("p", { class: "sub", text: "Choisis un overlay, ici ou dans l'aperçu, pour le régler. Maj + clic : plusieurs à la fois." }));
    const group = many();
    const rows = [...cur.items].reverse().map((it) => {
      const p = data.catalog.find((x) => x.id === it.plugin);
      const li = el("li", { class: isOn(it) ? "on" : "" });
      const name = el("button", { type: "button", class: "hs-item-name", "aria-pressed": String(isOn(it)), "data-id": it.id, text: labelOf(it) + (it.missing ? " — outil désactivé" : "") });
      name.addEventListener("click", (e) => {
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          toggle(it); markSelected(); renderList();
          return list.querySelector(`.hs-item-name[data-id="${it.id}"]`).focus({ preventScroll: true });
        }
        pick(it.id); markSelected(); renderList(); $("hs-boxes").querySelector(`[data-id="${it.id}"]`)?.focus({ preventScroll: true });
      });
      const vis = el("input", { type: "checkbox", role: "switch", title: "Visible", "aria-label": "Visible : " + labelOf(it) });
      vis.checked = !it.hidden;
      vis.addEventListener("change", () => { it.hidden = !vis.checked; changed(); });
      const btn = iconBtn(labelOf(it));
      if (it.locked) name.prepend(el("span", { "data-icon": "lock", role: "img", "aria-label": "Verrouillé" }));
      li.append(name, vis);
      if (it.id === selected && !group) {
        const i = cur.items.indexOf(it);
        const up = btn("chevron-up", "Monter (passer devant)", () => { cur.items.splice(i, 1); cur.items.splice(i + 1, 0, it); changed(); });
        up.disabled = i === cur.items.length - 1;
        const down = btn("chevron-down", "Descendre (passer derrière)", () => { cur.items.splice(i, 1); cur.items.splice(i - 1, 0, it); changed(); });
        down.disabled = i === 0;
        const del = btn("x", playing && !it.base.hidden ? "Masquer avec un jeu" : "Retirer de la scène", () => takeOut([it]), "danger");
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
          el("div", { class: "hs-sel-head" }, [el("h2", { text: labelOf(it) }), up, down, lock, btn("copy", "Dupliquer (Ctrl+D)", () => duplicate([it])), del]),
          ...sameRow([it]),
          el("fieldset", { class: "hs-place", disabled: it.locked, "aria-label": "Place et taille" }, [
          el("div", { class: "hs-nums" }, [num("x", "X", -W, W), num("y", "Y", -H, H), num("w", "Largeur", 20, W * 2), num("h", "Hauteur", 20, H * 2)]),
          aligns,
          el("label", { class: "hs-switch" }, [el("span", {}, ["Adapter au cadre", el("small", { text: "Agrandit ou réduit le contenu sans le déformer." })]), adapt]),
          ...(base ? [base] : []),
          el("label", { class: "hs-switch" }, [el("span", {}, ["Régler la perspective", el("small", { text: "Tire chaque coin pour coller l'overlay à ton décor." })]), tilt]),
          ...(flat ? [flat] : []),
          ]),
          el("label", { class: "hs-field" }, [el("span", { text: "Version affichée" }), vsel]),
          ...copyRow([it]),
        );
      }
      return li;
    });
    renderAddList();
    list.replaceChildren(...(rows.length ? rows : [el("li", { class: "sub", text: "Aucun overlay : choisis-en un, puis « Ajouter »." })]));
    if (group) renderGroup(chosen());
  }
  const iconBtn = (who) => (icon, title, fn, cls = "") => {
    const b = el("button", { type: "button", class: "btn icon small " + cls, title, "aria-label": title + " : " + who, "data-icon": icon });
    b.addEventListener("click", fn);
    return b;
  };

  // Réglages de plusieurs overlays : les aligner entre eux, les espacer, placer l'ensemble dans la scène.
  const SIDES = [["left", "align-start-vertical", "Aligner à gauche"], ["center", "align-center-vertical", "Centrer horizontalement"], ["right", "align-end-vertical", "Aligner à droite"],
    ["top", "align-start-horizontal", "Aligner en haut"], ["middle", "align-center-horizontal", "Centrer verticalement"], ["bottom", "align-end-horizontal", "Aligner en bas"]];
  function renderGroup(items) {
    const n = items.length, btn = iconBtn(n + " overlays");
    const shift = (moves) => { items.forEach((it, i) => { it.x += moves[i].dx; it.y += moves[i].dy; Object.assign(it, Geo.hold(it, W, H)); }); changed(); };
    const row = (name, buttons) => el("div", { class: "hs-field" }, [el("span", { text: name }), el("div", { class: "hs-align", role: "group", "aria-label": name }, buttons)]);
    const spread = (text, axis) => { const b = el("button", { type: "button", class: "btn small", text }); b.addEventListener("click", () => shift(Geo.spread(items, axis))); return b; };
    $("hs-sel").replaceChildren(
      el("div", { class: "hs-sel-head" }, [el("h2", { text: n + " overlays choisis" }),
        btn("lock-open", "Verrouiller la place", () => { items.forEach((it) => { it.locked = true; }); pick(null); changed(); }),
        btn("copy", "Dupliquer (Ctrl+D)", () => duplicate(items)),
        btn("x", playing && !items.every((it) => it.base.hidden) ? "Masquer avec un jeu" : "Retirer de la scène", removeChosen, "danger")]),
      ...sameRow(items),
      row("Aligner entre eux", SIDES.map(([side, icon, title]) => btn(icon, title + ", entre eux", () => shift(Geo.align(items, side, Geo.union(items)))))),
      ...(n > 2 ? [row("Espacer régulièrement", [spread("En largeur", "x"), spread("En hauteur", "y")])] : []),
      row("Placer l'ensemble dans la scène", SIDES.map(([side, icon, title]) => btn(icon, title + ", ensemble", () => {
        const d = Geo.align([Geo.union(items)], side, { x: 0, y: 0, w: W, h: H })[0];
        shift(items.map(() => d));
      }))),
      ...copyRow(items),
    );
  }
  function removeChosen() {
    const gone = chosen();
    if (gone.length === 1 && gone[0].locked) return sayLocked(gone[0]);
    takeOut(gone);
  }
  // Avec un jeu : masqué dans ce cas seulement, il reste sans jeu. Retiré partout s'il n'existe qu'avec un jeu.
  function takeOut(gone) {
    const kept = playing ? gone.filter((it) => !it.base.hidden) : [];
    for (const it of kept) it.hidden = true;
    cur.items = cur.items.filter((it) => !gone.includes(it) || kept.includes(it));
    pick(null);
    changed();
    if (kept.length) toast("gamepad-2", "Scène Hark!", "Masqué quand un jeu est détecté. Pour le retirer partout, passe sur « Sans jeu ».");
  }
  // Avec un jeu : ce qui diffère de « Sans jeu », et de quoi y revenir.
  function sameRow(items) {
    const other = playing ? items.filter(differs) : [];
    if (!other.length) return [];
    if (other.every((it) => it.base.hidden && !it.hidden)) return [el("p", { class: "sub", text: "Visible seulement avec un jeu." })];
    const b = el("button", { type: "button", class: "btn small", text: "Remettre comme sans jeu" });
    b.addEventListener("click", () => { for (const it of other) Object.assign(it, placeOf(it.base)); changed(); });
    return [el("div", { class: "hs-row" }, [b])];
  }

  // Copier vers une autre mise en page, à la même place et à la même taille.
  let copyTarget = "", copying = false;
  function copyRow(items) {
    const others = data.layouts.filter((l) => l.id !== cur.id);
    if (!others.length) return [];
    const to = el("select", { "aria-label": "Mise en page où copier" }, others.map((l) => el("option", { value: l.id, text: l.name })));
    if (others.some((l) => l.id === copyTarget)) to.value = copyTarget;
    to.addEventListener("change", () => { copyTarget = to.value; });
    const go = el("button", { type: "button", class: "btn small", text: "Copier" });
    go.addEventListener("click", async () => { if (copying) return; copying = true; await copyTo(items, to.value); copying = false; });
    return [el("div", { class: "hs-field" }, [el("span", { text: "Copier vers une autre mise en page" }), el("div", { class: "hs-row" }, [to, go])])];
  }
  async function copyTo(items, id) {
    const from = { w: W, h: H }, list = JSON.parse(JSON.stringify(items)), names = list.map((it) => `« ${labelOf(it)} »`);
    await flush();
    try {
      const read = async () => { // relue : elle a pu changer dans un autre onglet
        const l = (await api("")).layouts.find((x) => x.id === id);
        if (!l) throw new Error("Cette mise en page n'existe plus.");
        return l;
      };
      const to = await read(), asSeen = JSON.stringify(payload(to)), kx = to.width / from.w, ky = to.height / from.h;
      const places = list.map((it) => Geo.fitTo(it, kx, ky, to.width, to.height));
      // Déjà dans l'autre mise en page (même overlay, même version) : il y prend cette place, au lieu d'être en double.
      // Plusieurs pareils là-bas : celui d'une copie précédente (même identifiant), sinon le plus proche.
      const free = [...to.items], twins = list.map(() => null);
      const like = (o, it) => o.plugin === it.plugin && o.page === it.page && (o.version || "") === (it.version || "");
      const take = (i, o) => { if (o) twins[i] = free.splice(free.indexOf(o), 1)[0]; };
      list.forEach((it, i) => take(i, free.find((o) => o.id === it.id && like(o, it))));
      list.forEach((it, i) => {
        const far = (o) => Math.hypot(o.x - places[i].x, o.y - places[i].y);
        if (!twins[i]) take(i, free.filter((o) => like(o, it)).sort((a, b) => far(a) - far(b))[0]);
      });
      const stuck = names.filter((_, i) => twins[i]?.locked), there = names.filter((_, i) => twins[i] && !twins[i].locked);
      if (there.length && !confirm(`Déjà dans « ${to.name} » : ${there.join(", ")}. Lui donner la même place et la même taille qu'ici ?`.replace("Lui", there.length > 1 ? "Leur" : "Lui"))) return;
      if (to.items.length + twins.filter((t) => !t).length > 30) throw new Error("30 overlays au maximum par mise en page.");
      if (there.length && JSON.stringify(payload(await read())) !== asSeen) throw new Error(`« ${to.name} » vient de changer ailleurs. Recommence.`);
      list.forEach((it, i) => {
        const place = { ...places[i], fit: it.fit, bw: it.bw, bh: it.bh, persp: it.persp };
        if (!twins[i]) to.items.push({ ...it, ...place, base: undefined, game: null, id: to.items.some((o) => o.id === it.id) ? newId() : it.id, locked: false });
        else if (!twins[i].locked) Object.assign(twins[i], place);
      });
      if (stuck.length < list.length) data.layouts = (await api("/save", { layout: payload(to) })).layouts;
      const done = list.length - stuck.length;
      toast(done ? "copy" : "lock", "Scène Hark!", [done && `${done > 1 ? done + " overlays copiés" : names[twins.findIndex((t) => !t?.locked)] + " copié"} dans « ${to.name} ».`,
        stuck.length && `Verrouillé dans « ${to.name} », pas changé : ${stuck.join(", ")}.`].filter(Boolean).join(" "));
    } catch (err) { toast("triangle-exclamation-point", "Scène Hark!", "Pas copié : " + err.message); }
  }
  const newId = () => "i" + Math.random().toString(36).slice(2, 8);
  const clampNum = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };

  // --- Déplacer, redimensionner ------------------------------------------------------------------
  // Repères : lignes montrées quand l'overlay s'aligne avec la scène ou un autre overlay. Aimant mis : il y est attiré à
  // 12 px près, sinon la grille de 20 px. Aimant coupé (par défaut) : seulement au pixel de l'écran près, sans l'attirer.
  const Geo = HarkSceneGeometry;
  const linesFor = (moved) => Geo.linesOf(cur.items.filter((o) => !moved.includes(o) && !o.hidden).map(HarkQuad.bounds).concat(safeOn() ? [Geo.SAFE] : []), W, H);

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
    const again = selected === it.id && !many(); // déjà choisi : un simple clic passe à l'overlay du dessous
    const more = e.shiftKey && !dir, was = isOn(it); // Maj + clic : l'ajoute aux autres, ou l'enlève (au relâchement)
    if (more && !was) toggle(it); else if (!was) pick(it.id);
    if (many() || (more && was)) return dragGroup(e, it, more, was);
    const box = boxOf(it), held = e.currentTarget;
    const point = dir && warp === it.id ? CORNERS.indexOf(dir) : -1; // perspective : un coin seul
    (point >= 0 ? held : box).focus({ preventScroll: true });
    markSelected();
    const k = scale();
    const start = { x: e.clientX, y: e.clientY, it: { x: it.x, y: it.y, w: it.w, h: it.h, persp: it.persp } };
    const before = JSON.stringify(start.it), seen = HarkQuad.bounds(it);
    const lines = linesFor([it]);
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
        if (next) { pick(next.id); markSelected(); boxOf(next).focus({ preventScroll: true }); }
        renderList();
      }
      showSettings();
    };
    held.addEventListener("pointermove", move);
    held.addEventListener("pointerup", up);
    held.addEventListener("pointercancel", up);
  }
  // Panneau qui défile tout seul (moitié d'écran) : les réglages de l'overlay choisi viennent à l'écran.
  function showSettings() {
    const side = $("hs-sel").parentElement;
    const below = $("hs-sel").getBoundingClientRect().top - side.getBoundingClientRect().top;
    if (half.matches && side.scrollHeight > side.clientHeight) side.scrollTo({ top: side.scrollTop + below, behavior: "smooth" });
  }
  // Plusieurs overlays : ils bougent ensemble, l'ensemble s'aligne sur les repères. Un simple clic ne garde que celui-ci.
  function dragGroup(e, it, more, was) {
    const items = chosen(), held = e.currentTarget, k = scale(), lines = linesFor(items);
    const start = items.map((o) => ({ ...o }));
    let moving = false, gone = false;
    boxOf(it).focus({ preventScroll: true });
    markSelected();
    try { held.setPointerCapture(e.pointerId); } catch {}
    const move = (ev) => {
      if (!moving && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      moving = true;
      const on = $("hs-snap").checked !== (ev.ctrlKey || ev.altKey);
      const d = Geo.moveAll(start, (ev.clientX - e.clientX) / k, (ev.clientY - e.clientY) / k, { lines, W, H, tol: on ? 12 : 1 / k, grid: on ? GRID : 0 });
      items.forEach((o, i) => { o.x = start[i].x + d.dx; o.y = start[i].y + d.dy; place(boxOf(o), o); });
      gone = !!(d.dx || d.dy);
      const all = Geo.union(items);
      showGuides(Geo.touching(all, lines));
      measure(all, `X ${Math.round(all.x)}  Y ${Math.round(all.y)}  ·  ${items.length > 1 ? items.length + " overlays" : `${items[0].w} × ${items[0].h}`}`);
      preview();
    };
    const up = (ev) => {
      for (const [type, fn] of listeners) held.removeEventListener(type, fn);
      showGuides(null);
      measure(null);
      if (gone) return changed();
      if (!moving && ev.type === "pointerup" && (was || !more)) {
        if (more) toggle(it); else pick(it.id);
        keepHere(() => { markSelected(); renderList(); });
        if (selected) boxOf({ id: selected }).focus({ preventScroll: true });
      }
      renderList();
      showSettings();
    };
    const listeners = [["pointermove", move], ["pointerup", up], ["pointercancel", up]];
    for (const [type, fn] of listeners) held.addEventListener(type, fn);
  }
  // Cadre tracé dans le vide de l'aperçu : choisit les overlays entièrement dedans (Maj : en plus des autres). Un clic : aucun.
  $("hs-boxes").addEventListener("pointerdown", (e) => {
    const boxes = e.currentTarget;
    if (e.button !== 0 || e.target !== boxes || !cur) return;
    e.preventDefault();
    const r = boxes.getBoundingClientRect(), k = scale(), band = el("div", { class: "hs-band" });
    const x0 = e.clientX - r.left, y0 = e.clientY - r.top, before = e.shiftKey ? chosen().filter((it) => !it.locked).map((it) => it.id) : [];
    let area = null;
    try { boxes.setPointerCapture(e.pointerId); } catch {}
    const show = (ids) => { pick(ids.at(-1) || null, ids); markSelected(); };
    const move = (ev) => {
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top;
      if (!area && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      if (!area) $("hs-guides").parentElement.append(band);
      area = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      Object.assign(band.style, { left: area.x + "px", top: area.y + "px", width: area.w + "px", height: area.h + "px" });
      show([...new Set([...before, ...Geo.within(cur.items.filter((it) => !it.locked), { x: area.x / k, y: area.y / k, w: area.w / k, h: area.h / k }).map((it) => it.id)])]);
    };
    const up = () => {
      for (const [type, fn] of listeners) boxes.removeEventListener(type, fn);
      band.remove();
      if (!area) show(before);
      renderList();
      if (selected) boxOf({ id: selected }).focus({ preventScroll: true });
    };
    const listeners = [["pointermove", move], ["pointerup", up], ["pointercancel", up]];
    for (const [type, fn] of listeners) boxes.addEventListener(type, fn);
  });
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
    const k = scale(), bent = (cur ? cur.items : []).filter((i) => i.persp).sort((a, b) => isOn(a) - isOn(b));
    $("hs-quads").replaceChildren(...bent.map((i) => {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      p.setAttribute("points", HarkQuad.corners(i).map(([x, y]) => `${x * k},${y * k}`).join(" "));
      p.setAttribute("class", [isOn(i) && "on", i.hidden && "off", i.missing && "missing"].filter(Boolean).join(" "));
      return p;
    }));
    $("hs-boxes").querySelectorAll(".hs-box").forEach((b) => b.classList.toggle("bent", bent.some((i) => i.id === b.dataset.id)));
  }
  const inside = (v, max) => Math.min(max, Math.max(0, v));
  function placeGrips() {
    drawQuads();
    const it = cur && cur.items.find((x) => x.id === selected);
    const group = many(); // plusieurs : on les déplace, sans poignées
    $("hs-grips").hidden = !it || !!it.locked || group;
    if (group) warp = null;
    if (!it || group) return;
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
      const items = many() ? chosen() : [it];
      const step = Geo.moveAll(items, ...moves[e.key], { lines: { x: [], y: [] }, tol: 0, grid: 0, W, H });
      for (const o of items) { o.x += step.dx; o.y += step.dy; place(boxOf(o), o); }
      changed(false, true);
    } else if (e.key === "Delete") {
      e.preventDefault();
      removeChosen();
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
      return { ...it, url, label: labelOf(it), base: undefined, game: null };
    });
    frame.postMessage({ type: "hark:scene-preview", scene: { ...cur, items, playing } }, location.origin);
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
      const want = selected, others = extra;
      keepHere(() => HarkDom.keepFocus(["hs-boxes", "hs-sel"].map($).find((n) => n.contains(document.activeElement)) || $("hs-items"), render));
      // Le clavier est revenu sur le cadre d'avant (Ctrl+D, ajout) : il passe à l'overlay choisi.
      if (want && selected !== want) {
        pick(want, others);
        markSelected();
        renderList();
        boxOf({ id: want })?.focus({ preventScroll: true });
      }
    }
    edits++;
    clearTimeout(saveTimer);
    status("…");
    saveTimer = setTimeout(save, light ? 600 : 300);
  }
  // Mise en page telle qu'elle est enregistrée (sans les adresses et noms ajoutés par le serveur).
  const payload = (l) => ({ id: l.id, name: l.name, format: l.format, bg: l.bg, of: l.of, scenes: l.scenes, fallback: l.fallback,
      items: l.items.map(asSaved).map(({ id, plugin, page, version, x, y, w, h, hidden, fit, bw, bh, persp, locked, game }) => ({ id, plugin, page, version, x, y, w, h, hidden, fit, bw, bh, persp, locked, game })) });
  function save() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    edits++;
    const layout = payload(cur);
    saving = saving.then(async () => {
      try {
        const r = await api("/save", { layout });
        data.layouts = r.layouts;
        if (cur && cur.id === r.layout.id) { cur.url = r.layout.url; cur.items.forEach((it) => { const n = r.layout.items.find((x) => x.id === it.id); if (n) it.missing = n.missing; }); }
        unsaved = false;
        status("✓ Enregistré", "ok");
      } catch (err) { unsaved = true; status("Pas enregistré : " + err.message, "err"); }
    });
    return saving;
  }
  const flush = () => (saveTimer ? save() : saving);

  // --- Actions -------------------------------------------------------------------------------
  $("hs-add").addEventListener("click", () => {
    const from = pairOf(), twin = from && from.items.find((it) => "@" + it.id === $("hs-add-src").value);
    if (twin) { // overlay de l'autre version : mêmes réglages, à la même proportion
      if (cur.items.length >= 30) return toast("triangle-exclamation-point", "Scène Hark!", "30 overlays au maximum par mise en page.");
      const fit = (p) => ({ ...placeOf(p), ...Geo.fitTo(p, W / from.width, H / from.height, W, H) });
      const model = cur.of && modelItems([...payload(cur).items, ...payload({ ...from, items: [twin] }).items], from).at(-1); // verticale : sa place dans le modèle
      const it = { id: twin.id, plugin: twin.plugin, page: twin.page, label: twin.label, locked: false, ...(model ? placeOf(model) : fit(twin)), game: twin.game && (model ? placeOf(model.game) : fit(twin.game)) };
      if (playing) { it.base = placeOf(it); if (it.game) Object.assign(it, placeOf(it.game)); }
      cur.items.push(it);
      pick(it.id);
      return changed();
    }
    const [plugin, page] = $("hs-add-src").value.split("|");
    const p = data.catalog.find((x) => x.id === plugin);
    const s = p && p.sources.find((x) => x.page === page);
    if (!s) return;
    let w = Math.min(W, s.width || 800);
    let h = Math.min(H, s.height || 600);
    // Décalé à chaque ajout, pour ne pas empiler les cadres exactement au même endroit.
    const n = cur.items.length % 8;
    const it = { id: newId(), plugin, page, version: null, x: Math.round((W - w) / 2) + n * 40 - 140, y: Math.round((H - h) / 2) + n * 40 - 140, w, h, hidden: false };
    it.x = Math.max(0, Math.min(W - w, it.x)); it.y = Math.max(0, Math.min(H - h, it.y));
    if (playing) it.base = { ...placeOf(it), hidden: true }; // ajouté avec un jeu : absent sans jeu
    cur.items.push(it);
    pick(it.id);
    changed();
  });

  $("hs-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("hs-name").blur(); } });
  $("hs-name").addEventListener("change", async () => {
    const name = $("hs-name").value.replace(/\s+/g, " ").trim();
    if (!name) { $("hs-name").value = cur.name; return; }
    cur.name = name;
    await save();
    renderTabs(); renderList(); // le nom de la version verticale suit
  });

  async function create(base) {
    await flush();
    const side = base && verticalOf(base);
    const taken = new Set(data.layouts.map((l) => l.name.toLowerCase()));
    let name = base ? base.name + " (copie)" : "Mise en page " + (mains().length + 1);
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = (base ? base.name + " (copie " + n + ")" : "Mise en page " + (mains().length + n));
    try {
      const r = await api("/save", { layout: { name, format: base?.format, items: base ? payload(base).items : [] } });
      data.layouts = r.layouts;
      if (side) await makeVertical(r.layout, side);
      open(r.layout);
      $("hs-fold-page").open = true; // le nom est à donner tout de suite
      $("hs-name").focus();
      $("hs-name").select();
    } catch (err) { toast("triangle-exclamation-point", "Scène Hark!", err.message); }
  }
  $("hs-new").addEventListener("click", () => create(null));
  $("hs-dup").addEventListener("click", () => create(cur));

  $("hs-del").addEventListener("click", async () => {
    const main = cur.of;
    if (!confirm(main ? `Supprimer « ${cur.name} » ? La version horizontale reste.`
      : `Supprimer la mise en page « ${cur.name} »${verticalOf(cur) ? " et sa version verticale" : ""} ? Une source d'OBS qui l'affiche deviendra vide.`)) return;
    clearTimeout(saveTimer); saveTimer = 0;
    try {
      const r = await api("/delete", { id: cur.id });
      data.layouts = r.layouts;
      open(data.layouts.find((l) => l.id === main) || mains()[0] || null);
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
  for (const id of ["hs-snap", "hs-live", "hs-examples", "hs-safe-on"]) {
    const saved = localStorage.getItem("hark-" + id);
    if (saved !== null) $(id).checked = saved === "1";
    $(id).addEventListener("change", () => localStorage.setItem("hark-" + id, $(id).checked ? "1" : "0"));
  }

  // Blocs repliés au départ, puis comme on les a laissés.
  for (const id of ["hs-fold-edit", "hs-fold-page"]) {
    $(id).open = localStorage.getItem("hark-" + id) === "1";
    $(id).addEventListener("toggle", () => localStorage.setItem("hark-" + id, $(id).open ? "1" : "0"));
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
    playing = !!s.playing;
    renderWhen();
    W = cur.width || 1920; H = cur.height || 1080;
    $("hs-format").value = cur.format || "1080p";
    if (!cur.items.some((it) => it.id === selected)) pick(null);
    lastState = state;
    renderSide();
    renderObs();
    preview();
    keepHere(render);
    edits++;
    clearTimeout(saveTimer);
    status("…");
    saveTimer = setTimeout(save, 300);
  }
  function undo() { if (!undoStack.length) return status("Rien à annuler"); redoStack.push(lastState); restore(undoStack.pop()); }
  function redo() { if (!redoStack.length) return status("Rien à refaire"); undoStack.push(lastState); restore(redoStack.pop()); }
  function duplicate(items) {
    if (cur.items.length + items.length > 30) return toast("triangle-exclamation-point", "Scène Hark!", "30 overlays au maximum par mise en page.");
    const d = Geo.moveAll(items, 40, 40, { lines: { x: [], y: [] }, tol: 0, grid: 0, W, H });
    const ids = items.map((it) => {
      const copy = { ...it, id: newId(), x: it.x + d.dx, y: it.y + d.dy, locked: false };
      if (it.base) copy.base = { ...it.base, x: it.base.x + d.dx, y: it.base.y + d.dy, hidden: true };
      else if (it.game) copy.game = { ...it.game, x: it.game.x + d.dx, y: it.game.y + d.dy };
      cur.items.splice(cur.items.indexOf(it) + 1, 0, copy);
      return copy.id;
    });
    pick(ids.at(-1), ids);
    changed();
  }
  // Raccourcis de l'onglet (hors champs de saisie) : Ctrl+Z / Ctrl+Y (ou Ctrl+Maj+Z), Ctrl+D, Ctrl+A, Suppr, Échap.
  document.addEventListener("keydown", (e) => {
    if (pane.hidden || !cur || e.altKey) return;
    if (e.target.closest && e.target.closest("input, select, textarea, [contenteditable]")) return;
    const k = e.key.toLowerCase();
    const it = cur.items.find((x) => x.id === selected);
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); return redo(); }
    if ((e.ctrlKey || e.metaKey) && k === "d" && it) { e.preventDefault(); return duplicate(chosen()); }
    if ((e.ctrlKey || e.metaKey) && k === "a") {
      e.preventDefault();
      const ids = cur.items.filter((x) => !x.locked).map((x) => x.id);
      pick(ids.at(-1) || null, ids); keepHere(() => { markSelected(); renderList(); });
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && it && !e.target.closest(".hs-box")) {
      e.preventDefault(); return removeChosen();
    }
    if (e.key === "Escape" && it) { pick(null); keepHere(() => { markSelected(); renderList(); }); }
  });

  // Format de la mise en page : les overlays suivent (positions à la même proportion, tailles mises à l'échelle).
  $("hs-format").addEventListener("change", () => {
    const f = data.formats[$("hs-format").value];
    if (!f || !cur) return;
    if ($("hs-format").value === "vertical" && verticalOf(cur)) {
      $("hs-format").value = cur.format;
      return toast("layout-template", "Scène Hark!", "Cette mise en page a déjà une version verticale : elle reste horizontale.");
    }
    const kx = f.width / W, ky = f.height / H;
    for (const it of cur.items) for (const place of [it, it.base || it.game]) if (place) Object.assign(place, Geo.fitTo(place, kx, ky, f.width, f.height));
    cur.format = $("hs-format").value;
    cur.width = W = f.width; cur.height = H = f.height;
    renderObs();
    renderSide();
    changed();
    toast("layout-template", "Scène Hark!", `Format ${f.label}. Pense à donner cette taille à la source navigateur dans OBS (« Ajouter à OBS » la règle pour une nouvelle source).`);
  });

  // Ouvert à l'onglet ; les outils activés / désactivés relisent la liste.
  window.addEventListener("hark-tab", () => { if (!pane.hidden) load(); });
  if (!pane.hidden) load();
  addEventListener("beforeunload", () => { if (saveTimer) save(); });
})();
