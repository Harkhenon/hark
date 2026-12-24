// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Tipeee » du panel : connexion (clé API) et réglages des alertes.
const $ = (id) => document.getElementById(id);

// --- Connexion à TipeeeStream -------------------------------------------------------------------
// La clé n'est jamais renvoyée par le serveur : seuls ses 4 derniers caractères servent de repère.
const STATES = {
  idle: ["À connecter", ""],
  connecting: ["Connexion…", "wait"],
  connected: ["Connecté", "ok"],
  refused: ["Clé refusée", "err"],
  error: ["Injoignable", "err"],
};
let saved = null; // dernier état reçu : le service enregistré peut différer de celui choisi dans la liste
function showService(svc) {
  const stream = svc === "tipeeestream";
  $("tp-service").value = svc;
  $("tp-service-name").textContent = stream ? "TipeeeStream" : "Tipeee";
  $("tp-help-tipeee").hidden = stream;
  $("tp-help-tipeeestream").hidden = !stream;
  $("tp-user-row").hidden = !stream;
  $("tp-key-label").textContent = stream ? "Clé API" : "Adresse du widget « Alerte de Tip »";
  const same = saved?.configured && (saved.service || "tipeee") === svc;
  $("tp-key").placeholder = same ? `Enregistrée (${saved.hint}) : colle ${stream ? "une autre clé API" : "une autre adresse"} pour la remplacer`
    : stream ? "Colle ta clé API" : "https://fr.tipeee.com/widgets/…";
}
// Choix et pseudo en cours de saisie : gardés jusqu'à l'enregistrement, même quand l'état est relu.
let chosen = null, typing = false;
$("tp-service").addEventListener("change", () => { chosen = $("tp-service").value; showService(chosen); });
$("tp-user").addEventListener("input", () => { typing = true; });

function showStatus(s) {
  if (!s) return;
  saved = s;
  showService(chosen || s.service || "tipeee");
  const [label, cls] = STATES[s.state] || [s.state, ""];
  $("tp-state").textContent = label;
  $("tp-state").className = "tp-state " + cls;
  if (!typing && document.activeElement !== $("tp-user")) $("tp-user").value = s.username || "";
  $("tp-clear").hidden = !s.configured;
  $("tp-retry").hidden = !s.configured || s.state === "connected" || s.state === "connecting";
  $("tp-save").textContent = s.configured ? "Enregistrer" : "Enregistrer et se connecter";
  $("tp-live-state").textContent = label;
  $("tp-live-state").className = "tp-state " + cls;
  heardAt = s.state === "connected" ? Date.parse(s.heardAt) : 0;
  showHeard();
  $("tp-last").textContent = s.last
    ? `Dernier événement reçu : ${EVENTS[s.last.type] || s.last.type} de ${s.last.name}${s.last.amount ? ", " + s.last.amount : ""}${s.last.test ? " (test)" : ""}, ${when(s.last.at)}`
    : "Aucun événement reçu depuis le démarrage de Hark!.";
  const detail = s.state === "connected" ? "" : s.detail || (s.configured ? "" : `Sans ${s.service === "tipeeestream" ? "la clé API" : "l'adresse du widget"}, seules les alertes de test fonctionnent.`);
  $("tp-detail").textContent = detail;
  $("tp-detail").className = "tp-detail" + (s.state === "refused" || s.state === "error" ? " err" : "");
}

// Signe de vie du serveur de Tipeee : il répond toutes les 25 secondes environ.
const EVENTS = { donation: "tip", follow: "follow", subscription: "abonnement", hosting: "host" };
const when = (at) => new Date(at).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
let heardAt = 0;
function showHeard() {
  const s = Math.max(0, Math.round((Date.now() - heardAt) / 1000));
  $("tp-heard").textContent = heardAt ? `Dernier signe du serveur : il y a ${s < 90 ? s + " s" : Math.round(s / 60) + " min"}` : "";
}
setInterval(showHeard, 1000);
setInterval(() => { if (!document.hidden) Hark.api("etat").then(showStatus).catch(() => {}); }, 15000);

