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
// Champ color avec gradient: true : choix « Uni » ou « Dégradé » (2e couleur et direction), enregistrés dans
// <clé>Mode ("solid" | "gradient"), <clé>2 et <clé>Angle ; l'overlay les applique avec Hark.fill().
// Options d'un groupe : legend, fields, footer: (api) => élément ajouté en bas du groupe,
// collapsible (menu déroulant), open (ouvert par défaut quand il est repliable).
// Option de mount : collapsible: true rend tous les groupes repliables (un groupe peut mettre collapsible: false).
// Pour une page construite à la main : HarkForms.group(titre, enfants, { open }) crée le même menu déroulant.
(() => {
  const FONTS = [
    "Segoe UI", "Arial", "Verdana", "Tahoma", "Trebuchet MS", "Georgia", "Impact", "Consolas", "Comic Sans MS",
    "Poppins", "Montserrat", "Roboto", "Inter", "Bebas Neue", "Oswald", "Press Start 2P", "Bangers",
    "Nunito", "Lato", "Quicksand", "VT323",
  ];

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
    details.addEventListener("toggle", () => rememberOpen(id, details.open));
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

    const setStatus = (text, cls = "") => {
      if (!statusEl) return;
      statusEl.textContent = text;
      statusEl.className = "hark-status " + cls;
    };

    // Liste des médias seulement si le formulaire a un champ « media » (autorisation media du plugin).
    const hasMediaField = opts.schema.some((g) => g.fields.some((f) => f.type === "media"));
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
      try {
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
      pushPreviews();
      setStatus("Modifications en cours…");
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 350);
    }

    function buildField(f) {
      if (f.type === "info") return el("div", { class: "row wide", "data-key": f.key }, [el("div", { class: "help info", text: f.help })]);
      const id = "f-" + f.key;
      const value = settings[f.key];
      let control;
      if (f.type === "checkbox") {
        control = el("input", { type: "checkbox", id });
        control.checked = !!value;
      } else if (f.type === "range") {
        const range = el("input", { type: "range", min: f.min, max: f.max, step: f.step || 1 });
        const num = el("input", { type: "number", id, min: f.min, step: f.step || 1 });
        range.value = num.value = value;
        range.addEventListener("input", () => { num.value = range.value; onChange(f.key, Number(range.value)); });
        num.addEventListener("input", () => { range.value = num.value; if (num.value !== "") onChange(f.key, Number(num.value)); });
        control = el("div", { class: "range" }, [range, num]);
      } else if (f.type === "color") {
        const picker = el("input", { type: "color" });
        const hex = el("input", { type: "text", id, spellcheck: "false" });
        picker.value = /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000";
        hex.value = value;
        picker.addEventListener("input", () => { hex.value = picker.value; onChange(f.key, picker.value); });
        hex.addEventListener("input", () => {
          if (/^#[0-9a-f]{6}$/i.test(hex.value)) picker.value = hex.value;
          onChange(f.key, hex.value);
        });
        control = el("div", { class: "color" }, [picker, hex]);
        if (f.gradient) control = gradientControl(f, control);
      } else if (f.type === "select") {
        control = el("select", { id }, f.options.map(([v, t]) => el("option", { value: v, text: t })));
        control.value = value;
      } else if (f.type === "textarea") {
        control = el("textarea", { id, spellcheck: "false", placeholder: f.placeholder || "" });
        control.value = value;
      } else if (f.type === "number") {
        control = el("input", { type: "number", id, min: f.min, max: f.max, step: f.step });
        control.value = value;
        control.addEventListener("input", () => { if (control.value !== "") onChange(f.key, Number(control.value)); });
      } else {
        const list = { font: "hark-fonts", media: "hark-media" }[f.type] || null;
        control = el("input", { type: "text", id, list, placeholder: f.placeholder || (f.type === "media" ? "https://… ou fichier choisi avec 📁" : null) });
        control.value = value;
      }

      // Champ média : URL libre + bouton pour envoyer un fichier du PC + bouton pour vider.
      let wrapper = control;
      if (f.type === "media" && media) {
        const input = control;
        const picker = el("input", { type: "file", accept: f.accept || "", hidden: true });
        const browse = el("button", { type: "button", class: "btn icon", title: "Choisir un fichier sur le PC", text: "📁" });
        const clear = el("button", { type: "button", class: "btn icon", title: "Retirer", text: "✕" });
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
      if (f.help) row.append(el("div", { class: "help", text: f.help }));
      return row;
    }

    // Couleur unie ou dégradé : menu Uni / Dégradé, puis 2e couleur et direction quand « Dégradé » est choisi.
    function gradientControl(f, first) {
      const k = f.key;
      const mode = el("select", { title: "Couleur unie ou dégradé" }, [el("option", { value: "solid", text: "Uni" }), el("option", { value: "gradient", text: "Dégradé" })]);
      mode.value = settings[k + "Mode"] === "gradient" ? "gradient" : "solid";
      const c2 = /^#[0-9a-f]{6}$/i.test(settings[k + "2"]) ? settings[k + "2"] : "#9147ff";
      const picker = el("input", { type: "color", title: "Deuxième couleur" });
      const hex = el("input", { type: "text", spellcheck: "false", title: "Deuxième couleur" });
      picker.value = hex.value = c2;
      picker.addEventListener("input", () => { hex.value = picker.value; onChange(k + "2", picker.value); });
      hex.addEventListener("input", () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { picker.value = hex.value; onChange(k + "2", hex.value); } });
      const angle = Number.isFinite(Number(settings[k + "Angle"])) && settings[k + "Angle"] !== undefined ? Number(settings[k + "Angle"]) : 90;
      const range = el("input", { type: "range", min: 0, max: 360, step: 15, title: "Direction du dégradé (°) : 0 de bas en haut, 90 de gauche à droite, 180 de haut en bas" });
      const num = el("input", { type: "number", min: 0, max: 360, step: 15, title: range.title });
      range.value = num.value = angle;
      range.addEventListener("input", () => { num.value = range.value; onChange(k + "Angle", Number(range.value)); });
      num.addEventListener("input", () => { if (num.value !== "") { range.value = num.value; onChange(k + "Angle", Number(num.value)); } });
      const second = el("div", { class: "grad-more" }, [el("div", { class: "color" }, [picker, hex]), el("div", { class: "range" }, [range, num]), el("span", { class: "grad-unit", text: "°" })]);
      const sync = () => { second.hidden = mode.value !== "gradient"; };
      mode.addEventListener("change", () => {
        sync();
        // Premier passage en dégradé : la 2e couleur et la direction sont enregistrées aussi.
        if (mode.value === "gradient") {
          if (settings[k + "2"] === undefined) settings[k + "2"] = hex.value;
          if (settings[k + "Angle"] === undefined) settings[k + "Angle"] = Number(num.value);
        }
        onChange(k + "Mode", mode.value);
      });
      sync();
      return el("div", { class: "color-grad" }, [el("div", { class: "color" }, [mode, ...first.children]), second]);
    }

    function updateVisibility() {
      for (const g of opts.schema) for (const f of g.fields) {
        if (!f.showIf) continue;
        const row = form.querySelector('.row[data-key="' + CSS.escape(f.key) + '"]');
        if (row) row.hidden = !f.showIf(settings);
      }
    }

    function build() {
      form.replaceChildren();
      let collapsibles = 0;
      for (const g of opts.schema) {
        const children = [...g.fields.map(buildField), g.footer ? g.footer(api) : null];
        if (g.collapsible ?? opts.collapsible) {
          form.append(group(g.legend, children, { open: g.open }));
          collapsibles++;
        } else {
          form.append(el("fieldset", {}, [el("legend", { text: g.legend }), ...children]));
        }
      }
      if (collapsibles > 1) form.prepend(groupTools(form));
      if (defaults && opts.reset !== false) {
        const reset = el("button", { type: "button", class: "reset", text: "Réinitialiser cette page" });
        reset.addEventListener("click", () => {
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
    }

    form.addEventListener("submit", (e) => e.preventDefault());
    const api = { settings, setStatus, save, rebuild: build, pushPreviews, el };
    build();
    loadMediaList();
    // Les aperçus reçoivent les réglages dès qu'ils sont chargés.
    const frames = typeof opts.previews === "function" ? opts.previews() : opts.previews || [];
    for (const f of frames) f.addEventListener("load", pushPreviews);
    pushPreviews();
    setStatus("Les modifications sont enregistrées automatiquement");
    return api;
  }

  window.HarkForms = Object.freeze({ mount, el, group, groupTools });
})();
