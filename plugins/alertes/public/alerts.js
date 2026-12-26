// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Alertes Twitch : le déroulement est commun à tous les plugins d'alertes (/core/alerts.js).
HarkAlerts.start({
  example: "follow",
  ignore: (a, s) => a.type === "cheer" && Number(a.amount) < Number(s.minBits || 0),
  // Les cheermotes (Cheer100, Kappa100…) sont retirés du message affiché.
  message: (a) => (a.type === "cheer" ? (a.message || "").replace(/(^|\s)[A-Za-z]+\d+(?=\s|$)/g, " ").trim() : a.message || ""),
});