async function saveKey(body) {
  $("tp-save").disabled = true;
  $("tp-detail").className = "tp-detail";
  $("tp-detail").textContent = "Vérification…";
  try {
    const state = await Hark.api("cle", body);
    chosen = null;
    typing = false;
    showStatus(state);
    $("tp-key").value = "";
    $("tp-key").type = "password";
  } catch (err) {
    $("tp-detail").textContent = err.message;
    $("tp-detail").className = "tp-detail err";
  } finally {
    $("tp-save").disabled = false;
  }
}
$("tp-save").addEventListener("click", () => saveKey({ input: $("tp-key").value.trim(), username: $("tp-user").value.trim(), service: $("tp-service").value }));
$("tp-key").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("tp-save").click(); } });
$("tp-show").addEventListener("click", () => { $("tp-key").type = $("tp-key").type === "password" ? "text" : "password"; });
$("tp-clear").addEventListener("click", () => {
  if (confirm(saved?.service === "tipeeestream"
    ? "Effacer la clé API ? Les alertes TipeeeStream s'arrêteront jusqu'à ce que tu la colles de nouveau."
    : "Effacer l'adresse du widget ? Les alertes Tipeee s'arrêteront jusqu'à ce que tu la colles de nouveau.")) saveKey({ clear: true });
});
$("tp-retry").addEventListener("click", async () => { try { showStatus(await Hark.api("reconnecter", {})); } catch {} });
Hark.api("etat").then(showStatus).catch(() => { $("tp-state").textContent = "?"; });
Hark.on("status", () => Hark.api("etat").then(showStatus).catch(() => {}));

