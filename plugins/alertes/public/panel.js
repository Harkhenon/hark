// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Alertes » du panel.
const { el } = HarkForms;
const frame = document.getElementById("alerts-frame");

// Adresse à coller dans OBS (source « Navigateur »).
document.querySelectorAll(".obs-url").forEach((c) => { c.textContent = location.origin + Hark.base + "/" + c.dataset.page; });

// Boutons de test d'une alerte : aperçu ici, ou envoi à la vraie source OBS.
function testButtons(type) {
  return (api) => {
    const preview = el("button", { type: "button", class: "btn primary", text: "▶ Aperçu" });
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
    return el("div", { class: "buttons" }, [preview, obs]);
  };
}

const TYPES = [
  ["follow", "Follow", "{name}"],
  ["sub", "Nouvel abonnement", "{name}, {tier}"],
  ["resub", "Réabonnement", "{name}, {tier}, {months}, {message}"],
  ["gift", "Subs offerts", "{name}, {tier}, {amount} (nombre de subs)"],
  ["cheer", "Bits (cheer)", "{name}, {amount} (bits), {message}"],
  ["raid", "Raid", "{name}, {amount} (viewers)"],
  ["redeem", "Points de chaîne", "{name}, {reward}, {amount} (coût), {message}"],
];

HarkForms.mount({
  form: document.getElementById("form"),
  status: document.getElementById("status"),
  collapsible: true, // un menu déroulant par groupe de réglages
  previews: () => [frame],
  schema: [
    { legend: "Général", open: true, fields: [
      { key: "duration", label: "Durée d'une alerte (s)", type: "range", min: 2, max: 30 },
      { key: "animation", label: "Animation", type: "select",
        options: [["zoom", "Zoom"], ["slide", "Glissement"], ["bounce", "Rebond"], ["fade", "Fondu"]] },
      { key: "volume", label: "Volume des sons (%)", type: "range", min: 0, max: 100 },
      { key: "showMessage", label: "Afficher le message du viewer", type: "checkbox", help: "Message de resub, de cheer ou texte saisi pour une récompense" },
      { key: "minBits", label: "Bits minimum", type: "number", help: "Les cheers en dessous de ce montant ne déclenchent pas d'alerte" },
    ]},
    { legend: "Style", fields: [
      { key: "fontFamily", label: "Police", type: "font" },
      { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
      { key: "textSize", label: "Taille du texte (px)", type: "range", min: 12, max: 120 },
      { key: "textColor", label: "Couleur du texte", type: "color", gradient: true },
      { key: "accentColor", label: "Couleur pseudo / montant", type: "color", gradient: true },
      { key: "messageSize", label: "Taille du message (px)", type: "range", min: 10, max: 80 },
      { key: "messageColor", label: "Couleur du message", type: "color", gradient: true },
      { key: "imageSize", label: "Hauteur de l'image (px)", type: "range", min: 40, max: 600 },
      { key: "textOffset", label: "Décalage vertical du texte (px)", type: "range", min: -400, max: 200,
        help: "Négatif : le texte remonte vers l'image, et passe dessus au-delà de l'espace qui les sépare. Positif : il s'éloigne. 0 = position normale" },
      { key: "bgMode", label: "Type de fond", type: "select", options: [["solid", "Couleur unie"], ["gradient", "Dégradé"]] },
      { key: "bgColor", label: "Couleur du fond", type: "color" },
      { key: "bgColor2", label: "Deuxième couleur du dégradé", type: "color", showIf: (s) => s.bgMode === "gradient" },
      { key: "bgAngle", label: "Direction du dégradé (°)", type: "range", min: 0, max: 360, step: 15, showIf: (s) => s.bgMode === "gradient",
        help: "0 : de bas en haut · 90 : de gauche à droite · 180 : de haut en bas" },
      { key: "bgOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100, help: "À 0, pas de fond (ni couleur ni dégradé)" },
      { key: "radius", label: "Arrondi (px)", type: "range", min: 0, max: 60 },
    ]},
    ...TYPES.map(([type, legend, vars]) => ({ legend, footer: testButtons(type), fields: [
      { key: type + "Enabled", label: "Activer", type: "checkbox" },
      { key: type + "Text", label: "Texte", type: "text", help: "Variables : " + vars, showIf: (s) => s[type + "Enabled"] },
      { key: type + "Image", label: "Image / GIF / vidéo", type: "media", showIf: (s) => s[type + "Enabled"],
        accept: "image/*,video/webm,video/mp4",
        help: "📁 pour choisir un fichier sur le PC, ou colle l'URL d'un fichier externe. Vide = pas d'image" },
      { key: type + "Sound", label: "Son", type: "media", showIf: (s) => s[type + "Enabled"],
        accept: "audio/*,.mp3,.ogg,.wav,.m4a",
        help: "📁 pour choisir un fichier sur le PC, ou colle l'URL d'un son externe. Vide = pas de son" },
    ]})),
    { legend: "CSS personnalisé", fields: [
      { key: "customCss", type: "textarea", wide: true, placeholder: ".text { text-transform: uppercase; }",
        help: "Classes : .alert, .media, .caption (texte + message), .text, .accent, .message" },
    ]},
  ],
});
