// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Alertes Tipeee : le déroulement est commun à tous les plugins d'alertes (/core/alerts.js).
HarkAlerts.start({
  ignore: (a, s) => a.type === "donation" && Number(a.value) < Number(s.minAmount || 0),
});
