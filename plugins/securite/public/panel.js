// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Sécurité du chat » : état et boutons, journal, listes, infos privées, réglages.
const { el } = HarkForms;
const $ = (id) => document.getElementById(id);
const setStatus = (t, cls = "") => { $("status").textContent = t; $("status").className = "hark-status " + cls; };
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

// --- Réglages ---------------------------------------------------------------------------------------------
const ACTIONS = [["off", "Ne rien faire"], ["alert", "Me prévenir"], ["delete", "Effacer"], ["warn", "Effacer et avertir (Twitch)"], ["timeout", "Exclure un moment"], ["ban", "Bannir"]];
const filter = (key, label, help) => ({ key: key + "Action", label, type: "select", options: ACTIONS, help });
const when = (key) => (s) => s[key] !== "off";
HarkForms.mount({
  form: $("form"),
  status: $("status"),
  collapsible: true,
  schema: [
    { legend: "Fin du live", open: true, fields: [
      { key: "closeMode", label: "Quand le live s'arrête", type: "select", wide: true, options: [["none", "Laisser le chat comme il est"], ["follow", "Chat réservé aux followers"], ["subs", "Chat réservé aux abonnés"], ["emotes", "Emotes seulement"]], help: "Les VIP et les modérateurs peuvent toujours écrire. Le mode abonnés demande une chaîne affiliée ou partenaire" },
      { key: "closeFollowMinutes", label: "Suivre depuis au moins (min)", type: "number", min: 0, max: 129600, showIf: (s) => s.closeMode === "follow", help: "0 = tous les followers. 1 440 = un jour" },
      { key: "closeDelay", label: "Attendre avant de fermer (s)", type: "range", min: 0, max: 600, step: 10, showIf: when("closeMode"), help: "Une petite coupure de connexion ne ferme pas le chat" },
      { key: "openRestore", label: "Remettre le chat comme avant au live suivant", type: "checkbox", showIf: when("closeMode") },
      { key: "msgClosed", label: "Message dans le chat", type: "textarea", wide: true, showIf: when("closeMode"), help: "Vide = pas de message" },
    ] },
    { legend: "Propos interdits", open: true, fields: [
      { key: "trial", label: "Mode essai : signaler sans toucher au chat", type: "checkbox", wide: true, help: "Ne concerne que les filtres et la forteresse automatique. La fin du live et tes boutons agissent toujours" },
      filter("words", "Mes mots interdits", "À écrire dans « Mes listes »"),
      filter("hate", "Propos haineux", "Racisme, antisémitisme, homophobie, transphobie… (liste fournie)"),
      filter("threat", "Menaces", "Menaces et appels au suicide (liste fournie)"),
      filter("insult", "Insultes", "Liste fournie. Entre habitués ça peut être un jeu : à toi de voir"),
      filter("private", "Mes infos privées", "À écrire dans « Infos privées »"),
      filter("contact", "Coordonnées", "Numéros de téléphone, e-mails, adresses IP : les tiennes ou celles d'un autre"),
    ] },
    { legend: "Liens et arnaques", fields: [
      filter("link", "Liens", "Sauf les sites permis (« Mes listes »)"),
      { key: "permitCommand", label: "Commande : permettre un lien", type: "text", showIf: when("linkAction"), help: "« !permettre @pseudo », pour les modérateurs : une minute" },
      filter("scam", "Arnaques", "Vente de vues ou de followers, faux graphistes, faux cadeaux (liste fournie)"),
      filter("young", "Compte récent", "Au premier message d'une personne jamais vue par Hark!"),
      { key: "youngDays", label: "Récent : moins de (jours)", type: "number", min: 1, max: 365, help: "Sert aussi à repérer les attaques" },
    ] },
    { legend: "Spam", fields: [
      filter("flood", "Trop de messages"),
      { key: "floodMax", label: "Messages permis en 10 s", type: "range", min: 2, max: 30, showIf: when("floodAction") },
      filter("repeat", "Message répété"),
      { key: "repeatMax", label: "Au bout de (fois en une minute)", type: "range", min: 2, max: 20, showIf: when("repeatAction") },
      filter("caps", "Majuscules"),
      { key: "capsPercent", label: "À partir de (%)", type: "range", min: 50, max: 100, showIf: when("capsAction"), help: "Messages de 12 lettres et plus" },
      filter("emotes", "Trop d'emotes"),
      { key: "emotesMax", label: "Emotes permises", type: "range", min: 1, max: 50, showIf: when("emotesAction") },
      filter("zalgo", "Texte déformé", "Lettres empilées qui débordent sur les autres messages"),
      { key: "exemptVip", label: "Ne pas appliquer aux VIP", type: "checkbox", help: "Spam et liens seulement : les propos interdits comptent pour tous" },
      { key: "exemptSubs", label: "Ne pas appliquer aux abonnés", type: "checkbox", help: "Spam et liens seulement" },
    ] },
    { legend: "Sanctions", fields: [
      { key: "timeoutMinutes", label: "Durée d'une exclusion (min)", type: "number", min: 1, max: 20160 },
      { key: "strikes", label: "Exclure au bout de (messages retirés en 30 min)", type: "range", min: 0, max: 10, help: "0 = jamais pour récidive" },
      { key: "msgRemoved", label: "Message dans le chat quand un message est retiré", type: "textarea", wide: true, vars: ["user", "raison"], help: "Variables : {user}, {raison}. Vide = rien. Un toutes les 5 secondes au plus" },
    ] },
    { legend: "Forteresse et attaques", fields: [
      { key: "fortMinutes", label: "Durée (min)", type: "range", min: 1, max: 120 },
      { key: "fortFollowMinutes", label: "Suivre depuis au moins (min)", type: "number", min: 0, max: 129600, help: "10 minutes ou plus arrêtent les robots qui viennent de suivre" },
      { key: "fortSlow", label: "Un message toutes les (s)", type: "range", min: 0, max: 120, help: "0 = pas de mode lent" },
      { key: "fortUnique", label: "Interdire les messages identiques", type: "checkbox" },
      { key: "fortSubs", label: "Abonnés seulement", type: "checkbox" },
      { key: "msgFort", label: "Message dans le chat", type: "textarea", wide: true, vars: ["minutes"], help: "Variable : {minutes}. Vide = rien" },
      { key: "fortCommand", label: "Commande : verrouiller", type: "text", help: "Pour les modérateurs. « !forteresse 30 » pour 30 minutes" },
      { key: "peaceCommand", label: "Commande : lever", type: "text" },
      { key: "attackCount", label: "Alerte : comptes récents en une minute", type: "range", min: 0, max: 50, help: "0 = ne pas surveiller" },
      { key: "followBurst", label: "Alerte : follows en 30 secondes", type: "number", min: 0, max: 1000, help: "0 = ne pas surveiller. À monter si tu reçois de gros raids" },
      { key: "attackFort", label: "Activer la forteresse pendant une attaque", type: "checkbox", help: "Seulement hors du mode essai" },
    ] },
    { legend: "Son des alertes", fields: [
      { key: "dockSound", label: "Son dans la page d'alertes", type: "checkbox", help: "Voir « Alertes dans OBS »" },
      { key: "dockVolume", label: "Volume (%)", type: "range", min: 0, max: 100, showIf: (s) => s.dockSound },
    ] },
  ],
});

