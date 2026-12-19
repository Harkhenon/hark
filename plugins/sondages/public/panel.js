// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Sondages » : lancer (chat, Twitch, prédiction), suivre en direct, sondages préparés, résultats, réglages.
const { el } = HarkForms;
const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const setStatus = (t, cls = "") => { statusEl.textContent = t; statusEl.className = "hark-status " + cls; };
const nf = new Intl.NumberFormat("fr-FR");
const plural = (n, word) => `${nf.format(n)} ${word}${n > 1 ? "s" : ""}`;

HarkForms.mount({
  form: $("form"),
  status: statusEl,
  collapsible: true,
  previews: () => [$("frame")],
  schema: [
    { legend: "Chat", open: true, fields: [
      { key: "voteCommand", label: "Commande de vote", type: "text" },
      { key: "pollCommand", label: "Commande des modos pour lancer un sondage", type: "text" },
      { key: "announce", label: "Annoncer le sondage dans le chat", type: "checkbox", help: "Sondages du chat seulement : Twitch annonce déjà les siens" },
      { key: "announceResults", label: "Donner le résultat dans le chat", type: "checkbox" },
      { key: "subWeight", label: "Le vote d'un abonné compte pour", type: "range", min: 1, max: 10, help: "1 : un viewer = une voix. 2 : les abonnés comptent double. Sondages du chat seulement." },
      { key: "showAfter", label: "Laisser les résultats à l'écran (s)", type: "range", min: 0, max: 120 },
    ]},
    { legend: "À l'écran", fields: [
      { key: "layout", label: "Disposition", type: "select", options: [["vertical", "Liste : une barre par choix"], ["cartes", "Cartes côte à côte"]] },
      { key: "cardAnim", label: "Arrivée du sondage", type: "select", options: [["glisse", "Glissement vers le haut"], ["cote", "Glissement de côté"], ["zoom", "Zoom"], ["fondu", "Fondu"], ["aucune", "Aucune"]] },
      { key: "barAnim", label: "Barres", type: "select", options: [["fluide", "Fluides"], ["rebond", "Avec rebond"], ["reflet", "Reflet qui passe"], ["aucune", "Sans animation"]] },
      { key: "winnerFx", label: "Gagnant", type: "select", options: [["lumiere", "Halo lumineux"], ["grossit", "Grossit"], ["confettis", "Confettis"], ["aucun", "Couleur seulement"]] },
      { key: "timerBar", label: "Temps restant en barre", type: "checkbox" },
      { key: "showVotes", label: "Nombre de votes à côté du pourcentage", type: "checkbox" },
      { key: "showPredictions", label: "Afficher les prédictions", type: "checkbox" },
    ]},
    { legend: "Style", fields: [
      { key: "fontFamily", label: "Police", type: "font" },
      { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
      { key: "textSize", label: "Taille du texte (px)", type: "range", min: 12, max: 60 },
      { key: "accentColor", label: "Couleur des barres", type: "color", gradient: true, help: "En dégradé : barres des réponses ; les contours gardent la 1re couleur" },
      { key: "winnerColor", label: "Couleur du gagnant", type: "color", gradient: true },
      { key: "cardColor", label: "Couleur du fond", type: "color", gradient: true },
      { key: "cardOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100 },
      { key: "textColor", label: "Couleur du texte", type: "color", gradient: true },
      { key: "customCss", label: "CSS personnalisé", type: "textarea", wide: true, help: "Classes : .poll (.prediction, .won), .q, .meta, .opts, .opt, .opt.win, .bar, .row, .label, .pct, .time" },
    ]},
  ],
});

async function call(route, body, done) {
  try { showState(await Hark.api(route, body || {})); if (done) setStatus("✓ " + done, "ok"); return true; }
  catch (err) { setStatus(err.message, "err"); return false; }
}
function button(text, title, fn, cls = "btn small") {
  const b = el("button", { type: "button", class: cls, title, text });
  b.addEventListener("click", fn);
  return b;
}

// --- Nouveau sondage ------------------------------------------------------------------------------------
const KINDS = {
  chat: { name: "Chat", title: 150, option: 60, max: 6, min: 0, time: 3600, seconds: "Durée (s, 0 = jusqu'à « Arrêter »)", help: "Les viewers votent en écrivant dans le chat. Pour toutes les chaînes." },
  twitch: { name: "Twitch", title: 60, option: 25, max: 5, min: 15, time: 1800, seconds: "Durée (s, de 15 à 1800)", help: "Un vrai sondage Twitch : les viewers cliquent dans le chat de Twitch, l'overlay de Hark! suit les votes. Chaînes affiliées ou partenaires." },
  prediction: { name: "Prédiction", title: 45, option: 25, max: 10, min: 30, time: 1800, seconds: "Temps pour miser (s, de 30 à 1800)", help: "Les viewers misent leurs points de chaîne. Tu choisis ensuite le gagnant ici ou sur l'accueil. Chaînes affiliées ou partenaires." },
};
let kind = "chat", editing = null, state = { can: {}, prepared: [] };
for (let i = 0; i < 10; i++) $("opts").append(el("input", { type: "text", placeholder: "Choix " + (i + 1) + (i < 2 ? "" : " (facultatif)"), "aria-label": "Choix " + (i + 1) }));
const optInputs = () => [...$("opts").querySelectorAll("input")];

function setKind(k) {
  kind = KINDS[k] ? k : "chat";
  const d = KINDS[kind];
  $("kinds").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.kind === kind));
  $("kind-help").textContent = d.help;
  $("question").maxLength = d.title;
  optInputs().forEach((x, i) => { x.hidden = i >= d.max; x.maxLength = d.option; });
  $("seconds-label").textContent = d.seconds;
  $("seconds").min = d.min; $("seconds").max = d.time;
  $("points-box").hidden = kind !== "twitch";
  showCan();
}
function showCan() {
  const missing = (kind === "twitch" && !state.can.polls) || (kind === "prediction" && !state.can.predictions);
  $("kind-warn").hidden = !missing;
  $("kind-warn").textContent = "⚠️ Reconnecte ton compte Twitch (accueil de Hark!) : une autorisation a été ajoutée pour lancer " + (kind === "twitch" ? "un sondage." : "une prédiction.");
}
$("kinds").addEventListener("click", (ev) => { const b = ev.target.closest("[data-kind]"); if (b) setKind(b.dataset.kind); });
const entry = () => ({
  kind, question: $("question").value, options: optInputs().filter((x) => !x.hidden).map((x) => x.value).filter((x) => x.trim()),
  seconds: Number($("seconds").value) || 0, points: kind === "twitch" ? Number($("points").value) || 0 : 0,
});
function fillEntry(x) {
  setKind(x?.kind || kind);
  $("question").value = x?.question || "";
  optInputs().forEach((n, i) => { n.value = x?.options?.[i] || ""; });
  if (x) { $("seconds").value = x.seconds; $("points").value = x.points || 0; $("home").checked = !!x.home; }
}
function edit(x) {
  editing = x ? x.id : null;
  fillEntry(x);
  $("cancel-edit").hidden = !x;
  $("save").textContent = x ? "Enregistrer les changements" : "Garder pour plus tard";
}
// Un sondage ou une prédiction de Twitch se lance pour de vrai sur la chaîne : on demande avant.
const sure = (x) => x.kind === "chat" || confirm(`Lancer ${x.kind === "twitch" ? "ce sondage" : "cette prédiction"} sur ta chaîne Twitch ?\n\n${x.question}\n${x.options.join(" · ")}`);
$("start").addEventListener("click", () => { const x = entry(); if (x.question.trim() && x.options.length > 1 && !sure(x)) return; call("start", x, "Lancé"); });
$("save").addEventListener("click", async () => {
  if (await call("prepared/save", { ...entry(), id: editing, home: $("home").checked }, "Enregistré dans « Sondages préparés »")) edit(null);
});
$("cancel-edit").addEventListener("click", () => edit(null));

