// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Commun à la page du panel (infos.js) et à la boîte de l'accueil (accueil.js).
window.InfosStream = (() => {
  const list = (a) => JSON.stringify([...a].filter((l) => l !== "MatureGame").sort()); // MatureGame : réglée par Twitch
  return {
    // Pré-réglage qui correspond exactement aux infos actuelles de Twitch ?
    matches: (p, info) => !!info && p.title === info.title && (p.game?.id || null) === (info.game?.id || null)
      && JSON.stringify(p.tags) === JSON.stringify(info.tags) && (!p.language || p.language === info.language)
      && list(p.labels) === list(info.labels) && p.branded === info.branded,
  };
})();