// --- Dons reçus -----------------------------------------------------------------------------------
const { el } = HarkForms;
const money = (n, cur = "EUR") => { try { return new Intl.NumberFormat("fr-FR", { style: "currency", currency: cur }).format(n); } catch { return n + " " + cur; } };
function showDonations(h) {
  const box = (label, value) => el("div", {}, [el("b", { text: value }), el("span", { text: label })]);
  const t = h.totals;
  $("tp-totals").replaceChildren(
    box(h.liveAt ? "live du " + new Date(h.liveAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : "live (pas encore commencé)", money(t.live)),
    box("ce mois-ci", money(t.month)),
    ...(h.since ? [box("depuis le " + new Date(h.since + "T00:00:00").toLocaleDateString("fr-FR"), money(t.since))] : []),
    box("en tout (13 mois gardés)", money(t.total)),
    ...(h.biggest ? [box("plus gros don", h.biggest)] : []));
  if (document.activeElement !== $("tp-since")) $("tp-since").value = h.since;
  $("tp-count").textContent = h.count > h.donations.length ? `Les ${h.donations.length} derniers sur ${h.count}.` : h.count ? "" : "Aucun don reçu pour l'instant. Les tests et les tips privés n'y sont pas.";
  $("tp-dons").replaceChildren(...h.donations.map((d) => {
    const replay = el("button", { type: "button", class: "btn small", "data-icon": "rotate-ccw", text: "Rejouer", title: "Remontrer l'alerte dans OBS (pas recomptée, pas de message dans le chat)" });
    replay.addEventListener("click", async () => {
      try { await Hark.api("rejouer", { id: d.id || d.at }); form.setStatus("✓ Alerte de " + d.name + " envoyée à OBS", "ok"); } catch (err) { form.setStatus(err.message, "err"); }
    });
    return el("div", { class: "tp-don" }, [
      el("div", { class: "grow" }, [el("b", { text: d.name }), d.message ? el("span", { text: "« " + d.message + " »" }) : "", el("span", { class: "muted", text: when(d.at) })]),
      el("b", { text: money(d.amount, d.currency) + (d.periode || "") }), replay,
    ]);
  }));
}
const loadDonations = () => Hark.api("historique").then(showDonations).catch(() => {});
$("tp-since").addEventListener("change", () => Hark.api("depuis", { date: $("tp-since").value }).then(showDonations).catch((err) => form.setStatus(err.message, "err")));
Hark.on("dons", loadDonations);
loadDonations();

// --- Réglages des alertes ------------------------------------------------------------------------
const TWITCH_TOO = "TipeeeStream seulement. Twitch envoie déjà cet événement à l'outil « Alertes » : ne l'active ici que si tu n'utilises pas Alertes pour ça, sinon il s'affichera deux fois.";
const DON_VARS = "{name}, {amount} (montant, ex. 5,00 €), {periode} (« par mois », « par contenu » ou rien), {message}";
const tier = (n) => ["tier" + n, "Palier " + n, DON_VARS + ". Vide = le texte des tips",
  "Une autre alerte pour les gros tips : seul le palier le plus haut atteint est joué. Texte, image ou son vides : ceux de la partie « Tips ».", [
    { key: `tier${n}Seuil`, type: "lines", showIf: (s) => s[`tier${n}Enabled`], lines: [
      { text: `À partir de {tier${n}Min} (dans ta monnaie)`, inputs: { [`tier${n}Min`]: { min: 0, step: 0.5 } } },
      { text: `Affichée {tier${n}Duration} secondes (0 = comme les autres alertes)`, inputs: { [`tier${n}Duration`]: { min: 0, max: 60 } } },
    ] },
  ]];
const TYPES = [
  ["donation", "Tips", DON_VARS],
  tier(1), tier(2), tier(3),
  ["follow", "Follows (via TipeeeStream)", "{name}", TWITCH_TOO],
  ["subscription", "Abonnements (via TipeeeStream)", "{name}, {months} (mois), {message}", TWITCH_TOO],
  ["hosting", "Hosts / raids (via TipeeeStream)", "{name}, {amount} (viewers)", TWITCH_TOO],
];

// Voix installées sur le PC seulement : les autres envoient le texte à un service en ligne.
async function voices() {
  const synth = window.speechSynthesis;
  if (!synth) return [];
  if (!synth.getVoices().length) await new Promise((r) => { synth.addEventListener("voiceschanged", r, { once: true }); setTimeout(r, 800); });
  return synth.getVoices().filter((v) => v.localService).sort((a, b) => /^fr/i.test(b.lang) - /^fr/i.test(a.lang)).map((v) => [v.name, v.name]);
}

let form = { setStatus: (text) => { $("status").textContent = text; } };
HarkAlertsPanel.controls($("queue"));
voices().then((list) => {
  form = HarkAlertsPanel.mount({
    types: TYPES,
    general: [
      { key: "messages", type: "lines", lines: [
        { toggle: "showMessage", text: "Afficher le message du tipeur (seulement s'il l'a rendu public)" },
        { text: "Pas d'alerte pour les tips de moins de {minAmount} (dans ta monnaie, 0 = tous)", inputs: { minAmount: { min: 0, step: 0.5 } } },
      ] },
      { key: "sharedQueue", label: "Même file que les alertes Twitch", type: "checkbox", needs: "alertes",
        help: "Une alerte Tipeee attend la fin de l'alerte Twitch en cours, et l'inverse. La pause d'Alertes retient alors aussi celles de Tipeee" },
    ],
    groups: [
      { legend: "Lecture à voix haute", fields: [
        { box: "Voix", fields: [
          { key: "ttsEnabled", label: "Lire le message des tips", type: "checkbox", help: "Seulement les messages rendus publics. « Aperçu » et « Tester dans OBS » de la partie « Tips » lisent un exemple" },
          { key: "ttsMin", label: "À partir de (dans ta monnaie)", type: "number", min: 0, step: 0.5, showIf: (s) => s.ttsEnabled },
          { key: "ttsText", label: "Texte lu", type: "text", vars: ["name", "amount", "periode", "message"], showIf: (s) => s.ttsEnabled, help: "Variables : {name}, {amount}, {periode}, {message}" },
          { key: "ttsMax", label: "Longueur du message (signes au plus)", type: "range", min: 20, max: 500, showIf: (s) => s.ttsEnabled },
          { key: "ttsVoice", label: "Voix", type: "select", options: [["", "La première voix française"], ...list], showIf: (s) => s.ttsEnabled,
            help: "Voix installées dans Windows (Paramètres → Heure et langue → Voix). Le texte n'est envoyé à aucun service en ligne" },
          { key: "ttsRate", label: "Vitesse", type: "range", min: 0.5, max: 2, step: 0.1, showIf: (s) => s.ttsEnabled },
          { key: "ttsVolume", label: "Volume (%)", type: "range", min: 0, max: 100, showIf: (s) => s.ttsEnabled },
        ] },
      ] },
      { legend: "Filtre de mots", fields: [
        { key: "blockedWords", label: "Mots à bloquer", type: "textarea", wide: true, placeholder: "mot\ndébut*",
          help: "Un par ligne, ou séparés par des virgules. « mot* » bloque tout ce qui commence par « mot ». Accents et majuscules ne comptent pas. Un message qui en contient un n'est jamais lu à voix haute" },
        { key: "blockedHide", label: "Les cacher aussi à l'écran", type: "checkbox", help: "Le message n'est pas affiché ; un pseudo bloqué devient « Anonyme »" },
      ] },
      { legend: "Merci dans le chat", fields: [
        { key: "chatEnabled", label: "Remercier dans le chat", type: "checkbox", help: "Jamais pour un test ni une alerte rejouée" },
        { key: "chatMin", label: "À partir de (dans ta monnaie)", type: "number", min: 0, step: 0.5, showIf: (s) => s.chatEnabled },
        { key: "chatText", label: "Message", type: "textarea", wide: true, showIf: (s) => s.chatEnabled, vars: ["name", "amount", "periode", "message", "live", "mois", "depuis", "total"],
          help: "Variables : {name}, {amount}, {periode}, {message}, et les totaux {live}, {mois}, {depuis}, {total} (nombres, sans le €). Conditions : {si live >= 100}Déjà {live} € ce soir !{fin}" },
      ] },
    ],
  });
});
