// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Carte « File des alertes » de l'accueil.
const $ = (id) => document.getElementById(id);
const NAMES = { follow: "Follow de", sub: "Abonnement de", resub: "Réabonnement de", gift: "Abonnements offerts par", cheer: "Bits de", raid: "Raid de", redeem: "Récompense de" };
const say = (a) => (NAMES[a.type] || "Alerte de") + " " + a.name;

function show(s) {
  const more = s.waiting ? `${s.waiting} en attente` : "";
  $("state").textContent = s.playing ? "À l'écran : " + (s.alert ? say(s.alert) : "une alerte") : s.paused ? "Alertes en pause" : "Aucune alerte en cours";
  $("state").classList.toggle("wait", s.paused && !s.playing);
  $("note").textContent = s.paused ? (more ? more + ", aucune n'est perdue." : "Les prochaines attendront, aucune n'est perdue.")
    : more ? more + "." : s.playing ? "Rien d'autre en attente." : "La prochaine s'affichera tout de suite.";
  $("last").hidden = !s.last;
  if (s.last) $("last").textContent = `Dernière : ${say(s.last)}, ${new Date(s.last.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
  const had = document.activeElement;
  $("pause").hidden = s.paused;
  $("resume").hidden = !s.paused;
  $("skip").hidden = !s.playing;
  $("clear").hidden = !s.waiting;
  // Le bouton utilisé disparaît : le clavier passe à celui qui reste.
  if (had?.hidden) (s.paused ? $("resume") : $("pause")).focus();
}

let asked = 0;
async function refresh() {
  const n = ++asked;
  try { const s = await Hark.api("carte"); if (n === asked) show(s); }
  catch { if (n === asked) { $("state").textContent = "État indisponible"; $("note").textContent = "Les alertes ne répondent pas pour l'instant."; } }
}
$("pause").title = "Les alertes attendent, aucune n'est perdue";
$("resume").title = "Les alertes en attente passent l'une après l'autre";
for (const action of ["pause", "resume", "skip", "clear"]) $(action).addEventListener("click", async () => {
  try { await Hark.api("file", { action }); }
  catch (err) {
    // L'ancien état ne doit pas laisser croire que c'est fait : l'erreur reste jusqu'au prochain changement.
    asked++;
    $("note").textContent = "Pas fait : " + err.message;
    return;
  }
  refresh();
});
Hark.on("file", refresh);
// La boîte de l'accueil prend la hauteur du contenu (boutons sur deux lignes, nom long…).
new ResizeObserver(() => parent.postMessage({ type: "hark:height", height: document.querySelector("main").offsetHeight + 2 }, location.protocol + "//localhost:" + location.port)).observe(document.querySelector("main"));
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
refresh();