function button(text, icon, fn, cls = "btn", title = "") {
  const b = el("button", { type: "button", class: cls, title, text });
  if (icon) b.dataset.icon = icon;
  b.addEventListener("click", fn);
  return b;
}
async function call(route, body, done) {
  try { showState(await Hark.api(route, body)); if (done) setStatus("✓ " + done, "ok"); }
  catch (err) { setStatus(err.message, "err"); }
}
const act = (action, done) => () => call("action", { action }, done);

// --- Surveillance ------------------------------------------------------------------------------------------
const NEEDS = { modes: "changer les modes du chat", messages: "effacer des messages", bans: "exclure et bannir", warnings: "avertir" };
let state = null, only = "all";
$("arm").addEventListener("click", () => {
  const input = document.querySelector("#f-trial, [name=trial]");
  if (input?.checked) input.click(); // par le formulaire : il enregistre, et reste à jour
});
function box(icon, title, text, buttons, cls = "") {
  return el("div", { class: "sc-box " + cls }, [el("span", { text: icon }), el("div", { class: "grow" }, [el("b", { text: title }), el("div", { class: "muted", text })]), ...buttons]);
}
function showState(s) {
  state = s;
  $("scopes").hidden = s.connected && !s.missing.length;
  $("scopes").textContent = s.connected ? `⚠️ Pour ${s.missing.map((k) => NEEDS[k]).join(", ")}, reconnecte ton compte Twitch depuis l'accueil de Hark! : des autorisations ont été ajoutées.` : "⚠️ Connecte ton compte Twitch sur l'accueil de Hark!.";
  $("trial").hidden = !s.trial;
  const time = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  $("live").replaceChildren(
    s.fort ? box("🛡️", `Forteresse jusqu'à ${time(s.fort.until)}`, "Le chat est verrouillé. Les modes d'avant reviendront ensuite.", [button("Lever", "undo-2", act("peace"))], "fort")
      : box("🛡️", "Forteresse", "En cas d'attaque : followers, mode lent et messages uniques pendant quelques minutes.", [button("Activer", "ban", act("fort"), "btn danger")]),
    s.closed ? box("🔒", "Chat fermé", "Réglé par Hark! à la fin du live.", [button("Rouvrir", "undo-2", act("reopen"))])
      : box(s.live ? "🔴" : "⚫", s.closing ? "Le live est fini, le chat va se fermer…" : s.live ? "En live" : "Hors live", "Fermer le chat tout de suite, comme à la fin du live.", [button("Fermer le chat", "pause", act("close"))]),
    box("🧹", "Vider le chat", "Efface tous les messages affichés, pour tout le monde.", [button("Vider", "trash", () => { if (confirm("Effacer tous les messages du chat ?")) act("clear", "Chat vidé")(); })]),
    ...(s.modeError ? [el("div", { class: "sc-box warn", text: "⚠️ Modes du chat non changés : " + s.modeError })] : []),
  );
  showJournal();
  $("stats").replaceChildren(...(s.day.total ? [
    el("div", { class: "sc-stat" }, [el("b", { text: plural(s.day.total, "message") }), el("span", { text: plural(s.day.people, "personne") })]),
    ...s.day.filters.map(([label, n]) => el("div", { class: "sc-stat" }, [el("span", { text: label }), el("span", { text: n })])),
  ] : [el("p", { class: "preview-help", text: "Rien à signaler." })]));
}

