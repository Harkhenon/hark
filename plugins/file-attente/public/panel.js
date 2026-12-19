// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Panel de la File d'attente : la file en direct (glisser-déposer, appeler, monter, retirer), le groupe en cours,
// l'historique du live, puis les réglages.

const $ = (id) => document.getElementById(id);
const el = HarkForms.el;
let q = null;
let settings = {};

const act = (body) => Hark.api("action", body).then(show).catch((err) => alert(err.message));
const ago = (t) => {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? "à l'instant" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
};
function button(label, title, icon, onClick, extra = "") {
  const b = el("button", { type: "button", class: "btn" + (label ? "" : " icon") + extra, title, "data-icon": icon, text: label || null });
  b.addEventListener("click", onClick);
  return b;
}
function nameParts(x) {
  return [el("span", { class: "q-name", text: x.name + (x.sub && settings.showSubIcon !== false ? " ⭐" : "") }),
    ...(x.game ? [el("span", { class: "q-game", title: "Pseudo de jeu (toi seul le vois)", text: x.game })] : [])];
}

// --- Glisser-déposer ---------------------------------------------------------------------------------
let dragId = null;
function draggable(li, x, i) {
  li.draggable = true;
  li.addEventListener("dragstart", (e) => { dragId = x.id; li.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
  li.addEventListener("dragend", () => { dragId = null; li.classList.remove("dragging"); clearMarks(); });
  li.addEventListener("dragover", (e) => {
    if (!dragId || dragId === x.id) return;
    e.preventDefault();
    const after = e.offsetY > li.offsetHeight / 2;
    clearMarks();
    li.classList.add(after ? "drop-after" : "drop-before");
  });
  li.addEventListener("drop", (e) => {
    e.preventDefault();
    const from = q.list.findIndex((y) => y.id === dragId);
    let to = i + (e.offsetY > li.offsetHeight / 2 ? 1 : 0);
    if (from < to) to--;
    clearMarks();
    if (from >= 0 && to !== from) act({ action: "move", id: dragId, to });
  });
}
const clearMarks = () => document.querySelectorAll(".drop-before, .drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));

function show(data) {
  if (data) q = data;
  if (!q) return;
  $("state").textContent = q.open ? `File ouverte · ${q.list.length} en attente` : `File fermée · ${q.list.length} en attente`;
  $("state").classList.toggle("closed", !q.open);
  $("open").textContent = q.open ? "Fermer" : "Ouvrir";
  $("open").dataset.icon = q.open ? "ban" : "circle-check";

  const noShow = Number(settings.noShowMinutes) || 0;
  $("current").replaceChildren(...(q.current.length ? q.current.map((x) => el("li", { class: "q-row" }, [
    ...nameParts(x),
    noShow ? el("span", { class: "q-flag " + (x.seen ? "ok" : "wait"), text: x.seen ? "✓ présent" : "attend une réponse" }) : null,
    el("span", { class: "q-since", text: "appelé " + (x.calledAt ? "il y a " + ago(x.calledAt) : "") }),
    button("Terminé", "A fini de jouer", "check", () => act({ action: "finish", id: x.id })),
    button("", "Absent : remettre en fin de file", "undo-2", () => act({ action: "requeue", id: x.id })),
  ].filter(Boolean))) : [el("li", { class: "q-empty", text: "Personne ne joue en ce moment." })]));

  $("list").replaceChildren(...(q.list.length ? q.list.map((x, i) => {
    const li = el("li", { class: "q-row" }, [
      el("span", { class: "q-rank", text: i + 1 }),
      ...nameParts(x),
      el("span", { class: "q-since", title: "Inscrit depuis", text: ago(x.at) }),
      button("Appeler", "Appeler maintenant", "play", () => act({ action: "call", id: x.id })),
      button("", "Monter d'une place", "chevron-up", () => act({ action: "up", id: x.id })),
      button("", "Retirer de la file", "x", () => act({ action: "remove", id: x.id }), " danger"),
    ]);
    draggable(li, x, i);
    return li;
  }) : [el("li", { class: "q-empty", text: q.open ? "La file est vide." : "La file est vide et fermée." })]));

  $("history").replaceChildren(...(q.history.length
    ? q.history.map((h) => el("span", { title: "Dernière partie il y a " + ago(h.last), text: h.name + (h.count > 1 ? " ×" + h.count : "") }))
    : [el("span", { class: "q-empty", text: "Personne encore." })]));
}

$("next").addEventListener("click", () => act({ action: "next", count: Number($("count").value) || 1 }));
$("done").addEventListener("click", () => act({ action: "done" }));
$("open").addEventListener("click", () => act({ action: "open", open: !q?.open }));
$("clear").addEventListener("click", () => { if (confirm("Vider la file d'attente (et la partie en cours) ?")) act({ action: "clear" }); });
$("clear-history").addEventListener("click", () => { if (confirm("Effacer l'historique de ce live ?")) act({ action: "clearHistory" }); });
Hark.on("queue", show);
Hark.api("state").then(show).catch(() => {});
setInterval(() => show(), 30000); // « il y a 3 min »

const MSG = ["user", "place", "taille", "suivant", "commande", "ouverte", "joueurs", "left"];
HarkForms.mount({
  form: $("form"),
  status: $("status"),
  collapsible: true,
  previews: () => [$("frame")],
  onChange: (s) => {
    settings = s;
    if (document.activeElement !== $("count")) $("count").value = s.groupSize || 1;
    show();
  },
  schema: [
    { legend: "Général", open: true, fields: [
      { box: "Commandes", fields: [
        { key: "joinCommand", label: "S'inscrire", type: "text" },
        { key: "leaveCommand", label: "Se retirer", type: "text" },
        { key: "listCommand", label: "Voir sa place (et open / close / clear pour les modos)", type: "text" },
        { key: "nextCommand", label: "Appeler les suivants (modos)", type: "text" },
      ]},
      { box: "Partie", fields: [
        { key: "groupSize", label: "Joueurs par partie", type: "range", min: 1, max: 10, help: "Combien de viewers « Suivant » appelle à la fois (« !next 3 » en appelle 3)." },
        { key: "maxSize", label: "Places au maximum", type: "number", min: 1, max: 500 },
        { key: "subPriority", label: "Les abonnés passent avant les autres", type: "checkbox" },
        { key: "allowGameName", label: "Pseudo de jeu après la commande (« !join Pseudo#1234 »)", type: "checkbox", help: "Affiché ici seulement, jamais à l'écran ni dans le chat." },
      ]},
      { box: "Inscription", fields: [
        { key: "joinRule", label: "Qui peut s'inscrire", type: "select", options: [["tous", "Tout le monde"], ["followers", "Les followers"], ["abonnes", "Les abonnés"]] },
        { key: "followDays", label: "Follow depuis (jours)", type: "number", min: 0, max: 3650, help: "0 = dès le follow.", showIf: (s) => s.joinRule === "followers" },
        { key: "oncePerLive", label: "Une seule participation par live", type: "checkbox" },
        { key: "rejoinMinutes", label: "Délai avant de se réinscrire après avoir joué (min)", type: "number", min: 0, max: 600, help: "0 = tout de suite." },
      ]},
      { box: "Absents", fields: [
        { key: "noShowMinutes", label: "Un joueur appelé doit écrire dans le chat avant (min)", type: "number", min: 0, max: 60, help: "0 = pas de vérification. Sinon, il est passé et le suivant est appelé." },
        { key: "noShowAction", label: "Un absent est", type: "select", options: [["fin", "remis en fin de file"], ["retirer", "retiré de la file"]], showIf: (s) => Number(s.noShowMinutes) > 0 },
      ]},
    ]},
    { legend: "Messages", fields: [
      { box: "Appel", fields: [
        { key: "announceNext", label: "Annoncer les joueurs appelés", type: "checkbox" },
        { key: "nextText", label: "Message", type: "text", wide: true, vars: MSG, showIf: (s) => s.announceNext },
        { key: "emptyText", label: "File vide", type: "text", wide: true, vars: MSG },
        { key: "noShowText", label: "Absent", type: "text", wide: true, vars: [...MSG, "action"], showIf: (s) => Number(s.noShowMinutes) > 0 },
      ]},
      { box: "Inscription", fields: [
        { key: "confirmJoin", label: "Répondre à chaque inscription", type: "checkbox" },
        { key: "joinText", label: "Inscrit", type: "text", wide: true, vars: MSG, showIf: (s) => s.confirmJoin },
        { key: "closedText", label: "File fermée", type: "text", wide: true, vars: MSG },
        { key: "fullText", label: "File pleine", type: "text", wide: true, vars: MSG },
        { key: "ruleText", label: "Inscription refusée", type: "text", wide: true, vars: [...MSG, "raison"] },
      ]},
      { box: "Place et file", fields: [
        { key: "placeText", label: "Sa place", type: "text", wide: true, vars: MSG },
        { key: "sizeText", label: "Pas inscrit : taille de la file", type: "text", wide: true, vars: MSG },
        { key: "openText", label: "Ouverture", type: "text", wide: true, vars: MSG },
        { key: "closeText", label: "Fermeture", type: "text", wide: true, vars: MSG },
        { key: "clearText", label: "File vidée", type: "text", wide: true, vars: MSG },
      ]},
    ]},
    { legend: "Affichage", fields: [
      { box: "Contenu", fields: [
        { key: "title", label: "Titre", type: "text" },
        { key: "showCount", label: "Noms affichés", type: "range", min: 1, max: 30 },
        { key: "showCurrent", label: "Mettre en avant les joueurs en cours", type: "checkbox" },
        { key: "showSubIcon", label: "Étoile devant les abonnés", type: "checkbox" },
        { key: "showSince", label: "Temps d'attente à côté des noms", type: "checkbox" },
        { key: "anim", label: "Animation des noms", type: "select", options: [["glisse", "Glissé"], ["fondu", "Fondu"], ["aucune", "Aucune"]] },
      ]},
      { box: "Texte", fields: [
        { key: "fontFamily", label: "Police", type: "font" },
        { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
        { key: "textSize", label: "Taille du texte (px)", type: "range", min: 12, max: 60 },
        { key: "textColor", label: "Couleur du texte", type: "color", gradient: true },
      ]},
      { box: "Carte", fields: [
        { key: "accentColor", label: "Couleur d'accent", type: "color", gradient: true, help: "En dégradé : pastille des joueurs en cours ; les contours gardent la 1re couleur" },
        { key: "cardColor", label: "Couleur du fond", type: "color", gradient: true },
        { key: "cardOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100 },
      ]},
    ]},
    { legend: "CSS", fields: [
      { key: "customCss", label: "CSS personnalisé", type: "textarea", wide: true, help: "Classes : .box, .title, .now, .now .player, ol, li, li.sub, li .since, .more, .enter, .leave" },
    ]},
  ],
});
Hark.settings().then((r) => { settings = r.settings || {}; $("count").value = settings.groupSize || 1; show(); }).catch(() => {});