// --- En direct ------------------------------------------------------------------------------------------------
const left = (p) => { const s = Math.max(0, Math.ceil((p.endsAt - Date.now()) / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
function bars(p, extra) {
  return p.options.map((o, i) => {
    const pct = p.total ? Math.round((100 * p.counts[i]) / p.total) : 0;
    const bar = el("i");
    bar.style.width = pct + "%";
    return el("div", { class: "sd-bar" + (p.winners.includes(i) ? " win" : "") }, [bar, el("span", { class: "grow", text: o }), el("span", { text: `${pct} % (${nf.format(p.counts[i])})` }), extra ? extra(o, i) : ""]);
  });
}
function livePoll(p) {
  const what = p.kind === "twitch" ? "Sondage Twitch" : "Sondage du chat";
  const actions = p.ended
    ? [button("Relancer", "Relancer ce sondage", () => { if (sure(p)) call("again", {}, "Relancé"); }, "btn"), button("Effacer de l'écran", "", () => call("clear"), "btn")]
    : [button("■ Arrêter et donner le résultat", "", () => call("stop"), "btn"),
      p.kind === "chat" && p.endsAt ? button("+1 min", "Prolonger d'une minute", () => call("extend"), "btn") : "",
      p.kind === "chat" ? button("Effacer de l'écran", "Arrêter sans donner le résultat", () => call("clear"), "btn") : ""];
  return el("div", { class: "sd-live" }, [
    el("p", { class: "help" }, [`${what} · ${p.ended ? "terminé" : "en cours"} · ${plural(p.total, "vote")}`, !p.ended && p.endsAt ? el("span", {}, [" · ", clock(p)]) : ""]),
    el("b", { text: p.question }), ...bars(p), el("div", { class: "sd-line" }, actions),
  ]);
}
function livePrediction(p) {
  const done = p.ended ? (p.winners.length ? "terminée" : "annulée, points rendus") : p.locked ? "mises fermées : choisis le gagnant" : "mises ouvertes";
  const win = p.ended ? null : (o, i) => button("Gagnant", "Donner les points à ceux qui ont misé sur « " + o + " »", () => {
    if (confirm(`« ${o} » gagne ?\n\nTwitch distribue les points tout de suite : c'est définitif.`)) call("prediction/resolve", { id: p.id, winner: i }, "Gagnant : " + o);
  });
  return el("div", { class: "sd-live" }, [
    el("p", { class: "help" }, [`Prédiction · ${done} · ${plural(p.voters, "participant")}, ${plural(p.total, "point")}`, !p.locked ? el("span", {}, [" · ", clock(p)]) : ""]),
    el("b", { text: p.question }), ...bars(p, win),
    p.ended ? "" : el("div", { class: "sd-line" }, [
      p.locked ? "" : button("Verrouiller les mises", "", () => call("prediction/lock", { id: p.id }), "btn"),
      button("Annuler et rendre les points", "", () => { if (confirm("Annuler la prédiction ? Tous les points sont rendus.")) call("prediction/cancel", { id: p.id }, "Prédiction annulée"); }, "btn"),
    ]),
  ]);
}
function clock(p) { const c = el("span", { text: left(p) }); c.dataset.ends = p.endsAt; return c; }
setInterval(() => document.querySelectorAll("#live [data-ends]").forEach((c) => { c.textContent = left({ endsAt: Number(c.dataset.ends) }); }), 500);

function showState(s) {
  state = { ...state, ...s };
  const out = [];
  if (state.prediction) out.push(livePrediction(state.prediction));
  if (state.poll) out.push(livePoll(state.poll));
  $("live").replaceChildren(...(out.length ? out : [el("div", { class: "sd-live" }, [el("p", { class: "help", text: "Aucun sondage pour l'instant." })])]));
  if (s.can) showCan();
  if (s.prepared) showPrepared();
}
Hark.on("poll", showState);
Hark.on("state", showState);

// --- Sondages préparés --------------------------------------------------------------------------------------------
const duration = (s) => (!s ? "sans durée" : s % 60 ? `${s} s` : `${s / 60} min`);
function showPrepared() {
  $("prepared").replaceChildren(...(state.prepared.length ? state.prepared.map((x) => {
    const home = el("input", { type: "checkbox" });
    home.checked = !!x.home;
    home.addEventListener("change", () => call("prepared/save", { ...x, home: home.checked }));
    return el("div", { class: "sd-row" }, [
      el("div", { class: "grow" }, [el("b", { text: x.question }), el("span", { class: "muted", text: `${KINDS[x.kind].name} · ${duration(x.seconds)} · ${x.options.join(", ")}` })]),
      el("label", { title: "Bouton sur l'accueil de Hark!" }, [home, " Accueil"]),
      button("Modifier", "", () => { edit(x); goTo("Nouveau sondage"); }),
      button("Supprimer", "", () => { if (confirm(`Supprimer « ${x.question} » ?`)) { if (editing === x.id) edit(null); call("prepared/delete", { id: x.id }, "Supprimé"); } }),
      button("Lancer", "", () => { if (sure(x)) call("prepared/launch", { id: x.id }, "Lancé"); }, "btn small primary"),
    ]);
  }) : [el("p", { class: "help", text: "Aucun pour l'instant : remplis « Nouveau sondage », puis « Garder pour plus tard »." })]));
}
const goTo = (title) => [...document.querySelectorAll(".hark-sections button")].find((b) => b.textContent === title)?.click();

// --- Résultats -------------------------------------------------------------------------------------------------------
function showHistory(list) {
  $("history-clear").hidden = !list.length;
  $("history").replaceChildren(...(list.length ? list.map((h) => {
    const winner = h.canceled ? "annulée, points rendus" : h.winners.length ? "🏆 " + h.winners.map((i) => h.options[i]).join(" / ") : "aucun vote";
    const detail = h.options.map((o, i) => `${o} ${h.total ? Math.round((100 * h.counts[i]) / h.total) : 0} %`).join(" · ");
    return el("div", { class: "sd-row" }, [
      el("div", { class: "grow" }, [el("b", { text: h.question }), el("span", { class: "muted", text: `${KINDS[h.kind]?.name || "Chat"} · ${h.kind === "prediction" ? plural(h.voters || 0, "participant") : plural(h.total, "vote")} · ${detail}` })]),
      el("span", { text: winner }), el("span", { class: "muted", text: new Date(h.endedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) }),
    ]);
  }) : [el("p", { class: "help", text: "Aucun sondage terminé pour l'instant." })]));
}
$("history-clear").addEventListener("click", () => { if (confirm("Effacer tous les résultats ?")) call("history/clear", {}, "Résultats effacés"); });
Hark.on("history", showHistory);

// --- Aperçu -----------------------------------------------------------------------------------------------------------
$("preview-tabs").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-src]");
  if (!b) return;
  $("preview-tabs").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  $("frame").src = b.dataset.src;
});

setKind("chat");
Hark.api("state").then(showState).catch((err) => setStatus(err.message, "err"));
Hark.api("history").then(showHistory).catch(() => {});