// --- Journal -----------------------------------------------------------------------------------------------
const TABS = [["all", "Tout", () => true], ["new", "À voir", (e) => !e.seen], ["message", "Messages", (e) => e.kind === "message"], ["mode", "Chat et attaques", (e) => e.kind !== "message"]];
function showJournal() {
  const { journal, unseen } = state;
  $("tabs").replaceChildren(...TABS.map(([id, name]) => button(name + (id === "new" && unseen ? ` (${unseen})` : ""), "", () => { only = id; showJournal(); }, "btn small" + (only === id ? " on" : ""))),
    ...(unseen ? [button("Tout marquer vu", "check", act("seen"), "btn small")] : []),
    ...(journal.length ? [button("Effacer le journal", "trash", () => { if (confirm("Effacer tout le journal ?")) act("erase", "Journal effacé")(); }, "btn small")] : []));
  const rows = journal.filter(TABS.find((t) => t[0] === only)[2]);
  $("journal").replaceChildren(...(rows.length ? rows.map((e) => Journal.row(e, decide, state.timeout)) : [el("p", { class: "sc-help", style: "padding:14px;margin:0", text: "Rien ici pour l'instant." })]));
}
function decide(id, what, e) {
  if (what === "ban" && !confirm(`Bannir ${e.user} ?`)) return;
  call("journal", { id, what });
}

// --- Listes et infos privées ---------------------------------------------------------------------------------
const FIELDS = ["words", "allowed", "domains", "trusted"];
function showLists(l, force) {
  for (const k of FIELDS) if (force || !$("l-" + k).dataset.dirty) { $("l-" + k).value = l[k].join("\n"); delete $("l-" + k).dataset.dirty; }
  $("secrets").textContent = l.secrets ? `🔐 ${plural(l.secrets, "info")} protégée${l.secrets > 1 ? "s" : ""}.` : "Aucune info protégée pour l'instant.";
  $("secret-clear").hidden = !l.secrets;
}
for (const k of FIELDS) $("l-" + k).addEventListener("input", () => { $("l-" + k).dataset.dirty = 1; });
const loadLists = () => Hark.api("lists").then(showLists, (err) => setStatus(err.message, "err"));
async function saveLists(route, body, done) {
  try { showLists(await Hark.api(route, body), route === "lists"); setStatus("✓ " + done, "ok"); tryIt(); return true; }
  catch (err) { setStatus(err.message, "err"); return false; }
}
$("l-save").addEventListener("click", () => saveLists("lists", Object.fromEntries(FIELDS.map((k) => [k, $("l-" + k).value])), "Listes enregistrées"));
async function addSecret() { if ($("secret").value.trim() && await saveLists("secrets", { add: $("secret").value }, "Info protégée")) $("secret").value = ""; }
$("secret-add").addEventListener("click", addSecret);
$("secret").addEventListener("keydown", (e) => { if (e.key === "Enter") addSecret(); });
$("secret-clear").addEventListener("click", () => { if (confirm("Ne plus protéger aucune info ?")) saveLists("secrets", { clear: true }, "Infos effacées"); });

// --- Essayer un message ---------------------------------------------------------------------------------------
let typing = null;
async function tryIt() {
  const text = $("try").value;
  if (!text.trim()) { $("result").textContent = ""; return; }
  try {
    const r = await Hark.api("try", { text });
    if (text !== $("try").value) return;
    $("result").textContent = r.hit ? `🚫 ${r.label}${r.found ? ` (« ${r.found} »)` : ""} → ${ACTIONS.find((a) => a[0] === r.action)[1]}` : "✅ Ce message passe.";
  } catch (err) { $("result").textContent = err.message; }
}
$("try").addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(tryIt, 250); });

const load = () => Hark.api("state").then(showState, (err) => setStatus(err.message, "err"));
Hark.on("changed", () => { load(); loadLists(); });
Hark.on("settings", () => { load(); tryIt(); });
load();
loadLists();
