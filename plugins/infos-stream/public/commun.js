// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Commun à la page du panel (infos.js) et à la boîte de l'accueil (accueil.js).
window.InfosStream = (() => {
  const list = (a) => JSON.stringify([...a].filter((l) => l !== "MatureGame").sort()); // MatureGame : réglée par Twitch
  // Proposition pour le jeu lancé (/api/game), dans box. actions : { profile, category, other, later } ; sans « other »,
  // un jeu dont la catégorie est inconnue ne montre rien.
  function gameCard(box, p, actions, busy) {
    box.hidden = !p || (!p.category && !actions.other);
    if (box.hidden) return box.replaceChildren();
    const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
    const button = (text, fn, primary) => {
      const b = make("button", { type: "button", className: "btn small" + (primary ? " primary" : ""), textContent: text, disabled: !!busy });
      b.addEventListener("click", fn);
      return b;
    };
    const c = p.category;
    const text = make("p", {}, make("b", { textContent: "Jeu lancé : " + (c?.name || p.game) }),
      make("small", { textContent: c ? "Ta catégorie sur Twitch n'est pas celle-là." : "Hark! n'a pas trouvé sa catégorie. Choisis-la une fois, il s'en souviendra." }));
    const row = make("div", {});
    if (p.profile) row.append(button(`Régler sur « ${p.profile.name} »`, () => actions.profile(p), true));
    if (c) row.append(button(p.profile ? "Catégorie seule" : "Mettre cette catégorie", () => actions.category(p), !p.profile));
    if (actions.other) row.append(button(c ? "Autre catégorie…" : "Choisir la catégorie…", () => actions.other(p), !c));
    row.append(button("Pas maintenant", () => actions.later(p)));
    box.replaceChildren(...(c?.boxArt ? [make("img", { alt: "", src: c.boxArt.replace("{width}", 84).replace("{height}", 112) })] : []), text, row);
  }
  return {
    gameCard,
    // Pré-réglage qui correspond exactement aux infos actuelles de Twitch ?
    matches: (p, info) => !!info && p.title === info.title && (p.game?.id || null) === (info.game?.id || null)
      && JSON.stringify(p.tags) === JSON.stringify(info.tags) && (!p.language || p.language === info.language)
      && list(p.labels) === list(info.labels) && p.branded === info.branded,
  };
})();
