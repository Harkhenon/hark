// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Alertes » du panel : la page est commune aux plugins d'alertes (/core/alerts-panel.js).
const TYPES = [
  ["follow", "Follow", "{name}"],
  ["sub", "Nouvel abonnement", "{name}, {tier}"],
  ["resub", "Réabonnement", "{name}, {tier}, {months}, {message}"],
  ["gift", "Subs offerts", "{name}, {tier}, {amount} (nombre de subs)"],
  ["cheer", "Bits (cheer)", "{name}, {amount} (bits), {message}"],
  ["raid", "Raid", "{name}, {amount} (viewers)"],
  ["redeem", "Points de chaîne", "{name}, {reward}, {amount} (coût), {message}",
    "Cette alerte est la même pour toutes les récompenses. Pour un son, une image, un texte ou une action OBS propres à une récompense, utilise le plugin « Points de chaîne » (une carte par récompense)."],
];

HarkAlertsPanel.controls(document.getElementById("queue"));
HarkAlertsPanel.mount({
  types: TYPES,
  general: [
    { key: "messages", type: "lines", lines: [
      { toggle: "showMessage", text: "Afficher le message du viewer (resub, cheer, texte d'une récompense)" },
      { text: "Pas d'alerte pour les cheers de moins de {minBits} bits", inputs: { minBits: { min: 0 } } },
    ] },
  ],
});
