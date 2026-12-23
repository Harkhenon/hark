// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Annonce Discord » : salon relié (l'adresse n'est jamais renvoyée par Hark!), message et aperçu.
const $ = (id) => document.getElementById(id);

const mounted = HarkForms.mount({
  form: $("form"),
  status: $("status"),
  versions: false,
  schema: [
    { legend: "Annonce", open: true, fields: [
      { key: "enabled", label: "Annoncer le début de mes lives", type: "checkbox" },
      { key: "text", label: "Message", type: "textarea", vars: ["chaine", "titre", "jeu", "lien"], help: "{si jeu}…{fin} : seulement si une catégorie est choisie" },
      { key: "card", label: "Carte avec le titre, la catégorie et le lien", type: "checkbox", help: "Sans la carte, le lien est ajouté au message." },
      { key: "mention", label: "Prévenir", type: "select", options: [["", "Personne en particulier"], ["here", "@here (membres connectés)"], ["everyone", "@everyone (tout le serveur)"], ["role", "Un rôle"]] },
      { key: "role", label: "Identifiant du rôle", type: "text", showIf: (s) => s.mention === "role",
        help: "Dans Discord, active le mode développeur (Paramètres → Avancés), puis clic droit sur le rôle → Copier l'identifiant." },
      { key: "pause", label: "Coupure sans nouvelle annonce (minutes)", type: "number", help: "Si ton live reprend dans ce délai, rien n'est envoyé une seconde fois." },
    ]},
  ],
});

// Sans salon relié, la partie « Annonce » le dit et mène au champ ; le panneau s'ouvre sur « Salon Discord ».
Promise.resolve(mounted).then(() => $("form").querySelector("legend, summary")?.after($("missing")));
const openSalon = () => [...document.querySelectorAll(".hark-sections button")].find((b) => b.textContent.trim() === "Salon Discord")?.click();
$("link").addEventListener("click", () => { openSalon(); $("url").focus(); });

const when = (iso) => new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const LAST = { ok: "Dernière annonce envoyée le ", sending: "Dernière annonce non confirmée, le ", unsure: "Dernière annonce incertaine, le ", failed: "Dernière annonce en échec, le " };
let state = null, working = false;
function buttons() {
  for (const id of ["test", "now", "clear"]) { $(id).hidden = !state?.configured; $(id).disabled = working; }
  $("save").disabled = working;
}
function show(s) {
  state = s;
  const bad = s.last && s.last.state !== "ok";
  $("state").textContent = (s.configured ? "Salon relié" + (s.name ? ` (webhook « ${s.name} »)` : "") + (s.enabled ? "" : ", annonces en pause") : "Aucun salon relié")
    + (s.last ? ". " + LAST[s.last.state] + when(s.last.at) + (s.last.error ? ". " + s.last.error : "") : "");
  $("state").className = "discord-state" + (s.configured ? (bad ? " err" : " ok") : "");
  $("url").placeholder = s.configured ? "Colle une autre adresse pour changer de salon" : "Colle l'adresse ici";
  $("save").textContent = s.configured ? "Changer" : "Relier";
  $("missing").hidden = s.configured;
  buttons();
}
async function act(route, body, done) {
  working = true; buttons();
  $("detail").className = "discord-detail"; $("detail").textContent = "Un instant…";
  try { show(await Hark.api(route, body)); $("detail").textContent = done; $("detail").classList.add("ok"); return true; }
  catch (err) { $("detail").textContent = err.message; $("detail").classList.add("err"); return false; }
  finally { working = false; buttons(); }
}
$("save").addEventListener("click", async () => {
  const url = $("url").value.trim();
  if (!url) return $("url").focus();
  if (await act("webhook", { url }, "Salon relié. Envoie un essai pour vérifier.")) $("url").value = "";
});
$("url").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("save").click(); } });
$("test").addEventListener("click", () => act("essai", {}, "Essai envoyé : regarde ton salon Discord."));
$("now").addEventListener("click", () => {
  const maybe = ["unsure", "sending"].includes(state?.last?.state);
  const ask = maybe ? "La dernière annonce est peut-être déjà arrivée : as-tu regardé dans ton salon ? L'envoyer quand même, avec la mention choisie ?"
    : "Envoyer l'annonce maintenant dans ton salon Discord, avec la mention choisie ?";
  if (confirm(ask)) act("annoncer", { confirm: maybe }, "Annonce envoyée.");
});
$("clear").addEventListener("click", () => { if (confirm("Oublier ce salon ? Tes lives n'y seront plus annoncés.")) act("webhook", { clear: true }, "Salon oublié."); });

async function preview() {
  try {
    const p = await Hark.api("apercu");
    $("content").textContent = p.content;
    $("card").hidden = !p.embed;
    if (p.embed) { $("card-title").textContent = p.embed.title; $("card-game").textContent = p.embed.description || ""; }
  } catch { $("content").textContent = "Aperçu indisponible pour l'instant."; }
}
let later = null;
Hark.on("etat", (s) => { show(s); clearTimeout(later); later = setTimeout(preview, 300); });
Hark.api("etat").then((s) => { show(s); if (!s.configured) openSalon(); }).catch(() => { $("state").textContent = "Hark! ne répond pas pour l'instant."; });
preview();
