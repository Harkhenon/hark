// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Alertes Tipeee : le déroulement est commun à tous les plugins d'alertes (/core/alerts.js).
HarkAlerts.start({
  example: "donation",
  // Palier d'un don : le plus haut dont le minimum est atteint (même calcul dans main.js).
  variant: (a, s) => (a.type !== "donation" ? "" : a.tier || ["tier1", "tier2", "tier3"].filter((t) => s[t + "Enabled"] && a.value >= Number(s[t + "Min"]))
    .sort((x, y) => s[y + "Min"] - s[x + "Min"])[0] || ""),
  ignore: (a, s) => a.type === "donation" && Number(a.value) < Number(s.minAmount || 0),
});
