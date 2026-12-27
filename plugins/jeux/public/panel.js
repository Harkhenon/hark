// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Jeux des viewers » : lancer, tirage au sort, roues, jetons, dernières parties, réglages.
const { el } = HarkForms;
const $ = (id) => document.getElementById(id);
const setStatus = (t, cls = "") => { $("status").textContent = t; $("status").className = "hark-status " + cls; };
const nf = new Intl.NumberFormat("fr-FR");
const plural = (n, word) => `${nf.format(n)} ${word}${n > 1 ? "s" : ""}`;

// --- Réglages ---------------------------------------------------------------------------------------------
const game = (key, legend, ...fields) => ({ legend, fields: [{ key: key + "On", label: "Activer dans le chat", type: "checkbox" }, ...fields.map((f) => ({ showIf: (s) => s[key + "On"], ...f }))] });
const msg = (key, label, vars, extra = {}) => ({ key, label, type: "textarea", wide: true, vars, help: "Variables : " + vars.map((v) => `{${v}}`).join(", ") + ". Vide = pas de message", ...extra });
const cmd = (key, label = "Commande") => ({ key, label, type: "text" });
const tokens = (s) => s.tokens !== false;
HarkForms.mount({
  form: $("form"),
  status: $("status"),
  collapsible: true,
  previews: () => [$("frame")],
  schema: [
    { legend: "Règles", open: true, fields: [
      { key: "userCooldown", label: "Attente entre deux parties du même jeu, par viewer (s)", type: "range", min: 0, max: 600, help: "Dés, pièce, machine à sous et duel. La roue a la sienne" },
      { key: "roundWho", label: "Qui ouvre les jeux à plusieurs", type: "select", options: [["everyone", "Tout le monde"], ["mods", "Modérateurs seulement"]], help: "Roulette, course et dernier survivant. Tout le monde peut ensuite y jouer" },
      { key: "joinSeconds", label: "Temps pour s'inscrire (s)", type: "range", min: 10, max: 300 },
      { key: "roundCooldown", label: "Attente entre deux jeux à plusieurs (s)", type: "range", min: 0, max: 1800, help: "Les modérateurs et les boutons du panel n'attendent pas" },
      { key: "sayRefusals", label: "Expliquer les refus dans le chat", type: "checkbox", help: "« Encore 12 s », « pas assez de jetons »… Un message toutes les 10 secondes au plus" },
      { key: "excludedInfo", type: "info", help: "Bots ignorés : la liste est maintenant commune à tous les outils, dans Paramètres › Connexions › Bots et pseudos exclus." },
    ] },
    { legend: "Jetons", fields: [
      { key: "tokens", label: "Jouer avec des jetons", type: "checkbox", help: "Sans jetons, tous les jeux restent, pour le plaisir" },
      { key: "startTokens", label: "Jetons au départ", type: "number", min: 0, max: 1000000, showIf: tokens },
      { key: "chatTokens", label: "Gagnés en parlant dans le chat", type: "number", min: 0, max: 1000, showIf: tokens, help: "Au plus une fois toutes les 5 minutes" },
      { key: "minBet", label: "Mise minimale", type: "number", min: 1, max: 1000000, showIf: tokens, help: "Aussi la mise quand le viewer n'écrit pas de montant" },
      { key: "maxBet", label: "Mise maximale", type: "number", min: 1, max: 1000000, showIf: tokens },
      { key: "entryCost", label: "Inscription à la course et au dernier survivant", type: "number", min: 0, max: 1000000, showIf: tokens, help: "Le gagnant emporte tout" },
      { ...cmd("tokensCommand", "Commande : ses jetons"), showIf: tokens },
      { ...cmd("topCommand", "Commande : classement"), showIf: tokens },
      msg("msgTokens", "Réponse à la commande", ["user", "solde", "gagnees"], { showIf: tokens }),
    ] },
    game("wheel", "Roue de la fortune", cmd("wheelCommand"),
      { key: "wheelWho", label: "Qui peut la tourner", type: "select", options: [["everyone", "Tout le monde"], ["subs", "Abonnés"], ["mods", "Modérateurs"]] },
      { key: "wheelCooldown", label: "Attente par viewer (s)", type: "number", min: 0, max: 86400 },
      msg("msgWheel", "Résultat", ["user", "resultat", "gain", "roue"])),
    game("dice", "Dés", { ...cmd("diceCommand"), help: "Seule : un dé. Ou « 2d6 », « d20 »… jusqu'à 5 dés de 100 faces" }, msg("msgDice", "Résultat", ["user", "des", "resultat", "total", "max"])),
    game("duel", "Duel", { ...cmd("duelCommand"), help: "« !duel @pseudo 50 » : deux dés chacun, le plus fort emporte la mise" }, cmd("acceptCommand", "Accepter"), cmd("refuseCommand", "Refuser"),
      msg("msgChallenge", "Défi", ["user", "cible", "mise", "oui", "non"]), msg("msgDuel", "Résultat", ["user", "perdant", "resultat", "mise", "gain"])),
    game("coin", "Pile ou face", cmd("headsCommand", "Parier sur pile"), cmd("tailsCommand", "Parier sur face"), msg("msgCoin", "Résultat", ["user", "resultat", "choix", "gagne", "mise", "gain"])),
    game("slot", "Machine à sous", { ...cmd("slotCommand"), help: "Deux symboles pareils rendent la mise, trois la multiplient par 8 à 45. Sur la durée, elle rend environ 95 % des mises" }, msg("msgSlot", "Résultat", ["user", "resultat", "gagne", "mise", "gain"])),
    game("roulette", "Roulette", cmd("rouletteCommand", "Ouvrir"), { ...cmd("betCommand", "Parier"), help: "« !miser rouge 20 », noir, pair, impair, 1-18, 19-36, ou un numéro de 0 à 36 (× 36)" }, msg("msgRoulette", "Résultat", ["resultat", "gagnants", "nombre", "joueurs"])),
    game("course", "Course d'animaux", { ...cmd("courseCommand", "Ouvrir ou rejoindre"), help: "12 animaux au plus. Seul en piste, le viewer court contre des robots" }, msg("msgRace", "Résultat", ["user", "gain", "joueurs"])),
    game("survie", "Dernier survivant", { ...cmd("survieCommand", "Ouvrir ou rejoindre"), help: "30 joueurs au plus, éliminés un par un par des malheurs idiots" }, msg("msgSurvival", "Résultat", ["user", "gain", "joueurs"])),
    { legend: "Autres messages", fields: [
      msg("msgOpen", "Un jeu à plusieurs s'ouvre", ["jeu", "commande", "secondes", "mise"]),
      { ...cmd("giftCommand", "Commande du tirage au sort") },
      msg("msgGiftOpen", "Tirage au sort ouvert", ["lot", "commande", "qui", "minutes"]),
      msg("msgGift", "Tirage au sort : gagnant", ["user", "lot", "participants"]),
    ] },
    { legend: "À l'écran", fields: [
      { key: "position", label: "Place dans la source", type: "select", options: [["centre", "Au centre"], ["haut", "En haut"], ["bas", "En bas"]] },
      { key: "holdSeconds", label: "Laisser le résultat (s)", type: "range", min: 2, max: 30 },
      { key: "showLobby", label: "Montrer les inscriptions ouvertes", type: "checkbox" },
      { key: "confetti", label: "Confettis quand quelqu'un gagne", type: "checkbox" },
      { key: "sounds", label: "Sons", type: "checkbox" },
      { key: "volume", label: "Volume (%)", type: "range", min: 0, max: 100, showIf: (s) => s.sounds },
    ] },
    { legend: "Style", fields: [
      { key: "fontFamily", label: "Police", type: "font" },
      { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
      { key: "textSize", label: "Taille (px)", type: "range", min: 12, max: 60, help: "Tout grandit avec le texte ; l'ensemble reste toujours entier dans la source" },
      { key: "accentColor", label: "Couleur principale", type: "color" },
      { key: "winColor", label: "Couleur des gagnants", type: "color" },
      { key: "cardColor", label: "Couleur du fond", type: "color", gradient: true },
      { key: "cardOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100 },
      { key: "textColor", label: "Couleur du texte", type: "color" },
      { key: "customCss", label: "CSS personnalisé", type: "textarea", wide: true, help: "Classes : .box (#game, #lobby, #gift), .head, .who, .body, .result, .done, .good, .wait, .cmd" },
    ] },
  ],
});

async function call(route, body, done) {
  try { showState(await Hark.api(route, body || {})); if (done) setStatus("✓ " + done, "ok"); return true; }
  catch (err) { setStatus(err.message, "err"); return false; }
}
function button(text, icon, fn, cls = "btn small", title = "") {
  const b = el("button", { type: "button", class: cls, title, text });
  if (icon) b.dataset.icon = icon;
  b.addEventListener("click", fn);
  return b;
}
const act = (action, done) => () => call("action", { action }, done);

// --- Lancer ------------------------------------------------------------------------------------------------------
const GAMES = [
  ["roue", "🎡 Roue de la fortune", "La roue choisie dans « Roues »"], ["des", "🎲 Dés", "Deux dés à 6 faces"],
  ["roulette", "🎯 Roulette", "Ouvre les paris"], ["course", "🏁 Course d'animaux", "Ouvre les inscriptions"], ["survie", "💀 Dernier survivant", "Ouvre les inscriptions"],
];
$("games").replaceChildren(...GAMES.map(([id, name, help]) => el("div", { class: "jx-game" }, [el("div", {}, [el("b", { text: name }), el("div", { class: "muted", text: help })]), button("Lancer", "play", () => call("launch", { game: id }, "C'est parti !"), "btn primary")])));

// --- En direct ---------------------------------------------------------------------------------------------------------
let state = { wheels: { list: [] }, history: [], top: [] };
const left = (at) => { const s = Math.max(0, Math.ceil((at - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const clock = (at) => { const c = el("span", { text: left(at) }); c.dataset.ends = at; return c; };
setInterval(() => document.querySelectorAll("[data-ends]").forEach((c) => { c.textContent = left(Number(c.dataset.ends)); }), 500);
function showLive() {
  const l = state.lobby, out = [];
  out.push(el("div", { class: "jx-line" }, [el("b", { text: state.open ? "Jeux ouverts aux viewers" : "Jeux fermés aux viewers" }),
    state.open ? button("Fermer", "pause", act("close"), "btn small", "Les commandes du chat ne répondent plus (sauf pour les modos)") : button("Ouvrir", "play", act("open"), "btn small primary")]));
  if (state.playing) out.push(el("div", { class: "jx-line" }, [el("span", { text: "À l'écran : " + state.playing.name + (state.waiting ? ` · ${state.waiting} en attente` : "") }), button("Passer", "x", act("skip"), "btn small", "Le résultat compte quand même")]));
  if (l) {
    out.push(el("p", {}, [`${l.icon} ${l.name} : ${plural(l.count, l.game === "roulette" ? "pari" : "joueur")}, départ dans `, clock(l.endsAt)]),
      el("p", { class: "muted", text: l.players.map((p) => p.name + (p.choice ? ` (${p.choice}${p.bet ? ", " + p.bet : ""})` : "")).join(", ") || `En attente de ${l.command} dans le chat` }),
      el("div", { class: "jx-line" }, [button("Lancer maintenant", "play", act("start"), "btn small primary"), button("Annuler", "undo-2", act("cancel"), "btn small", "Les mises sont rendues")]));
  }
  if (!state.playing && !l) out.push(el("p", { class: "muted", text: "Personne ne joue pour l'instant." }));
  $("live").replaceChildren(...out);
}

// --- Tirage au sort -----------------------------------------------------------------------------------------------------------
$("gift-open").addEventListener("click", async () => {
  if (await call("gift", { title: $("gift-title").value, who: $("gift-who").value, subWeight: $("gift-weight").value, minutes: $("gift-minutes").value, auto: $("gift-auto").checked }, "Tirage ouvert")) $("gift-title").value = "";
});
function showGift() {
  const g = state.gift;
  $("gift-new").hidden = !!g;
  $("gift-live").hidden = !g;
  if (!g) return;
  $("gift-live").replaceChildren(
    el("p", {}, [el("b", { text: "🎁 " + g.title })]),
    el("p", { class: "jx-help" }, [`${plural(g.count, "participant")} · ${g.open ? "inscriptions ouvertes (" + g.command + ")" : "inscriptions fermées"}`, g.open && g.endsAt ? el("span", {}, [" · fin dans ", clock(g.endsAt)]) : ""]),
    ...g.winners.map((w) => el("div", { class: "jx-row" }, [el("b", { class: "grow", text: "🎉 " + w.name }), el("span", { class: "muted", text: w.seen ? "✓ a écrit dans le chat" : "pas encore répondu, tiré à " + new Date(w.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) })])),
    el("div", { class: "jx-line", style: "margin-top:12px" }, [
      button(g.winners.length ? "Tirer un autre gagnant" : "Tirer un gagnant", "party-popper", act("draw", "Tirage lancé"), "btn primary"),
      g.open ? button("Fermer les inscriptions", "pause", act("gift-close"), "btn") : "",
      button("Terminer", "check", () => { if (confirm("Terminer ce tirage ? La liste des participants est effacée.")) call("action", { action: "gift-end" }); }, "btn"),
    ]));
}

// --- Roues ----------------------------------------------------------------------------------------------------------------------
function showWheels() {
  $("wheels").replaceChildren(...state.wheels.list.map((w) => {
    const on = w.id === state.wheels.active;
    return el("div", { class: "jx-row" }, [
      el("div", { class: "grow" }, [el("b", { text: w.name + (on ? " ✓" : "") }), el("div", { class: "muted", text: w.segments.map((s) => s.label).join(" · ") })]),
      on ? "" : button("Choisir", "check", () => call("wheel/use", { id: w.id }, "Roue choisie")),
      button("Tourner", "play", () => call("launch", { game: "roue", wheel: w.id }, "La roue tourne"), "btn small", "Pour de vrai, à l'écran et dans le chat"),
      button("Modifier", "pencil", () => editWheel(w)),
      button("Supprimer", "trash", () => { if (confirm(`Supprimer la roue « ${w.name} » ?`)) call("wheel/delete", { id: w.id }, "Roue supprimée"); }),
    ]);
  }), el("p", {}, [button("Nouvelle roue", "plus", () => editWheel({ name: "", segments: [{ label: "", weight: 1, tokens: 0 }, { label: "", weight: 1, tokens: 0 }, { label: "", weight: 1, tokens: 0 }] }), "btn")]));
}
function editWheel(w) {
  const name = el("input", { type: "text", maxlength: 40, placeholder: "Nom de la roue", "aria-label": "Nom de la roue", value: w.name }), rows = el("div");
  const read = () => [...rows.children].map((r) => { const [a, b, c] = r.querySelectorAll("input"); return { label: a.value, weight: Math.max(1, Number(b.value) || 1), tokens: Number(c.value) || 0 }; });
  const chances = () => { const all = read(), total = all.reduce((s, x) => s + x.weight, 0); [...rows.children].forEach((r, i) => { r.querySelector(".pct").textContent = Math.round((100 * all[i].weight) / total) + " %"; }); };
  const add = (s) => {
    const row = el("div", { class: "jx-seg" }, [
      el("input", { type: "text", maxlength: 60, placeholder: "Texte de la case", "aria-label": "Texte de la case", value: s.label }), el("input", { type: "number", min: 1, max: 1000, value: s.weight, "aria-label": "Chances" }),
      el("input", { type: "number", value: s.tokens, "aria-label": "Jetons", title: "Donnés au viewer ; négatif = retirés" }), el("span", { class: "pct" }), button("", "x", () => { row.remove(); chances(); }, "btn small", "Retirer cette case"),
    ]);
    rows.append(row);
  };
  w.segments.forEach(add);
  rows.addEventListener("input", chances);
  chances();
  const box = $("wheel-edit");
  box.hidden = false;
  box.replaceChildren(el("div", { class: "jx-line" }, [name]), el("div", { class: "jx-seg titles" }, [el("span", { text: "Case" }), el("span", { text: "Chances" }), el("span", { text: "Jetons" }), el("span"), el("span")]), rows,
    el("div", { class: "jx-line" }, [
      button("Ajouter une case", "plus", () => { if (rows.children.length < 24) { add({ label: "", weight: 1, tokens: 0 }); chances(); } }, "btn"),
      button("Enregistrer", "save", async () => { if (await call("wheel/save", { id: w.id, name: name.value, segments: read() }, "Roue enregistrée")) box.hidden = true; }, "btn primary"),
      button("Annuler", "", () => { box.hidden = true; }, "btn"),
    ]));
  name.focus();
}

// --- Jetons et dernières parties ------------------------------------------------------------------------------------------------------
function showTop() {
  $("tokens-reset").hidden = !state.top.length;
  if ($("top").contains(document.activeElement)) return; // en train de corriger un nombre
  $("top").replaceChildren(...(state.top.length ? state.top.map((x, i) => {
    const n = el("input", { type: "number", min: 0, value: x.tokens, "aria-label": "Jetons de " + x.name });
    n.addEventListener("change", () => { n.blur(); call("tokens/set", { id: x.id, tokens: n.value }, "Jetons de " + x.name + " changés"); });
    return el("div", { class: "jx-row" }, [el("span", { text: ["🥇", "🥈", "🥉"][i] || i + 1 + "." }), el("b", { class: "grow", text: x.name }), el("span", { class: "muted", text: plural(x.wins, "victoire") }), n]);
  }) : [el("p", { class: "jx-help", text: "Personne pour l'instant : les viewers apparaissent dès qu'ils parlent dans le chat." })]));
  if (state.players > state.top.length) $("top").append(el("p", { class: "jx-help", text: `Les 50 premiers sur ${nf.format(state.players)}.` }));
}
$("tokens-reset").addEventListener("click", () => { if (confirm("Effacer les jetons et les victoires de tout le monde ?")) call("tokens/reset", {}, "Jetons remis à zéro"); });
function showHistory() {
  $("history").replaceChildren(...(state.history.length ? state.history.map((h) => el("div", { class: "jx-row" }, [el("span", { class: "grow", text: h.text }), el("span", { class: "muted", text: new Date(h.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) })]))
    : [el("p", { class: "jx-help", text: "Aucune partie pour l'instant." })]));
}

function showState(s) {
  state = { ...state, ...s };
  showLive();
  showGift();
  if (s.wheels) showWheels();
  if (s.top) showTop();
  if (s.history) showHistory();
}
const load = () => Hark.api("state").then(showState).catch((err) => setStatus(err.message, "err"));
let reload = null;
Hark.on("state", (s) => { showState(s); clearTimeout(reload); reload = setTimeout(load, 1000); }); // jetons et parties : relus peu après
load();

// --- Aperçu -----------------------------------------------------------------------------------------------------------------------------
const DEMOS = [["roue", "🎡 Roue"], ["tirage", "🎁 Tirage"], ["des", "🎲 Dés"], ["duel", "⚔️ Duel"], ["piece", "🪙 Pièce"], ["slot", "🎰 Machine"], ["roulette", "🎯 Roulette"], ["course", "🏁 Course"], ["survie", "💀 Survivant"], ["inscriptions", "📝 Inscriptions"]];
$("demos").replaceChildren(...DEMOS.map(([id, name], i) => {
  const b = button(name, "", () => {
    $("demos").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    $("frame").contentWindow.postMessage({ type: "demo", game: id }, location.origin);
  }, "btn small" + (i ? "" : " on"));
  return b;
}));
