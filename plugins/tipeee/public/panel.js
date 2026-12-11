// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Tipeee » du panel : connexion (clé API) et réglages des alertes.
const { el } = HarkForms;
const frame = document.getElementById("alerts-frame");
const $ = (id) => document.getElementById(id);

// Adresse à coller dans OBS (source « Navigateur »).
document.querySelectorAll(".obs-url").forEach((c) => { c.textContent = location.origin + Hark.base + "/" + c.dataset.page; });

// --- Connexion à TipeeeStream -------------------------------------------------------------------
// La clé n'est jamais renvoyée par le serveur : seuls ses 4 derniers caractères servent de repère.
const STATES = {
  idle: ["Clé API à saisir", ""],
  connecting: ["Connexion…", "wait"],
  connected: ["Connecté", "ok"],
  refused: ["Clé refusée", "err"],
  error: ["Injoignable", "err"],
};
function showService(svc) {
  const stream = svc === "tipeeestream";
  $("tp-service").value = svc;
  $("tp-service-name").textContent = stream ? "TipeeeStream" : "Tipeee";
  $("tp-help-tipeee").hidden = stream;
  $("tp-help-tipeeestream").hidden = !stream;
  $("tp-user-row").hidden = !stream;
  $("tp-key-label").textContent = stream ? "Clé API" : "Adresse du widget « Alerte de Tip »";
}
$("tp-service").addEventListener("change", () => showService($("tp-service").value));

function showStatus(s) {
  if (!s) return;
  if (document.activeElement !== $("tp-service")) showService(s.service || "tipeee");
  const [label, cls] = STATES[s.state] || [s.state, ""];
  $("tp-state").textContent = label;
  $("tp-state").className = "tp-state " + cls;
  $("tp-key").placeholder = s.configured ? `Clé enregistrée (${s.hint}) : colle une autre adresse pour la remplacer`
    : s.service === "tipeeestream" ? "Colle ta clé API" : "https://fr.tipeee.com/widgets/…";
  if (document.activeElement !== $("tp-user")) $("tp-user").value = s.username || "";
  $("tp-clear").hidden = !s.configured;
  $("tp-retry").hidden = !s.configured || s.state === "connected" || s.state === "connecting";
  $("tp-save").textContent = s.configured ? "Enregistrer" : "Enregistrer et se connecter";
  const detail = s.state === "connected"
    ? (s.last ? `Dernier événement : ${s.last.name}${s.last.amount ? " · " + s.last.amount : ""}` : "En attente d'un événement…")
    : s.detail || (s.configured ? "" : "Sans l'adresse du widget, seules les alertes de test fonctionnent.");
  $("tp-detail").textContent = detail;
  $("tp-detail").className = "tp-detail" + (s.state === "refused" || s.state === "error" ? " err" : "");
}

async function saveKey(body) {
  $("tp-save").disabled = true;
  $("tp-detail").className = "tp-detail";
  $("tp-detail").textContent = "Vérification…";
  try {
    showStatus(await Hark.api("cle", body));
    $("tp-key").value = "";
    $("tp-key").type = "password";
  } catch (err) {
    $("tp-detail").textContent = err.message;
    $("tp-detail").className = "tp-detail err";
  } finally {
    $("tp-save").disabled = false;
  }
}
$("tp-save").addEventListener("click", () => saveKey({ input: $("tp-key").value.trim(), username: $("tp-user").value.trim(), service: $("tp-service").value }));
$("tp-key").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("tp-save").click(); } });
$("tp-show").addEventListener("click", () => { $("tp-key").type = $("tp-key").type === "password" ? "text" : "password"; });
$("tp-clear").addEventListener("click", () => {
  if (confirm("Effacer la clé ? Les alertes Tipeee s'arrêteront jusqu'à ce que tu colles de nouveau l'adresse du widget.")) saveKey({ clear: true });
});
$("tp-retry").addEventListener("click", async () => { try { showStatus(await Hark.api("reconnecter", {})); } catch {} });
Hark.api("etat").then(showStatus).catch(() => { $("tp-state").textContent = "?"; });
Hark.on("status", () => Hark.api("etat").then(showStatus).catch(() => {}));

// --- Réglages des alertes ------------------------------------------------------------------------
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

const TWITCH_TOO = "TipeeeStream seulement. Twitch envoie déjà cet événement au plugin « Alertes » : ne l'active ici que si tu n'utilises pas Alertes pour ça, sinon il s'affichera deux fois.";
const TYPES = [
  ["donation", "Tips", "{name}, {amount} (montant, ex. 5,00 €), {periode} (« par mois », « par contenu » ou rien), {message}"],
  ["follow", "Follows (via TipeeeStream)", "{name}", TWITCH_TOO],
  ["subscription", "Abonnements (via TipeeeStream)", "{name}, {months} (mois), {message}", TWITCH_TOO],
  ["hosting", "Hosts / raids (via TipeeeStream)", "{name}, {amount} (viewers)", TWITCH_TOO],
];

HarkForms.mount({
  form: $("form"),
  status: $("status"),
  collapsible: true, // un menu déroulant par groupe de réglages
  previews: () => [frame],
  schema: [
    { legend: "Général", open: true, fields: [
      { key: "duration", label: "Durée d'une alerte (s)", type: "range", min: 2, max: 30 },
      { key: "animation", label: "Animation", type: "select",
        options: [["zoom", "Zoom"], ["slide", "Glissement"], ["bounce", "Rebond"], ["fade", "Fondu"]] },
      { key: "volume", label: "Volume des sons (%)", type: "range", min: 0, max: 100 },
      { key: "showMessage", label: "Afficher le message du tipeur", type: "checkbox", help: "Seulement s'il l'a rendu public" },
      { key: "minAmount", label: "Tip minimum", type: "number", step: 0.5, help: "Les tips en dessous de ce montant (dans ta monnaie) ne déclenchent pas d'alerte. 0 = tous" },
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
      { key: "bgColor", label: "Couleur du fond", type: "color", gradient: { mode: "bgMode", second: "bgColor2", angle: "bgAngle" } },
      { key: "bgOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100, help: "À 0, pas de fond (ni couleur ni dégradé)" },
      { key: "radius", label: "Arrondi (px)", type: "range", corners: true, min: 0, max: 60 },
    ]},
    ...TYPES.map(([type, legend, vars, info]) => ({ legend, footer: testButtons(type), fields: [
      ...(info ? [{ key: type + "Help", type: "info", help: info }] : []),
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
