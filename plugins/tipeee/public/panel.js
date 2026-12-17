// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Tipeee » du panel : connexion (clé API) et réglages des alertes.
const $ = (id) => document.getElementById(id);

// --- Connexion à TipeeeStream -------------------------------------------------------------------
// La clé n'est jamais renvoyée par le serveur : seuls ses 4 derniers caractères servent de repère.
const STATES = {
  idle: ["Clé API à saisir", ""],
  connecting: ["Connexion…", "wait"],
  connected: ["Connecté", "ok"],
  refused: ["Clé refusée", "err"],
  error: ["Injoignable", "err"],
};
function showService(svc) {
  const stream = svc === "tipeeestream";
  $("tp-service").value = svc;
  $("tp-service-name").textContent = stream ? "TipeeeStream" : "Tipeee";
  $("tp-help-tipeee").hidden = stream;
  $("tp-help-tipeeestream").hidden = !stream;
  $("tp-user-row").hidden = !stream;
  $("tp-key-label").textContent = stream ? "Clé API" : "Adresse du widget « Alerte de Tip »";
}
$("tp-service").addEventListener("change", () => showService($("tp-service").value));

function showStatus(s) {
  if (!s) return;
  if (document.activeElement !== $("tp-service")) showService(s.service || "tipeee");
  const [label, cls] = STATES[s.state] || [s.state, ""];
  $("tp-state").textContent = label;
  $("tp-state").className = "tp-state " + cls;
  $("tp-key").placeholder = s.configured ? `Clé enregistrée (${s.hint}) : colle une autre adresse pour la remplacer`
    : s.service === "tipeeestream" ? "Colle ta clé API" : "https://fr.tipeee.com/widgets/…";
  if (document.activeElement !== $("tp-user")) $("tp-user").value = s.username || "";
  $("tp-clear").hidden = !s.configured;
  $("tp-retry").hidden = !s.configured || s.state === "connected" || s.state === "connecting";
  $("tp-save").textContent = s.configured ? "Enregistrer" : "Enregistrer et se connecter";
  const detail = s.state === "connected"
    ? (s.last ? `Dernier événement : ${s.last.name}${s.last.amount ? " · " + s.last.amount : ""}` : "En attente d'un événement…")
    : s.detail || (s.configured ? "" : "Sans l'adresse du widget, seules les alertes de test fonctionnent.");
  $("tp-detail").textContent = detail;
  $("tp-detail").className = "tp-detail" + (s.state === "refused" || s.state === "error" ? " err" : "");
}

async function saveKey(body) {
  $("tp-save").disabled = true;
  $("tp-detail").className = "tp-detail";
  $("tp-detail").textContent = "Vérification…";
  try {
    showStatus(await Hark.api("cle", body));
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
  if (confirm("Effacer la clé ? Les alertes Tipeee s'arrêteront jusqu'à ce que tu colles de nouveau l'adresse du widget.")) saveKey({ clear: true });
});
$("tp-retry").addEventListener("click", async () => { try { showStatus(await Hark.api("reconnecter", {})); } catch {} });
Hark.api("etat").then(showStatus).catch(() => { $("tp-state").textContent = "?"; });
Hark.on("status", () => Hark.api("etat").then(showStatus).catch(() => {}));

// --- Réglages des alertes ------------------------------------------------------------------------
const TWITCH_TOO = "TipeeeStream seulement. Twitch envoie déjà cet événement au plugin « Alertes » : ne l'active ici que si tu n'utilises pas Alertes pour ça, sinon il s'affichera deux fois.";
const TYPES = [
  ["donation", "Tips", "{name}, {amount} (montant, ex. 5,00 €), {periode} (« par mois », « par contenu » ou rien), {message}"],
  ["follow", "Follows (via TipeeeStream)", "{name}", TWITCH_TOO],
  ["subscription", "Abonnements (via TipeeeStream)", "{name}, {months} (mois), {message}", TWITCH_TOO],
  ["hosting", "Hosts / raids (via TipeeeStream)", "{name}, {amount} (viewers)", TWITCH_TOO],
];

HarkAlertsPanel.mount({
  types: TYPES,
  general: [
    { key: "messages", type: "lines", lines: [
      { toggle: "showMessage", text: "Afficher le message du tipeur (seulement s'il l'a rendu public)" },
      { text: "Pas d'alerte pour les tips de moins de {minAmount} (dans ta monnaie, 0 = tous)", inputs: { minAmount: { min: 0, step: 0.5 } } },
    ] },
  ],
});
