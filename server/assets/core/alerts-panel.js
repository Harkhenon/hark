// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Page de réglages d'un plugin d'alertes (overlay : /core/alerts.js). À charger après /core/forms.js :
//   HarkAlertsPanel.mount({ general: [champs], types: [[type, titre, variables du texte, aide?, champs en plus?]], groups: [groupes] });
//   HarkAlertsPanel.controls(élément) : boutons Pause, Passer, Vider (routes « file » et événement « file » du plugin).
// groups : autres groupes de réglages, placés après les alertes.
// general : réglages propres au plugin, rangés dans l'encadré « Messages et montants » de la partie Général.
// La page contient #form, #status et l'aperçu <iframe id="alerts-frame"> ; le code du plugin répond à « sample?type= »
// (alerte d'exemple) et « test » (alerte envoyée à OBS).
(() => {
  const { el } = HarkForms;
  const frame = document.getElementById("alerts-frame");
  document.head.append(el("style", { text:
    ".alert-hold-label { display: inline-flex; align-items: center; gap: 10px; margin-left: auto; font-size: 13.5px; color: var(--muted); cursor: pointer; }" +
    ".alert-hold-label:has(:checked) { color: var(--text); }" +
    ".alert-queue { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 10px 14px; }" +
    ".alert-queue-state { flex: 1; min-width: 120px; font-size: 13.5px; }" }));

  // Alerte gardée à l'écran dans l'aperçu (un seul type à la fois) : pratique pour régler son apparence.
  let heldType = null;
  async function holdPreview(type, api) {
    heldType = type;
    let alert = null;
    if (type) {
      try { alert = await Hark.api("sample?type=" + type); } catch { return; }
      if (heldType !== type) return; // autre levier entre-temps
    }
    api.pushPreviews();
    frame.contentWindow.postMessage({ type: "hold", alert }, location.origin);
  }

  // Boutons de test d'une alerte : aperçu ici, ou envoi à la vraie source OBS ; levier pour la garder dans l'aperçu.
  function testButtons(type) {
    return (api) => {
      const preview = el("button", { type: "button", class: "btn primary", "data-icon": "play", text: "Aperçu" });
      const obs = el("button", { type: "button", class: "btn", text: "Tester dans OBS" });
      preview.addEventListener("click", async () => {
        const alert = await Hark.api("sample?type=" + type);
        api.pushPreviews();
        frame.contentWindow.postMessage({ type: "alert", alert }, location.origin);
      });
      obs.addEventListener("click", async () => {
        await api.save(); // l'alerte de test utilise les réglages enregistrés
        try {
          await Hark.api("test", { type });
          api.setStatus("✓ Alerte de test envoyée à OBS", "ok");
        } catch (err) {
          api.setStatus("Erreur : " + err.message, "err");
        }
      });
      const keep = el("input", { type: "checkbox", role: "switch", class: "alert-hold" });
      keep.checked = heldType === type;
      keep.addEventListener("change", () => {
        // Un seul type gardé : les autres leviers se coupent.
        document.querySelectorAll(".alert-hold").forEach((k) => { if (k !== keep) k.checked = false; });
        holdPreview(keep.checked ? type : null, api);
      });
      const keepLabel = el("label", { class: "alert-hold-label", title: "Seulement dans cet aperçu, jamais dans OBS" },
        [keep, "Garder l'alerte affichée dans l'aperçu"]);
      return el("div", { class: "buttons" }, [preview, obs, keepLabel]);
    };
  }

  // File des alertes : état, pause, passer, vider.
  function controls(box) {
    const text = el("span", { class: "alert-queue-state" });
    const button = (label, icon, action, title) => {
      const b = el("button", { type: "button", class: "btn", "data-icon": icon, title, text: label });
      b.addEventListener("click", async () => { try { show(await Hark.api("file", { action: action() })); } catch (err) { text.textContent = err.message; } });
      return b;
    };
    let now = {};
    const pause = button("Pause", "pause", () => (now.paused ? "resume" : "pause"), "Les alertes attendent, aucune n'est perdue");
    const resume = button("Reprendre", "play", () => "resume", "Les alertes en attente passent l'une après l'autre");
    const skip = button("Passer", "x", () => "skip", "Retirer de l'écran l'alerte en cours");
    const clear = button("Vider", "trash", () => "clear", "Oublier les alertes en attente");
    function show(s) {
      now = s || {};
      const had = document.activeElement;
      text.textContent = (now.paused ? "En pause" : now.playing ? "Alerte à l'écran" : "Aucune alerte en cours") + (now.waiting ? ` · ${now.waiting} en attente` : "");
      pause.hidden = !!now.paused;
      resume.hidden = !now.paused;
      skip.hidden = !now.playing;
      clear.hidden = !now.waiting;
      if (had?.hidden && box.contains(had)) (now.paused ? resume : pause).focus(); // le bouton utilisé a disparu
    }
    box.classList.add("alert-queue");
    box.append(text, pause, resume, skip, clear);
    show({});
    Hark.api("file").then(show).catch(() => {});
    Hark.on("file", show);
  }

  const fields = ([type, legend, vars, info, extra = []]) => ({ legend, footer: testButtons(type), fields: [
    ...(info ? [{ key: type + "Help", type: "info", help: info }] : []),
    { key: type + "Enabled", label: "Activer", type: "checkbox", wide: true },
    ...extra,
    { box: "Texte et image", fields: [
      { key: type + "Text", label: "Texte", type: "text", help: "Variables : " + vars, showIf: (s) => s[type + "Enabled"] },
      { key: type + "Image", label: "Image / GIF / vidéo", type: "media", showIf: (s) => s[type + "Enabled"],
        accept: "image/*,video/webm,video/mp4",
        help: "Le bouton dossier pour choisir un fichier sur le PC, ou colle l'URL d'un fichier externe. Vide = pas d'image" },
    ]},
    { box: "Son", fields: [
      { key: type + "Sound", label: "Son", type: "media", showIf: (s) => s[type + "Enabled"],
        accept: "audio/*,.mp3,.ogg,.wav,.m4a",
        help: "Le bouton dossier pour choisir un fichier sur le PC, ou colle l'URL d'un son externe. Vide = pas de son" },
    ]},
  ] });

  const mount = ({ general, types, groups = [] }) => HarkForms.mount({
    form: document.getElementById("form"),
    status: document.getElementById("status"),
    collapsible: true, // un menu déroulant par groupe de réglages
    previews: () => [frame],
    schema: [
      { legend: "Général", open: true, fields: [
        { box: "Alertes", fields: [
          { key: "timing", type: "lines", lines: [
            { text: "Chaque alerte reste affichée {duration} secondes", inputs: { duration: { min: 2, max: 30 } } },
            { text: "Volume des sons : {volume} %", inputs: { volume: { min: 0, max: 100 } } },
          ] },
          { key: "animation", label: "Animation", type: "select",
            options: [["zoom", "Zoom"], ["slide", "Glissement"], ["bounce", "Rebond"], ["fade", "Fondu"]] },
        ]},
        ...(general.length ? [{ box: "Messages et montants", fields: general }] : []),
      ]},
      { legend: "Style", fields: [
        { box: "Texte", fields: [
          { key: "fontFamily", label: "Police", type: "font" },
          { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
          { key: "textSize", label: "Taille du texte (px)", type: "range", min: 12, max: 120 },
          { key: "textColor", label: "Couleur du texte", type: "color", gradient: true },
          { key: "accentColor", label: "Couleur pseudo / montant", type: "color", gradient: true },
          { key: "textOffset", label: "Décalage vertical du texte (px)", type: "range", min: -400, max: 200,
            help: "Négatif : le texte remonte vers l'image, et passe dessus au-delà de l'espace qui les sépare. Positif : il s'éloigne. 0 = position normale" },
        ]},
        { box: "Message du viewer", fields: [
          { key: "messageSize", label: "Taille du message (px)", type: "range", min: 10, max: 80 },
          { key: "messageColor", label: "Couleur du message", type: "color", gradient: true },
        ]},
        { box: "Image", fields: [
          { key: "imageSize", label: "Hauteur de l'image (px)", type: "range", min: 40, max: 600 },
        ]},
        { box: "Fond", fields: [
          { key: "bgColor", label: "Couleur du fond", type: "color", gradient: { mode: "bgMode", second: "bgColor2", angle: "bgAngle" } },
          { key: "bgOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100, help: "À 0, pas de fond (ni couleur ni dégradé)" },
          { key: "radius", label: "Arrondi (px)", type: "range", corners: true, min: 0, max: 60 },
        ]},
      ]},
      ...types.map(fields),
      ...groups,
      { legend: "CSS personnalisé", fields: [
        { box: "CSS", fields: [
          { key: "customCss", type: "textarea", wide: true, placeholder: ".text { text-transform: uppercase; }",
            help: "Classes : .alert, .media, .caption (texte + message), .text, .accent, .message" },
        ]},
      ]},
    ],
  });

  window.HarkAlertsPanel = Object.freeze({ mount, controls });
})();
