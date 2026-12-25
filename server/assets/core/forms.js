// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Formulaires de réglages pour les onglets des plugins, avec le même aspect que le panel.
// À charger après /core/client.js. Exemple :
//
//   const form = HarkForms.mount({
//     form: document.getElementById("form"),
//     status: document.getElementById("status"),
//     schema: [{ legend: "Texte", fields: [{ key: "texte", label: "Texte", type: "text" }] }],
//     previews: () => document.querySelectorAll(".stage iframe"),
//   });
//
// Types de champs : text, number, range (min, max, step), color, checkbox, select (options: [[valeur, texte]]),
// textarea, font (liste de polices), media (fichier du PC ou URL), info (texte d'aide seul).
// Options d'un champ : label, help, wide, showIf: (réglages) => booléen.
// helpInput: { key, min, max, step } : un petit champ nombre pour le réglage <key>, placé dans le texte d'aide à la
// place de « {} » (ex : help: "… s'affiche à {} %").
// Type lines : encadré de phrases réglables, une par ligne. lines: [{ text, inputs, toggle }] :
//   text   : la phrase, avec {clé} à la place de chaque petit champ nombre (ex : "Afficher {max} messages") ;
//   inputs : { clé: { min, max, step } } pour ces champs ;
//   toggle : levier en début de ligne, "clé" (réglage oui/non) ou { key, off, on } pour un réglage nombre dont la
//            valeur off vaut « désactivé » (ex : { key: "fade", off: 0, on: 30 }) ; levier coupé = champs grisés.
// Champ color avec gradient: true : choix « Uni » ou « Dégradé » (2e couleur et direction), enregistrés dans
// <clé>Mode ("solid" | "gradient"), <clé>2 et <clé>Angle ; l'overlay les applique avec Hark.fill().
// gradient: { mode, second, angle } : mêmes choix, enregistrés sous ces clés (à déclarer dans le manifeste).
// La même fenêtre règle l'animation du dégradé : <base>Anim ("none" | "flow" | "shine" | "spin") et <base>Speed
// (secondes par tour), base = la clé de la couleur, ou celle du mode sans « Mode » (bgMode -> bgAnim, bgSpeed).
// Encadré dans un groupe : { box: "Titre", fields: [...] } à la place d'un réglage (une catégorie de réglages).
// Options d'un groupe : legend, fields, footer: (api) => élément ajouté en bas du groupe,
// collapsible (menu déroulant), open (ouvert par défaut quand il est repliable).
// Option de mount : collapsible: true rend tous les groupes repliables (un groupe peut mettre collapsible: false).
// Versions d'affichage : au-dessus du formulaire, menu « Version » (Principale + versions du plugin). Une version
// garde seulement les réglages qui diffèrent de la Principale ; les réglages « sharedSettings » du manifeste
// sont grisés (communs à toutes les versions). versions: false les retire (formulaire sans overlay).
// Adresses des overlays : <code class="obs-url" data-page="overlay.html"></code> se remplit tout seul ;
// HarkForms.sourcesList([[page, nom, largeur, hauteur]]) fait une liste avec boutons « Copier ».
// Pour une page construite à la main : HarkForms.group(titre, enfants, { open }) crée le même menu déroulant.
// Page « .hark-page » : mount la range en zones (barre du haut, parties, réglages, aperçus) et montre une partie à la fois ;
// chaque groupe du formulaire, et chaque élément de la page avec data-section="Titre", est une partie. Page construite à la
// main : HarkForms.sections(form) fait pareil.
// Mode Simple / Avancé : un réglage « advanced: true » (ou un groupe « advanced: true ») n'apparaît qu'en mode Avancé.
// Sans précision, sont avancés : les champs « font », « googleFont », le CSS personnalisé (clé finissant par Css) et les
// réglages fins courants de la liste FINE ci-dessous (opacités, arrondis, décalages, tailles secondaires…).
// Le mode est le même pour tous les outils (choisi dans le panel) ; une recherche filtre les réglages par nom.
(() => {
  // Sélecteur de couleur de Hark! (core/color.js), à la place de celui du navigateur.
  document.head.append(Object.assign(document.createElement("script"), { src: "/core/color.js" }));

  // --- Mode Simple / Avancé, partagé avec le panel (qui le retient pour tous les outils) ---
  const MODE_KEY = "hark-advanced";
  const CORE = "http://localhost:" + location.port;
  const inFrame = window.parent !== window;
  let advanced = false;
  try { advanced = localStorage.getItem(MODE_KEY) === "1"; } catch {}
  const modeListeners = new Set();
  function setAdvanced(on, fromCore = false) {
    if (advanced === on) return;
    advanced = on;
    try { localStorage.setItem(MODE_KEY, on ? "1" : "0"); } catch {}
    if (!fromCore && inFrame) window.parent.postMessage({ type: "hark:mode-set", advanced: on }, CORE);
    modeListeners.forEach((fn) => fn());
  }
  if (inFrame) {
    window.addEventListener("message", (e) => {
      if (e.origin === CORE && e.data?.type === "hark:mode") setAdvanced(!!e.data.advanced, true);
    });
    window.parent.postMessage({ type: "hark:mode-hello" }, CORE);
  }
  const FINE = new Set([
    "bgColor", "bgOpacity", "cardOpacity", "trackOpacity", "radius", "textOffset", "nameOffsetX", "nameOffsetY",
    "messageSize", "messageColor", "labelSize", "labelUppercase", "subSize", "subColor", "artistSize", "artistColor",
    "imageSize", "cardWidth", "bubbleWidth", "gap", "glow", "monoNumbers", "textShadow", "nameBold", "entryAnimation",
    "fadeSeconds", "chatCooldown", "giantScale", "minBits", "minAmount",
  ]);
  const isAdvanced = (f) => (typeof f.advanced === "boolean" ? f.advanced
    : f.type === "font" || f.key === "googleFont" || /Css$/.test(f.key || "") || FINE.has(f.key) || /^nameBg./.test(f.key || ""));
  // Réglages d'un groupe, encadrés compris ({ box: "Titre", fields: [...] }).
  const fieldsOf = (g) => g.fields.flatMap((f) => (Array.isArray(f.fields) ? fieldsOf(f) : [f]));
  const groupAdvanced = (g) => (typeof g.advanced === "boolean" ? g.advanced
    : fieldsOf(g).some((f) => f.type !== "info") && fieldsOf(g).every((f) => f.type === "info" || isAdvanced(f)));
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  const FONTS = [
    "Segoe UI", "Arial", "Verdana", "Tahoma", "Trebuchet MS", "Georgia", "Impact", "Consolas", "Comic Sans MS",
    "Poppins", "Montserrat", "Roboto", "Inter", "Bebas Neue", "Oswald", "Press Start 2P", "Bangers",
    "Nunito", "Lato", "Quicksand", "VT323",
  ];

  const pageUrl = (page) => location.origin + window.Hark.base + "/" + page;

  // Clés d'un réglage couleur avec dégradé : <clé>Mode, <clé>2, <clé>Angle, <clé>Anim, <clé>Speed, ou celles données
  // (gradient: { mode, second, angle } ; l'animation suit le nom du mode : bgMode -> bgAnim, bgSpeed).
  function gradientKeys(f) {
    const g = typeof f.gradient === "object" ? f.gradient : { mode: f.key + "Mode", second: f.key + "2", angle: f.key + "Angle" };
    const base = g.mode.replace(/Mode$/, "");
    return { mode: g.mode, second: g.second, angle: g.angle, anim: g.anim || base + "Anim", speed: g.speed || base + "Speed" };
  }

  function el(tag, attrs = {}, children = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  }

  function ensureDatalist(id, values) {
    let list = document.getElementById(id);
    if (!list) {
      list = el("datalist", { id });
      document.body.append(list);
    }
    list.replaceChildren(...values.map((v) => el("option", { value: v })));
  }

  // Menus déroulants : le navigateur retient quels groupes sont ouverts, page par page.
  const OPEN_KEY = "hark-groups:" + location.pathname;
  function readOpen() {
    try { return JSON.parse(localStorage.getItem(OPEN_KEY)) || {}; } catch { return {}; }
  }
  function rememberOpen(id, open) {
    const state = readOpen();
    state[id] = open;
    try { localStorage.setItem(OPEN_KEY, JSON.stringify(state)); } catch {}
  }

  // Groupe repliable, avec le même aspect qu'un fieldset. open : état tant que l'utilisateur n'y a pas touché.
  function group(legend, children = [], { open = false, id = legend } = {}) {
    const saved = readOpen()[id];
    const details = el("details", { class: "hark-group", "data-group": id, open: saved ?? open }, [
      el("summary", { text: legend }),
      el("div", { class: "hark-group-body" }, children),
    ]);
    details.addEventListener("toggle", () => { if (!details.closest(".hark-full")) rememberOpen(id, details.open); });
    return details;
  }

  // « Tout ouvrir / Tout fermer » pour les menus déroulants de container.
  function groupTools(container) {
    const all = (open) => container.querySelectorAll("details.hark-group").forEach((d) => { d.open = open; });
    const btn = (text, open) => {
      const b = el("button", { type: "button", text });
      b.addEventListener("click", () => all(open));
      return b;
    };
    return el("div", { class: "hark-group-tools" }, [btn("Tout ouvrir", true), btn("Tout fermer", false)]);
  }

  // Page de réglages en zones : <div class="hark-page"><div>…formulaire…</div><div class="previews">…</div></div> reçoit une
  // barre du haut (.hark-head) et la liste des parties (.hark-sections), une seule partie étant affichée. null si la page
  // n'a pas cette structure (le formulaire garde alors ses menus déroulants).
  let zones = null;
  function sections(form) {
    const page = form.closest(".hark-page");
    const main = page && [...page.children].find((c) => c.contains(form));
    if (!main || main === form) return null;
    if (zones) { zones.update(); return zones; }
    const KEY = "hark-section:" + location.pathname;
    const head = el("div", { class: "hark-head" });
    const nav = el("nav", { class: "hark-sections", "aria-label": "Parties des réglages" });
    const previews = page.querySelector(":scope > .previews");
    const status = main.querySelector(".hark-status");
    if (status) { status.setAttribute("role", "status"); head.append(status); }
    page.prepend(head, nav);
    main.classList.add("hark-main");
    page.classList.add("hark-full");
    if (previews && !previews.querySelector(".stage, button, input")) page.classList.add("hark-notes");

    const PARTS = "[data-section], form > details.hark-group, form > fieldset";
    const titleOf = (p) => p.dataset.section || p.querySelector(":scope > summary, :scope > legend")?.textContent || "";
    // Parties possibles : sans celles rangées dans une autre, ni celles du mode Avancé en mode Simple.
    const all = () => [...main.querySelectorAll(PARTS)].filter((p) => !p.parentElement.closest(PARTS));
    let wanted = null;
    try { wanted = localStorage.getItem(KEY); } catch {}
    let shown = null;

    function update() {
      const parts = all();
      const simple = (p) => p.classList.contains("adv") && !!p.closest(".hark-simple");
      const usable = parts.filter((p) => !simple(p));
      const cur = usable.find((p) => titleOf(p) === wanted) || usable[0] || null;
      for (const p of parts) {
        p.classList.toggle("hark-off", p !== cur);
        if (p.dataset.section && !p.querySelector(":scope > h2")) p.prepend(el("h2", { class: "hark-title", text: p.dataset.section }));
        if (p.tagName === "DETAILS") {
          p.querySelector("summary").tabIndex = -1;
          p.open = p === cur || !!p.closest(".hark-searching");
        }
      }
      nav.replaceChildren(...usable.map((p) => {
        const b = el("button", { type: "button", text: titleOf(p), "aria-current": p === cur ? "true" : null });
        b.addEventListener("click", () => show(titleOf(p), true));
        return b;
      }));
      page.classList.toggle("hark-one", usable.length < 2);
      const id = cur ? titleOf(cur) : null;
      if (id !== shown) { shown = id; main.scrollTop = 0; }
    }
    function show(title, focus) {
      wanted = title;
      try { localStorage.setItem(KEY, title); } catch {}
      page.dispatchEvent(new CustomEvent("hark-section", { detail: title })); // la recherche s'efface
      update();
      if (focus) nav.querySelector("[aria-current=true]")?.focus();
    }
    zones = { page, main, head, nav, update, show: (title) => show(title, false) };
    update();
    return zones;
  }

  async function mount(opts) {
    const form = opts.form;
    const statusEl = opts.status || null;
    const media = opts.media || window.Hark?.media;
    const saveFn = opts.save || ((s) => window.Hark.saveSettings(s));
    let settings = opts.settings;
    let defaults = opts.defaults;
    if (!settings) {
      const r = await window.Hark.settings();
      settings = r.settings;
      defaults = defaults || r.defaults;
    }
    ensureDatalist("hark-fonts", FONTS);

    // --- Versions d'affichage ---------------------------------------------------------------
    let base = settings; // réglages de la Principale
    let current = null; // version affichée (null : Principale)
    let vinfo = null; // { versions, shared, sources }
    if (opts.versions !== false && !opts.settings && !opts.save && window.Hark?.versions) {
      try {
        vinfo = await window.Hark.versions();
        if (!vinfo.sources.length) vinfo = null; // pas d'overlay : pas de versions
      } catch { vinfo = null; }
    }
    const VKEY = "hark-version:" + location.pathname;
    const ownerOf = (k) => (defaults && Object.prototype.hasOwnProperty.call(defaults, k) ? k : k.replace(/(Mode|2|Angle|Corners|TL|TR|BR|BL)$/, ""));
    const isShared = (k) => !!vinfo && vinfo.shared.includes(ownerOf(k));
    const same = (k, a, b) => JSON.stringify(a) === JSON.stringify(b) || (b === undefined && /Mode$/.test(k) && a === "solid") || (b === undefined && /Corners$/.test(k) && a === false);
    const versionOf = (id) => vinfo?.versions.find((v) => v.id === id) || null;
    // Ce qui diffère de la Principale (sans les réglages communs).
    function overrides() {
      const out = {};
      for (const k of new Set([...Object.keys(settings), ...Object.keys(base)])) {
        if (isShared(k) || settings[k] === undefined || same(k, settings[k], base[k])) continue;
        out[k] = settings[k];
      }
      return out;
    }

    const setStatus = (text, cls = "") => {
      if (!statusEl) return;
      statusEl.textContent = text;
      statusEl.className = "hark-status " + cls;
    };

    // Liste des médias seulement si le formulaire a un champ « media » (autorisation media du plugin).
    const hasMediaField = opts.schema.some((g) => fieldsOf(g).some((f) => f.type === "media"));
    async function loadMediaList() {
      if (!media || !hasMediaField) return;
      try { ensureDatalist("hark-media", await media.list()); } catch {}
    }

    function pushPreviews() {
      const frames = typeof opts.previews === "function" ? opts.previews() : opts.previews || [];
      for (const f of frames) f.contentWindow?.postMessage({ type: "settings", settings }, location.origin);
    }

    let saveTimer = null;
    async function save() {
      clearTimeout(saveTimer);
      saveTimer = null;
      try {
        if (current) {
          const v = versionOf(current);
          const r = await window.Hark.versionAction({ action: "save", id: current, overrides: overrides() });
          if (v && r.version) v.overrides = r.version.overrides;
          markOverrides();
          setStatus(`✓ Enregistré dans la version « ${v ? v.name : current} »`, "ok");
          return;
        }
        await saveFn(settings);
        setStatus("✓ Enregistré et appliqué dans OBS", "ok");
      } catch (err) {
        setStatus("Erreur d'enregistrement : " + err.message, "err");
      }
    }

    function onChange(key, value) {
      settings[key] = value;
      if (opts.onChange && opts.onChange(settings, key) === true) build(); // le plugin a modifié d'autres réglages
      updateVisibility();
      if (searchInput && searchInput.value) applySearch();
      pushPreviews();
      setStatus("Modifications en cours…");
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 350);
    }

    // Petit champ nombre dans une phrase (helpInput, type lines) : valeur bornée, enregistrée à la frappe.
    function inlineNumber(key, spec = {}, label = key) {
      const num = el("input", { type: "number", class: "help-num", id: "f-" + key, min: spec.min, max: spec.max, step: spec.step || 1, "aria-label": label });
      num.value = settings[key];
      num.addEventListener("input", () => {
        if (num.value === "" || !Number.isFinite(Number(num.value))) return;
        let v = Number(num.value);
        if (spec.min !== undefined) v = Math.max(spec.min, v);
        if (spec.max !== undefined) v = Math.min(spec.max, v);
        onChange(key, v);
      });
      num.addEventListener("change", () => { num.value = settings[key]; });
      return num;
    }
    const toggleOf = (t) => (typeof t === "string" ? { key: t } : t);
    const linesKeys = (f) => [...new Set(f.lines.flatMap((l) => [
      ...(l.toggle ? [toggleOf(l.toggle).key] : []), ...[...l.text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])]))];

    // Encadré de phrases réglables (type lines).
    function buildLines(f) {
      const box = el("div", { class: "hark-lines" });
      const anyToggle = f.lines.some((l) => l.toggle); // sans aucun levier, pas de retrait pour l'aligner
      for (const line of f.lines) {
        const t = line.toggle ? toggleOf(line.toggle) : null;
        const parts = [];
        const nums = [];
        line.text.split(/(\{\w+\})/).forEach((p) => {
          const m = /^\{(\w+)\}$/.exec(p);
          if (!m) { if (p) parts.push(p); return; }
          const num = inlineNumber(m[1], line.inputs?.[m[1]], line.text.replace(/\{\w+\}/g, "…"));
          nums.push(num);
          parts.push(num);
        });
        const row = el("div", { class: "hark-line" });
        if (!t) {
          if (anyToggle) row.append(el("span", { class: "hark-line-gap" }));
          row.append(el("span", { class: "hark-line-text" }, parts));
          box.append(row);
          continue;
        }
        const numeric = "off" in t;
        let last = numeric && settings[t.key] !== t.off ? settings[t.key] : t.on; // valeur reprise au rallumage
        const sw = el("input", { type: "checkbox", role: "switch", "aria-label": line.text.replace(/\{\w+\}/g, "…") });
        const sync = () => { for (const n of nums) n.disabled = !sw.checked || sw.disabled; row.classList.toggle("off", !sw.checked); };
        sw.checked = numeric ? settings[t.key] !== t.off : !!settings[t.key];
        sw.addEventListener("change", () => {
          if (!numeric) onChange(t.key, sw.checked);
          else {
            if (!sw.checked && settings[t.key] !== t.off) last = settings[t.key];
            onChange(t.key, sw.checked ? last : t.off);
            for (const n of nums) if (n.id === "f-" + t.key) n.value = settings[t.key] === t.off ? last : settings[t.key];
          }
          sync();
        });
        // Champ du même réglage que le levier : levier coupé, il garde la dernière valeur affichée.
        for (const n of nums) if (numeric && n.id === "f-" + t.key && settings[t.key] === t.off) n.value = last;
        row.append(sw, el("span", { class: "hark-line-text" }, parts));
        box.append(row);
        sync();
      }
      return box;
    }

    function buildField(f) {
      if (f.type === "info") return el("div", { class: "row wide", "data-key": f.key }, [el("div", { class: "help info", text: f.help })]);
      if (f.type === "lines") f.wide = true;
      const id = "f-" + f.key;
      const value = settings[f.key];
      let control;
      if (f.type === "checkbox") {
        control = el("input", { type: "checkbox", role: "switch", id });
        control.checked = !!value;
      } else if (f.type === "range") {
        const range = el("input", { type: "range", min: f.min, max: f.max, step: f.step || 1, "aria-label": f.label });
        const num = el("input", { type: "number", id, min: f.min, step: f.step || 1 });
        range.value = num.value = value;
        range.addEventListener("input", () => { num.value = range.value; onChange(f.key, Number(range.value)); });
        num.addEventListener("input", () => { range.value = num.value; if (num.value !== "") onChange(f.key, Number(num.value)); });
        control = el("div", { class: "range" }, [range, num]);
        if (f.corners) control = cornersControl(f, control, range, num);
      } else if (f.type === "color") {
        const picker = el("input", { type: "color", "aria-label": f.label });
        const hex = el("input", { type: "text", id, spellcheck: "false" });
        picker.value = /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000";
        hex.value = value;
        picker.addEventListener("input", () => { hex.value = picker.value; onChange(f.key, picker.value); });
        hex.addEventListener("input", () => {
          // Un code incomplet ou faux n'est pas enregistré : la dernière bonne couleur reste.
          const v = window.HarkColor?.normal(hex.value) || hex.value.trim();
          // En dégradé, les deux couleurs sont opaques ; une couleur unie peut être transparente (rgba).
          const good = f.gradient && settings[gradientKeys(f).mode] === "gradient" ? /^#[0-9a-f]{6}$/i.test(v) : CSS.supports("color", v);
          colorError(hex, good);
          if (!good) return;
          if (/^#[0-9a-f]{6}$/i.test(v)) picker.value = v;
          onChange(f.key, v);
        });
        control = el("div", { class: "color" }, [picker, hex]);
        if (f.gradient) control = gradientControl(f, control);
      } else if (f.type === "select") {
        control = el("select", { id }, f.options.map(([v, t]) => el("option", { value: v, text: t })));
        control.value = value;
      } else if (f.type === "textarea") {
        control = el("textarea", { id, spellcheck: "false", "aria-label": f.label ? null : f.placeholder || f.help || f.key, placeholder: f.placeholder || "" });
        control.value = value;
      } else if (f.type === "number") {
        control = el("input", { type: "number", id, min: f.min, max: f.max, step: f.step });
        control.value = value;
        control.addEventListener("input", () => { if (control.value !== "") onChange(f.key, Number(control.value)); });
      } else {
        const list = { font: "hark-fonts", media: "hark-media" }[f.type] || null;
        control = el("input", { type: "text", id, list, placeholder: f.placeholder || (f.type === "media" ? "https://… ou fichier du PC (bouton dossier)" : null) });
        control.value = value;
      }

      // Champ média : URL libre + bouton pour envoyer un fichier du PC + bouton pour vider.
      let wrapper = control;
      if (f.type === "lines") wrapper = buildLines(f);
      if (f.type === "media" && media) {
        const input = control;
        const picker = el("input", { type: "file", accept: f.accept || "", hidden: true });
        const browse = el("button", { type: "button", class: "btn icon", title: "Choisir un fichier sur le PC", "data-icon": "folder-open" });
        const clear = el("button", { type: "button", class: "btn icon", title: "Retirer", "data-icon": "x" });
        browse.addEventListener("click", () => picker.click());
        clear.addEventListener("click", () => { input.value = ""; onChange(f.key, ""); });
        picker.addEventListener("change", async () => {
          const file = picker.files[0];
          picker.value = "";
          if (!file) return;
          browse.disabled = true;
          setStatus("Envoi de " + file.name + "…");
          try {
            const { url } = await media.upload(file);
            input.value = url;
            onChange(f.key, url);
            loadMediaList();
          } catch (err) {
            setStatus("Envoi impossible : " + err.message, "err");
          } finally {
            browse.disabled = false;
          }
        });
        wrapper = el("div", { class: "media-field" }, [input, browse, clear, picker]);
      }

      if (["checkbox", "select", "textarea", "text", "font", "media"].includes(f.type)) {
        const evt = f.type === "checkbox" || f.type === "select" ? "change" : "input";
        control.addEventListener(evt, () => onChange(f.key, f.type === "checkbox" ? control.checked : control.value));
      }

      const row = el("div", { class: "row" + (f.wide ? " wide" : ""), "data-key": f.key });
      if (f.label) row.append(el("label", { for: id, text: f.label }));
      row.append(wrapper);
      if (f.help && f.helpInput && f.help.includes("{}")) {
        const [before, after] = f.help.split("{}");
        row.append(el("div", { class: "help" }, [before, inlineNumber(f.helpInput.key, f.helpInput, f.label), after]));
      } else if (f.help) row.append(el("div", { class: "help", text: f.help }));
      // Message avec variables (f.vars = noms connus) : erreurs ({si} sans {fin}…) et variables inconnues pendant la
      // saisie, si la page charge /core/template.js.
      if (f.vars && window.HarkTemplate && (f.type === "text" || f.type === "textarea")) {
        const box = el("div", { class: "help tpl-check" });
        const validate = () => {
          const { errors, unknown } = HarkTemplate.check(control.value, f.vars);
          box.replaceChildren(...errors.map((e) => el("div", { class: "tpl-err", text: "⚠ " + e })),
            ...(unknown.length ? [el("div", { class: "tpl-warn", text: "Inconnu (écrit tel quel) : " + unknown.join(" ") })] : []));
        };
        control.addEventListener("input", validate);
        validate();
        row.append(box);
      }
      if (current) {
        // Réglage et ses réglages liés (dégradé) : pastille s'ils diffèrent de la Principale.
        const keys = [f.key, ...(f.helpInput ? [f.helpInput.key] : []), ...(f.lines ? linesKeys(f) : []),
          ...(f.gradient ? Object.values(gradientKeys(f)) : []),
          ...(f.corners ? ["Corners", "TL", "TR", "BR", "BL"].map((c) => f.key + c) : [])];
        row.dataset.keys = JSON.stringify(keys);
        if (isShared(f.key)) {
          row.classList.add("shared");
          for (const c of row.querySelectorAll("input, select, textarea, button")) c.disabled = true;
          row.append(el("div", { class: "help", text: "Commun à toutes les versions : se règle dans la Principale." }));
        } else {
          const back = el("button", { type: "button", class: "version-back", title: "Reprendre le réglage de la Principale", "data-icon": "rotate-ccw", text: "Principale" });
          back.addEventListener("click", () => {
            for (const k of keys) {
              if (base[k] === undefined) delete settings[k];
              else settings[k] = structuredClone(base[k]);
            }
            build();
            pushPreviews();
            save();
          });
          row.append(back);
        }
      }
      return row;
    }

    // Arrondi : valeur commune, et un bouton ▾ qui ouvre un réglage par coin (<clé>Corners, <clé>TL, TR, BR, BL).
    function cornersControl(f, line, range, num) {
      const k = f.key;
      const C = [["TL", "↖ Haut gauche"], ["TR", "↗ Haut droit"], ["BL", "↙ Bas gauche"], ["BR", "↘ Bas droit"]];
      const toggle = el("button", { type: "button", class: "corner-toggle", "aria-expanded": "false" });
      const box = el("div", { class: "corner-box" });
      const inputs = {};
      for (const [c, label] of C) {
        const r = el("input", { type: "range", min: f.min, max: f.max, step: f.step || 1, "aria-label": label });
        const nb = el("input", { type: "number", min: f.min, step: f.step || 1, "aria-label": label });
        r.addEventListener("input", () => { nb.value = r.value; onChange(k + c, Number(r.value)); });
        nb.addEventListener("input", () => { r.value = nb.value; if (nb.value !== "") onChange(k + c, Number(nb.value)); });
        inputs[c] = [r, nb];
        box.append(el("div", { class: "corner" }, [el("span", { text: label }), el("div", { class: "range" }, [r, nb])]));
      }
      const val = (c) => (Number.isFinite(Number(settings[k + c])) && settings[k + c] !== undefined ? Number(settings[k + c]) : Number(settings[k]) || 0);
      const show = () => {
        const on = settings[k + "Corners"] === true;
        box.hidden = !on;
        toggle.dataset.icon = on ? "chevron-up" : "chevron-down";
        toggle.title = on ? "Revenir à un arrondi commun aux quatre coins" : "Régler chaque coin séparément";
        toggle.setAttribute("aria-expanded", String(on));
        toggle.classList.toggle("on", on);
        for (const [c] of C) inputs[c][0].value = inputs[c][1].value = val(c);
      };
      toggle.addEventListener("click", () => {
        const on = settings[k + "Corners"] !== true;
        if (on) for (const [c] of C) settings[k + c] = val(c); // départ : la valeur commune
        onChange(k + "Corners", on);
        show();
      });
      // Coins ouverts : la valeur commune les règle tous d'un coup.
      const all = () => {
        if (settings[k + "Corners"] !== true) return;
        for (const [c] of C) settings[k + c] = Number(range.value);
        show();
      };
      range.addEventListener("input", all);
      num.addEventListener("input", () => { if (num.value !== "") all(); });
      line.append(toggle);
      show();
      return el("div", { class: "corners" }, [line, box]);
    }

    // Couleur unie ou dégradé : un seul aperçu cliquable, qui ouvre la fenêtre de la couleur (Uni ou Dégradé ; en dégradé,
    // 2e couleur, direction, animation et vitesse).
    let colorNotes = 0;
    // Code de couleur refusé : dit en toutes lettres sous le champ, pas seulement par un contour rouge.
    function colorError(hex, good) {
      hex.setAttribute("aria-invalid", String(!good));
      let note = hex.parentElement.querySelector(":scope > .hc-error");
      if (!note) {
        if (good) return;
        note = el("p", { class: "hc-error", role: "status", id: "hex-err-" + ++colorNotes });
        hex.parentElement.append(note);
        hex.setAttribute("aria-describedby", note.id);
      }
      note.textContent = good ? "" : "Couleur pas reconnue, la précédente est gardée. Exemple : #9147ff.";
    }
    function gradientControl(f, first) {
      const k = f.key;
      const K = gradientKeys(f);
      const HEX = /^#[0-9a-f]{6}$/i;
      const ANIMS = [["none", "Aucune", "Dégradé immobile"], ["flow", "Défilement", "Les couleurs glissent en continu"],
        ["shine", "Reflet", "Un reflet brillant passe de temps en temps"], ["spin", "Rotation", "La direction du dégradé tourne"]];
      const within = (v, min, max) => Math.min(max, Math.max(min, Number(v)));
      const isGrad = () => settings[K.mode] === "gradient";
      // Boutons radio : les flèches passent au choix voisin, Tab ne s'arrête que sur le choix en cours.
      const radioKeys = (group) => group.addEventListener("keydown", (e) => {
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key], all = [...group.children], at = all.indexOf(e.target);
        if (!step || at < 0) return;
        e.preventDefault();
        const next = all[(at + step + all.length) % all.length];
        next.click();
        next.focus();
      });
      const check = (b, on) => { b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; };
      const c1 = () => (HEX.test(settings[k]) ? settings[k] : "#000000");
      const second = () => (HEX.test(settings[K.second]) ? settings[K.second] : "#9147ff");
      const angle = () => (settings[K.angle] !== undefined && Number.isFinite(Number(settings[K.angle])) ? within(settings[K.angle], 0, 360) : 90);
      const anim = () => (ANIMS.some((a) => a[0] === settings[K.anim]) ? settings[K.anim] : "none");
      const speed = () => (settings[K.speed] !== undefined && Number.isFinite(Number(settings[K.speed])) ? within(settings[K.speed], 1, 20) : 4);
      const image = () => (!isGrad() ? (CSS.supports("color", settings[k] || "") ? settings[k] : c1()) : window.Hark?.gradient
        ? Hark.gradient({ from: c1(), to: second(), angle: angle(), anim: anim(), speed: speed() })
        : `linear-gradient(${angle()}deg, ${c1()}, ${second()})`);

      // Aperçu cliquable : la couleur ou le dégradé (animé), et ce qu'il représente.
      const chip = el("span", { class: "grad-chip" });
      const text = el("span", { class: "grad-text" });
      const swatch = el("button", { type: "button", class: "grad-swatch", id: "f-" + k, "aria-haspopup": "dialog", "aria-expanded": "false" }, [chip, text]);

      // Uni / Dégradé.
      const seg = el("div", { class: "grad-seg", role: "radiogroup", "aria-label": "Couleur unie ou dégradé" });
      const segBtn = (value, label) => {
        const b = el("button", { type: "button", role: "radio", text: label });
        b.addEventListener("click", () => setMode(value));
        seg.append(b);
        return b;
      };
      const solidBtn = segBtn("solid", "Uni"), gradBtn = segBtn("gradient", "Dégradé");
      radioKeys(seg);

      // 2e couleur, avec un bouton pour inverser les deux.
      const picker = el("input", { type: "color", "aria-label": "Deuxième couleur" });
      const hex = el("input", { type: "text", spellcheck: "false", "aria-label": "Deuxième couleur (code)" });
      picker.value = hex.value = second();
      const setSecond = (v) => { onChange(K.second, v); paint(); };
      picker.addEventListener("input", () => { hex.value = picker.value; setSecond(picker.value); });
      hex.addEventListener("input", () => {
        const v = window.HarkColor?.normal(hex.value) || hex.value.trim();
        colorError(hex, HEX.test(v));
        if (HEX.test(v)) { picker.value = v; setSecond(v); }
      });
      const [p1, h1] = first.querySelectorAll("input");
      const swap = el("button", { type: "button", class: "btn grad-swap", title: "Inverser les deux couleurs", "aria-label": "Inverser les deux couleurs", text: "⇅" });
      swap.addEventListener("click", () => {
        const a = c1(), b = second();
        p1.value = h1.value = b;
        onChange(k, b);
        picker.value = hex.value = a;
        setSecond(a);
      });

      // Direction : rose des vents (la flèche indique vers où va le dégradé) et degrés.
      const range = el("input", { type: "range", min: 0, max: 360, step: 5, "aria-label": "Direction" });
      const num = el("input", { type: "number", min: 0, max: 360, step: 5, "aria-label": "Direction (degrés)" });
      range.value = num.value = angle();
      // Pendant la saisie au clavier, le champ n'est pas réécrit ; en le quittant, il montre la valeur gardée.
      const setAngle = (a, typed) => { const v = within(a, 0, 360); range.value = v; if (!typed) num.value = v; onChange(K.angle, v); paint(); };
      const ARROWS = [[315, "↖"], [0, "↑"], [45, "↗"], [270, "←"], null, [90, "→"], [225, "↙"], [180, "↓"], [135, "↘"]];
      const arrows = el("div", { class: "grad-arrows" }, ARROWS.map((x) => {
        if (!x) return el("span");
        const b = el("button", { type: "button", class: "btn", title: x[0] + "°", text: x[1] });
        b.addEventListener("click", () => setAngle(x[0]));
        return b;
      }));
      range.addEventListener("input", () => setAngle(range.value));
      num.addEventListener("input", () => { if (num.value !== "") setAngle(num.value, true); });
      num.addEventListener("change", () => { num.value = angle(); });

      // Animation, et durée d'un tour (secondes).
      const animBox = el("div", { class: "grad-anims", role: "radiogroup", "aria-label": "Animation du dégradé" });
      const animBtns = ANIMS.map(([value, label, title]) => {
        const b = el("button", { type: "button", role: "radio", class: "btn", title, text: label });
        b.addEventListener("click", () => {
          if (value !== "none" && settings[K.speed] === undefined) settings[K.speed] = speed();
          onChange(K.anim, value);
          paint();
        });
        animBox.append(b);
        return b;
      });
      radioKeys(animBox);
      const sRange = el("input", { type: "range", min: 1, max: 20, step: 0.5, "aria-label": "Durée d'un tour (secondes)" });
      const sNum = el("input", { type: "number", min: 1, max: 20, step: 0.5, "aria-label": "Durée d'un tour (secondes)" });
      sRange.value = sNum.value = speed();
      const setSpeed = (s, typed) => { const v = within(s, 1, 20); sRange.value = v; if (!typed) sNum.value = v; onChange(K.speed, v); paint(); };
      sRange.addEventListener("input", () => setSpeed(sRange.value));
      sNum.addEventListener("input", () => { if (sNum.value !== "") setSpeed(sNum.value, true); });
      sNum.addEventListener("change", () => { sNum.value = speed(); });
      const speedLine = el("div", { class: "grad-line" }, [el("span", { text: "Un tour en" }),
        el("div", { class: "range" }, [sRange, sNum, el("span", { class: "grad-unit", text: "s" })])]);

      const bar = el("div", { class: "grad-bar" });
      const firstLabel = el("span", { text: "Couleur" });
      const gradPart = el("div", { class: "grad-part" }, [
        el("div", { class: "grad-line" }, [el("span", { text: "2e couleur" }), el("div", { class: "color" }, [picker, hex, swap])]),
        el("div", { class: "grad-line" }, [el("span", { text: "Direction" }), arrows]),
        el("div", { class: "range" }, [range, num, el("span", { class: "grad-unit", text: "°" })]),
        el("div", { class: "grad-stack" }, [el("span", { text: "Animation" }), animBox]),
        speedLine,
      ]);
      const pop = el("div", { class: "grad-pop", role: "dialog", "aria-label": (f.label || k) + " : couleur", hidden: true }, [
        bar, seg,
        el("div", { class: "grad-line" }, [firstLabel, first]),
        gradPart,
      ]);

      function setMode(value) {
        // Premier passage en dégradé : la 2e couleur et la direction sont enregistrées aussi.
        if (value === "gradient") {
          if (settings[K.second] === undefined) settings[K.second] = second();
          if (settings[K.angle] === undefined) settings[K.angle] = angle();
        }
        onChange(K.mode, value);
        paint();
      }
      function paint() {
        const g = isGrad(), a = anim();
        chip.style.background = bar.style.background = image();
        text.textContent = g ? "Dégradé" + (a !== "none" ? " · " + ANIMS.find((x) => x[0] === a)[1].toLowerCase() : "") : c1().toUpperCase();
        swatch.title = (g ? `Dégradé de ${c1()} à ${second()}` : "Couleur " + c1()) + " : cliquer pour la régler";
        check(solidBtn, !g);
        check(gradBtn, g);
        gradPart.hidden = !g;
        firstLabel.textContent = g ? "1re couleur" : "Couleur";
        animBtns.forEach((b, i) => check(b, ANIMS[i][0] === a));
        speedLine.hidden = a === "none";
      }

      const close = () => {
        pop.hidden = true;
        swatch.setAttribute("aria-expanded", "false");
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("keydown", esc, true);
      };
      const outside = (e) => { if (!pop.contains(e.target) && !swatch.contains(e.target)) close(); };
      const esc = (e) => { if (e.key === "Escape") { close(); swatch.focus(); } };
      swatch.addEventListener("click", () => {
        if (!pop.hidden) return close();
        pop.hidden = false;
        swatch.setAttribute("aria-expanded", "true");
        document.addEventListener("pointerdown", outside, true);
        document.addEventListener("keydown", esc, true);
      });
      // La 1re couleur se règle dans la fenêtre ; l'aperçu suit.
      for (const input of first.querySelectorAll("input")) {
        input.removeAttribute("id");
        input.setAttribute("aria-label", "Première couleur" + (input.type === "text" ? " (code)" : ""));
        input.addEventListener("input", () => setTimeout(paint));
      }
      paint();
      return el("div", { class: "color color-grad" }, [swatch, pop]);
    }

    function updateVisibility() {
      for (const g of opts.schema) for (const f of fieldsOf(g)) {
        if (!f.showIf) continue;
        const row = form.querySelector('.row[data-key="' + CSS.escape(f.key) + '"]');
        if (row) row.hidden = !f.showIf(settings);
      }
    }

    // --- Réglages qui ont besoin d'un autre plugin (« needs » d'un champ, d'un encadré ou d'un groupe) ---------------
    // Sans ce plugin (pas installé ou en pause), la partie est grisée et inactive, avec « Plugin nécessaire : … ».
    let deps = null; // Hark.dependencies() : [{ id, name, ok }]
    const needIds = (x) => (x && x.needs ? [].concat(x.needs).map(String) : []);
    function needs(node, x) {
      const ids = needIds(x);
      if (ids.length) node.dataset.needs = ids.join(" ");
      return node;
    }
    function applyNeeds() {
      if (!deps) return;
      for (const node of form.querySelectorAll("[data-needs]")) {
        const missing = node.dataset.needs.split(" ").map((id) => deps.find((d) => d.id === id) || { id, name: id, ok: false }).filter((d) => !d.ok);
        const off = missing.length > 0;
        node.classList.toggle("hark-needs-off", off);
        node.inert = off;
        let note = node.querySelector(":scope > .hark-needs-note");
        if (!off) { note?.remove(); continue; }
        if (!note) {
          note = el("p", { class: "hark-needs-note" });
          // Dans un groupe repliable, la note va sous le titre.
          const head = node.querySelector(":scope > summary, :scope > legend, :scope > .hark-box-title");
          if (head) head.after(note); else node.append(note);
        }
        note.textContent = "Outil nécessaire : " + missing.map((d) => d.name + (d.state === "paused" ? " (en pause)" : "")).join(", ");
      }
    }
    if (opts.schema.some((g) => needIds(g).length || g.fields.some((f) => needIds(f).length || (Array.isArray(f.fields) && f.fields.some((x) => needIds(x).length))))
      && window.Hark?.dependencies) {
      const setDeps = (d) => { deps = Array.isArray(d) ? d : []; applyNeeds(); };
      Hark.dependencies().then(setDeps).catch(() => {});
      Hark.on("dependencies", setDeps);
    }

    function build() {
      form.replaceChildren();
      let collapsibles = 0;
      for (const g of opts.schema) {
        const gAdv = groupAdvanced(g);
        const fieldRow = (f) => {
          const row = buildField(f);
          if (!gAdv && isAdvanced(f)) row.classList.add("adv");
          return needs(row, f);
        };
        // Encadré : une catégorie de réglages, avec son petit titre.
        const rows = g.fields.map((f) => (Array.isArray(f.fields)
          ? needs(el("div", { class: "hark-box", "data-box": f.box || "" }, [
            f.box ? el("div", { class: "hark-box-title", text: f.box }) : null,
            el("div", { class: "hark-box-body" }, f.fields.map(fieldRow)),
          ]), f)
          : fieldRow(f)));
        // Mode Simple : « + 3 réglages en mode Avancé » en bas du groupe.
        const extra = gAdv ? 0 : fieldsOf(g).filter((f) => f.type !== "info" && isAdvanced(f)).length;
        let more = null;
        if (extra) {
          more = el("button", { type: "button", class: "hark-more", text: `+ ${extra} réglage${extra > 1 ? "s" : ""} en mode Avancé` });
          more.addEventListener("click", () => setAdvanced(true));
        }
        const children = [...rows, more, g.footer ? g.footer(api) : null];
        let box;
        if (g.collapsible ?? opts.collapsible) {
          box = group(g.legend, children, { open: g.open });
          collapsibles++;
        } else {
          box = el("fieldset", {}, [el("legend", { text: g.legend }), ...children]);
        }
        if (gAdv) box.classList.add("adv");
        needs(box, g);
        form.append(box);
      }
      if (collapsibles > 1 && !zones) form.prepend(groupTools(form));
      if (defaults && opts.reset !== false) {
        const reset = el("button", { type: "button", class: "reset", text: current ? "Reprendre la Principale partout" : "Réinitialiser cette page" });
        reset.addEventListener("click", () => {
          if (current) {
            if (!confirm("Reprendre tous les réglages de la Principale dans cette version ?")) return;
            settings = structuredClone(base);
            api.settings = settings;
            build();
            pushPreviews();
            return save();
          }
          if (!confirm("Remettre tous les réglages de cette page aux valeurs par défaut ?")) return;
          settings = structuredClone(defaults);
          api.settings = settings;
          build();
          pushPreviews();
          save();
        });
        form.append(reset);
      }
      updateVisibility();
      applyNeeds();
      markOverrides();
      applySearch();
      if (zones) zones.update();
    }

    // --- Barre « Simple / Avancé » et recherche, au-dessus du formulaire (créée une fois) ---
    const anyAdvanced = opts.schema.some((g) => groupAdvanced(g) || fieldsOf(g).some((f) => f.type !== "info" && isAdvanced(f)));
    const fieldCount = opts.schema.reduce((n, g) => n + fieldsOf(g).filter((f) => f.type !== "info").length, 0);
    let modeBtns = null;
    let searchInput = null;
    const toolbar = anyAdvanced || fieldCount > 8 ? el("div", { class: "hark-toolbar" }) : null;
    if (toolbar) {
      if (anyAdvanced) {
        const b = (on, text, help) => {
          const x = el("button", { type: "button", role: "radio", text, title: help });
          x.addEventListener("click", () => setAdvanced(on));
          return x;
        };
        modeBtns = [b(false, "Simple", "L'essentiel"), b(true, "Avancé", "Tous les réglages : police, CSS, réglages fins…")];
        toolbar.append(el("div", { class: "hark-mode", role: "radiogroup", "aria-label": "Réglages affichés" }, modeBtns));
      }
      if (fieldCount > 8) {
        searchInput = el("input", { type: "search", class: "hark-search", placeholder: "Chercher un réglage", "aria-label": "Chercher un réglage", autocomplete: "off" });
        searchInput.addEventListener("input", applySearch);
        searchInput.addEventListener("keydown", (e) => { if (e.key === "Escape" && searchInput.value) { searchInput.value = ""; applySearch(); } });
        toolbar.append(searchInput);
      }
    }
    function applyMode() {
      form.classList.toggle("hark-simple", !advanced);
      if (modeBtns) modeBtns.forEach((x, i) => x.setAttribute("aria-checked", String(i === 1 ? advanced : !advanced)));
      if (zones) zones.update();
    }
    modeListeners.add(applyMode);
    applyMode();

    // Recherche : seuls les réglages dont le nom (ou l'aide) correspond, groupes ouverts ; tous modes confondus.
    function applySearch() {
      const q = norm(searchInput ? searchInput.value.trim() : "");
      form.classList.toggle("hark-searching", !!q);
      if (zones) zones.page.classList.toggle("hark-searching", !!q);
      for (const box of form.querySelectorAll(":scope > details.hark-group, :scope > fieldset")) {
        const legend = norm(box.querySelector(":scope > summary, :scope > legend")?.textContent);
        let hits = 0;
        for (const row of box.querySelectorAll(".row")) {
          const text = norm([row.querySelector(":scope > label")?.textContent, ...[...row.querySelectorAll(":scope > .help, .hark-line")].map((h) => h.textContent)].join(" "));
          const hit = !q || legend.includes(q) || text.includes(q);
          row.classList.toggle("search-miss", !hit);
          if (hit && !row.hidden) hits++; // (un réglage masqué par sa condition ne compte pas)
        }
        box.classList.toggle("search-miss", !!q && !hits && !legend.includes(q));
        if (box.tagName === "DETAILS" && !zones) {
          if (q) { if (!("wasOpen" in box.dataset)) box.dataset.wasOpen = box.open ? "1" : "0"; box.open = true; }
          else if ("wasOpen" in box.dataset) { box.open = box.dataset.wasOpen === "1"; delete box.dataset.wasOpen; }
        }
      }
      if (zones) zones.update(); // recherche : toutes les parties ouvertes, sinon la partie choisie
    }

    function markOverrides() {
      for (const row of form.querySelectorAll(".row[data-keys]")) {
        const keys = JSON.parse(row.dataset.keys);
        row.classList.toggle("overridden", !row.classList.contains("shared") && keys.some((k) => !same(k, settings[k], base[k])));
      }
    }

    // Barre des versions, au-dessus du formulaire.
    const SUGGESTED = ["Jeu", "Discussion", "Pause", "Début de live", "Fin de live"];
    const bar = vinfo ? el("div", { class: "hark-versions" }) : null;
    // Un clic ailleurs ou Échap referme le menu « ⋯ ».
    document.addEventListener("pointerdown", (e) => { if (menuOpen && zones && !bar.contains(e.target)) { menuOpen = false; renderBar(); } });
    document.addEventListener("keydown", (e) => { if (menuOpen && e.key === "Escape") { menuOpen = false; renderBar(); } });
    const linkOf = (s, vid) => (vid ? s.url + (s.url.includes("?") ? "&" : "?") + "v=" + vid : s.url);
    let menuOpen = false;
    // Bouton « Tester » : le cœur (panel) dit si ce plugin écoute des événements Twitch.
    let testable = false;
    if (window.parent !== window) {
      const core = "http://localhost:" + location.port;
      window.addEventListener("message", (e) => {
        if (e.origin !== core || e.data?.type !== "hark:test-caps" || testable === !!e.data.test) return;
        testable = !!e.data.test;
        renderBar();
      });
      window.parent.postMessage({ type: "hark:test-hello" }, core);
    }

    async function selectVersion(vid) {
      if (saveTimer) await save(); // modification en attente : dans la version où elle a été faite
      try {
        const [r, info] = await Promise.all([window.Hark.settings(), window.Hark.versions()]);
        vinfo = info;
        base = r.settings;
        const v = versionOf(vid);
        current = v ? v.id : null;
        settings = current ? { ...structuredClone(base), ...structuredClone(v.overrides) } : base;
      } catch (err) {
        return setStatus("Erreur : " + err.message, "err");
      }
      try { current ? localStorage.setItem(VKEY, current) : localStorage.removeItem(VKEY); } catch {}
      api.settings = settings;
      menuOpen = false;
      renderBar();
      build();
      pushPreviews();
      statusIdle();
    }
    const statusIdle = () => setStatus(current ? `Version « ${versionOf(current).name} » : les réglages marqués ● diffèrent de la Principale, les autres la suivent.` : "Les modifications sont enregistrées automatiquement");

    // Saisie d'un nom dans la barre (nouvelle version, renommer).
    function askName(label, value, onOk) {
      const input = el("input", { type: "text", maxlength: "40", list: "hark-version-names", placeholder: "Nom (ex : Jeu, Pause…)" });
      input.value = value;
      const ok = el("button", { type: "button", class: "btn", text: label });
      const cancel = el("button", { type: "button", class: "btn", text: "Annuler" });
      const done = async () => {
        const name = input.value.trim();
        if (!name) return input.focus();
        ok.disabled = true;
        try { await onOk(name); } catch (err) { ok.disabled = false; setStatus("Erreur : " + err.message, "err"); }
      };
      ok.addEventListener("click", done);
      cancel.addEventListener("click", renderBar);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); done(); } if (e.key === "Escape") renderBar(); });
      bar.replaceChildren(el("span", { class: "hark-versions-label", text: "Version" }), input, ok, cancel);
      input.focus();
      input.select();
    }

    function renderBar() {
      if (!bar) return;
      // Adresses affichées par la page (<code class="obs-url" data-page="…">) : celles de la version choisie.
      for (const c of document.querySelectorAll(".obs-url[data-page]")) {
        c.textContent = linkOf({ url: pageUrl(c.dataset.page) }, current);
      }
      ensureDatalist("hark-version-names", SUGGESTED.filter((n) => !vinfo.versions.some((v) => v.name === n)));
      const select = el("select", { title: "Version affichée et réglée ici" }, [
        el("option", { value: "", text: "Principale" }),
        ...vinfo.versions.map((v) => el("option", { value: v.id, text: v.name + (vinfo.follow && v.scenes.length ? " — " + v.scenes.join(", ") : "") })),
      ]);
      select.value = current || "";
      select.addEventListener("change", () => selectVersion(select.value));

      const add = el("button", { type: "button", class: "btn", title: "Nouvelle version, à partir de celle affichée", text: "+ Nouvelle" });
      add.addEventListener("click", () => askName("Créer", "", async (name) => {
        const body = current ? { action: "create", name, from: current } : { action: "create", name };
        const r = await window.Hark.versionAction(body);
        await selectVersion(r.version.id);
      }));

      const more = el("button", { type: "button", class: "btn", title: "Liens, renommer, supprimer", "data-icon": "ellipsis" });
      more.addEventListener("click", () => { menuOpen = !menuOpen; renderBar(); });

      const children = [el("span", { class: "hark-versions-label", text: "Version" }), select, add, more];
      // Dans le panel : le cœur affiche la fenêtre « Ajouter dans OBS » (choix du widget et de la scène).
      if (window.parent !== window) {
        const obs = el("button", { type: "button", class: "btn primary hark-add-obs", title: "Créer la source navigateur dans OBS, avec la bonne taille", "data-icon": "clapperboard", text: "Ajouter dans OBS" });
        obs.addEventListener("click", () => window.parent.postMessage({ type: "hark:add-source", version: current }, "http://localhost:" + location.port));
        children.push(obs);
        // « Tester » : seulement si le plugin réagit à des événements Twitch (le cœur répond à hark:test-hello).
        if (testable) {
          const test = el("button", { type: "button", class: "btn hark-test-btn", title: "Envoyer un faux follow, raid, message… à cet outil (rien n'est envoyé sur Twitch)", "data-icon": "flask-conical", text: "Tester" });
          test.addEventListener("click", () => window.parent.postMessage({ type: "hark:test" }, "http://localhost:" + location.port));
          children.push(test);
        }
      }
      if (menuOpen) {
        const menu = el("div", { class: "hark-vmenu" });
        // Dans le panel : règles « version selon la scène » (fenêtre du cœur, qui connaît les scènes d'OBS).
        if (window.parent !== window) {
          const sc = el("button", { type: "button", class: "btn", "data-icon": "shuffle", text: "Selon la scène" + (vinfo.follow ? " (activé)" : "…") });
          sc.addEventListener("click", () => window.parent.postMessage({ type: "hark:version-scenes", version: current }, "http://localhost:" + location.port));
          menu.append(sc);
        }
        for (const s of vinfo.sources) {
          const url = linkOf(s, current);
          const copy = el("button", { type: "button", class: "btn", title: url, "data-icon": "link", text: "Copier le lien" + (vinfo.sources.length > 1 ? " · " + s.label : "") });
          copy.addEventListener("click", async () => {
            try { await navigator.clipboard.writeText(url); setStatus("✓ Lien copié : " + url, "ok"); }
            catch { setStatus("Lien : " + url); }
          });
          menu.append(copy);
        }
        if (current) {
          const v = versionOf(current);
          const rename = el("button", { type: "button", class: "btn", "data-icon": "pencil", text: "Renommer" });
          rename.addEventListener("click", () => askName("Renommer", v.name, async (name) => {
            await window.Hark.versionAction({ action: "rename", id: v.id, name });
            await selectVersion(v.id);
          }));
          const del = el("button", { type: "button", class: "btn danger", "data-icon": "trash", text: "Supprimer" });
          del.addEventListener("click", async () => {
            if (!confirm(`Supprimer la version « ${v.name} » ?\n\nLes sources OBS qui l'utilisent afficheront la Principale.`)) return;
            try {
              await window.Hark.versionAction({ action: "delete", id: v.id });
              await selectVersion("");
            } catch (err) { setStatus("Erreur : " + err.message, "err"); }
          });
          menu.append(rename, del);
        }
        children.push(menu);
      }
      bar.replaceChildren(...children);
    }

    form.addEventListener("submit", (e) => e.preventDefault());
    sections(form);
    if (zones) zones.page.addEventListener("hark-section", () => { if (searchInput && searchInput.value) { searchInput.value = ""; applySearch(); } });
    const api = { settings, setStatus, save, rebuild: build, pushPreviews, el };
    if (bar) {
      if (zones) zones.head.prepend(bar); else form.before(bar);
      // Versions modifiées ailleurs (scènes, autre onglet) : barre à jour, sauf pendant la saisie d'un nom.
      window.Hark.on("versions", async () => {
        if (bar.querySelector("input[type=text]")) return;
        try {
          const info = await window.Hark.versions();
          for (const v of vinfo.versions) {
            const fresh = info.versions.find((x) => x.id === v.id);
            if (fresh) Object.assign(v, { name: fresh.name, scenes: fresh.scenes });
          }
          vinfo.follow = info.follow;
          renderBar();
        } catch {}
      });
      let saved = null;
      try { saved = localStorage.getItem(VKEY); } catch {}
      if (saved && versionOf(saved)) {
        current = saved;
        settings = { ...structuredClone(base), ...structuredClone(versionOf(saved).overrides) };
        api.settings = settings;
      }
      renderBar();
    }
    if (toolbar) { if (!zones) form.before(toolbar); else if (bar) bar.after(toolbar); else zones.head.prepend(toolbar); }
    build();
    loadMediaList();
    // Les aperçus reçoivent les réglages dès qu'ils sont chargés.
    const frames = typeof opts.previews === "function" ? opts.previews() : opts.previews || [];
    for (const f of frames) f.addEventListener("load", pushPreviews);
    pushPreviews();
    statusIdle();
    return api;
  }

  // Liste des overlays d'un plugin, avec leur adresse à copier : [[page, nom, largeur, hauteur, remarque?]].
  // À donner comme footer d'un groupe : footer: HarkForms.sourcesList(SOURCES).
  const sourcesList = (sources) => (api) => el("div", { class: "sources" }, sources.map(([page, name, w, h, note]) => {
    const url = pageUrl(page);
    const b = el("button", { type: "button", class: "btn", text: "Copier" });
    b.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(url);
        api.setStatus("✓ Adresse copiée : colle-la dans une source « Navigateur » d'OBS", "ok");
      } catch {
        api.setStatus("Copie impossible : sélectionne l'adresse à la main", "err");
      }
    });
    return el("div", { class: "source" }, [
      el("b", {}, [name + " ", el("small", { text: `${w} × ${h}` + (note ? " · " + note : "") })]),
      b,
      el("code", { text: url }),
    ]);
  }));

  // <code class="obs-url" data-page="overlay.html"> : adresse à coller dans OBS (source « Navigateur »).
  for (const c of document.querySelectorAll(".obs-url[data-page]")) c.textContent = pageUrl(c.dataset.page);

  window.HarkForms = Object.freeze({ mount, el, group, groupTools, sections, sourcesList });
})();
