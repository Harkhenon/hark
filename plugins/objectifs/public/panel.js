// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Objectifs » du panel : réglages, aperçu, et ajustements à la main.
const { el } = HarkForms;
const frame = document.getElementById("frame");
document.querySelectorAll(".obs-url").forEach((c) => { c.textContent = location.origin + Hark.base + "/" + c.dataset.page; });

const MODES = [["session", "Depuis le début du live"], ["total", "Total de la chaîne"]];
const goalFields = (g, withMode, help) => [
  { key: g + "Enabled", label: "Activer", type: "checkbox" },
  { key: g + "Label", label: "Titre", type: "text", showIf: (s) => s[g + "Enabled"] },
  { key: g + "Target", label: "Objectif", type: "number", showIf: (s) => s[g + "Enabled"] },
  ...(withMode ? [{ key: g + "Mode", label: "Compter", type: "select", options: MODES, showIf: (s) => s[g + "Enabled"] }] : []),
  ...(help ? [{ type: "info", key: g + "Help", help }] : []),
];

HarkForms.mount({
  form: document.getElementById("form"),
  status: document.getElementById("status"),
  collapsible: true,
  previews: () => [frame],
  schema: [
    { legend: "💜 Followers", open: true, fields: goalFields("follows", true) },
    { legend: "⭐ Abonnés", fields: goalFields("subs", true, "Nouveaux subs, réabonnements et subs offerts comptent tous dans le mode « depuis le début du live ».") },
    { legend: "💎 Bits", fields: goalFields("bits", false, "Les bits reçus depuis le début du live.") },
    { legend: "🎯 Objectif libre", fields: goalFields("custom", false, "Il avance avec les boutons + / − à droite : nombre de victoires, de dons, de pompes…") },
    { legend: "Général", fields: [
      { key: "autoReset", label: "Remettre à zéro au début de chaque live", type: "checkbox" },
      { key: "doneText", label: "Texte quand l'objectif est atteint", type: "text", help: "Vide = le titre reste affiché" },
      { key: "celebrate", label: "Faire briller la barre quand l'objectif est atteint", type: "checkbox" },
    ]},
    { legend: "Style", fields: [
      { key: "style", label: "Disposition", type: "select", options: [["barre", "Texte dans la barre"], ["dessus", "Texte au-dessus"], ["fin", "Barre fine, texte au-dessus"]] },
      { key: "barColor", label: "Couleur de la barre", type: "color", gradient: { mode: "barMode", second: "barColor2", angle: "barAngle" } },
      { key: "trackColor", label: "Couleur du fond", type: "color", gradient: true },
      { key: "trackOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100 },
      { key: "height", label: "Hauteur (px)", type: "range", min: 12, max: 120 },
      { key: "radius", label: "Arrondi (px)", type: "range", corners: true, min: 0, max: 60 },
      { key: "fontFamily", label: "Police", type: "font" },
      { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
      { key: "textSize", label: "Taille du texte (px)", type: "range", min: 10, max: 60 },
      { key: "textColor", label: "Couleur du texte", type: "color", gradient: true },
      { key: "showNumbers", label: "Afficher « 12 / 20 »", type: "checkbox" },
      { key: "showPercent", label: "Afficher le pourcentage", type: "checkbox" },
    ]},
    { legend: "CSS personnalisé", fields: [
      { key: "customCss", type: "textarea", wide: true, placeholder: ".goal-label { text-transform: uppercase; }",
        help: "Classes : .goal, .goal.done, .goal-track, .goal-fill, .goal-text, .goal-label, .goal-count" },
    ]},
  ],
});

// --- Ajustements à la main -------------------------------------------------------------------
const adjustBox = document.getElementById("adjust");
const ICON = { follows: "💜", subs: "⭐", bits: "💎", custom: "🎯" };
const MODE_TEXT = { session: "depuis le début du live", total: "total relu sur Twitch", manuel: "à la main" };

async function adjust(body) {
  try { renderAdjust(await Hark.api("adjust", body)); } catch (err) { alert("Objectifs : " + err.message); }
}

function renderAdjust(snap) {
  adjustBox.replaceChildren();
  for (const g of snap.goals) {
    const row = el("div", { class: "adjust-row" }, [
      el("b", { text: ICON[g.id] + " " + g.label }),
      el("span", { class: "val", text: `${g.current} / ${g.target}` + (g.enabled ? "" : " (désactivé)") }),
    ]);
    if (g.mode === "total") {
      row.append(el("span", { class: "help", text: g.totalKnown ? MODE_TEXT.total : "total pas encore relu (compte Twitch connecté ?)" }));
    } else {
      const minus = el("button", { type: "button", class: "btn icon", text: "−" });
      const plus = el("button", { type: "button", class: "btn icon", text: "+" });
      const input = el("input", { type: "number", min: 0, placeholder: "valeur" });
      const set = el("button", { type: "button", class: "btn", text: "Fixer" });
      minus.addEventListener("click", () => adjust({ goal: g.id, delta: -1 }));
      plus.addEventListener("click", () => adjust({ goal: g.id, delta: 1 }));
      set.addEventListener("click", () => { if (input.value !== "") adjust({ goal: g.id, set: Number(input.value) }); });
      row.append(minus, plus, input, set, el("span", { class: "help", text: MODE_TEXT[g.mode] }));
    }
    adjustBox.append(row);
  }
  const reset = el("button", { type: "button", class: "btn", text: "↺ Remettre le live à zéro" });
  reset.addEventListener("click", () => { if (confirm("Remettre à zéro les followers, abonnés et bits du live ?")) adjust({ reset: true }); });
  adjustBox.append(el("div", { class: "adjust-row" }, [reset,
    el("span", { class: "help", text: "Compté depuis le " + new Date(snap.sessionStart).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) })]));
}

Hark.on("goals", renderAdjust);
Hark.api("goals").then(renderAdjust).catch((err) => { adjustBox.textContent = "Indisponible : " + err.message; });
