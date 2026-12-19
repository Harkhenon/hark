// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Raids » : lancer un raid (habitués, même jeu, recherche), raids reçus et fidèles, file des shoutouts,
// puis les réglages (bienvenue, raids importants, shoutouts, carte, raids lancés, protection).
const { el } = HarkForms;
const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const setStatus = (t, cls = "") => { statusEl.textContent = t; statusEl.className = "hark-status " + cls; };
const VARS = ["raider", "login", "viewers", "game", "titre", "fois", "grand"];
const nf = new Intl.NumberFormat("fr-FR");

HarkForms.mount({
  form: $("form"),
  status: statusEl,
  collapsible: true,
  previews: () => [$("frame")],
  schema: [
    { legend: "Raids reçus : message", open: true, fields: [
      { key: "minViewers", label: "Réagir à partir de (viewers)", type: "number", help: "Les petits raids en dessous sont ignorés" },
      { key: "welcomeEnabled", label: "Message de bienvenue dans le chat", type: "checkbox" },
      { key: "welcomeText", label: "Message", type: "textarea", vars: VARS, showIf: (s) => s.welcomeEnabled,
        help: "Selon la taille du raid : {si viewers >= 50}Énorme raid !{sinon}Merci !{fin}. Pour un habitué : {si fois > 1}…{fin}" },
    ]},
    { legend: "Raids importants", fields: [
      { key: "bigRaid", label: "Grand raid à partir de (viewers, 0 = jamais)", type: "number", help: "Grande carte qui pulse, son et textes à part" },
      { key: "bigTitle", label: "Titre de la grande carte", type: "text", showIf: (s) => Number(s.bigRaid) > 0 },
      { key: "bigText", label: "Texte de la grande carte", type: "text", vars: VARS, showIf: (s) => Number(s.bigRaid) > 0 },
      { key: "smallSound", label: "Son d'un raid", type: "media", accept: "audio/*,.mp3,.ogg,.wav,.m4a" },
      { key: "bigSound", label: "Son d'un grand raid", type: "media", accept: "audio/*,.mp3,.ogg,.wav,.m4a", showIf: (s) => Number(s.bigRaid) > 0 },
      { key: "soundVolume", label: "Volume des sons (%)", type: "range", min: 0, max: 100 },
    ]},
    { legend: "Shoutouts", fields: [
      { key: "shoutoutEnabled", label: "Shoutout au raideur", type: "checkbox" },
      { key: "shoutoutDelay", label: "Après (secondes)", type: "number", showIf: (s) => s.shoutoutEnabled },
      { key: "soCommand", label: "Commande des modos", type: "text", help: "« !so pseudo » met la chaîne dans la file des shoutouts (vide : pas de commande). Si un autre bot répond déjà à !so, change-la ou vide-la." },
      { key: "soText", label: "Message si le shoutout officiel est impossible", type: "text", vars: VARS },
      { type: "info", key: "soHelp", help: "Le shoutout officiel de Twitch demande d'être en live et une autorisation de plus : reconnecte ton compte Twitch une fois sur l'accueil. Sans elle, le message ci-dessus part à la place." },
    ]},
    { legend: "Carte à l'écran", fields: [
      { key: "cardEnabled", label: "Afficher la carte du raideur", type: "checkbox" },
      { key: "cardStyle", label: "Style", type: "select", options: [["classique", "Carte"], ["banniere", "Bannière sur toute la largeur"], ["minimal", "Minimal (sans fond)"]] },
      { key: "cardAnim", label: "Animation", type: "select", options: [["glisse", "Glissement"], ["zoom", "Zoom"], ["rebond", "Rebond"], ["fondu", "Fondu"]] },
      { key: "cardSeconds", label: "Durée (s)", type: "range", min: 3, max: 60 },
      { key: "cardAvatar", label: "Avatar du raideur", type: "checkbox", help: "Une pastille avec son initiale dans l'aperçu et les tests" },
      { key: "cardLiveTitle", label: "Titre de son live", type: "checkbox" },
      { key: "cardClip", label: "Son dernier clip (image et titre)", type: "checkbox" },
      { key: "cardTitle", label: "Titre", type: "text" },
      { key: "cardText", label: "Texte", type: "text", vars: VARS },
      { key: "accentColor", label: "Couleur d'accent", type: "color", gradient: true, help: "En dégradé : le titre prend le dégradé, le contour et le halo gardent la 1re couleur" },
      { key: "cardColor", label: "Couleur de la carte", type: "color", gradient: true },
      { key: "textColor", label: "Couleur du texte", type: "color", gradient: true },
      { key: "fontFamily", label: "Police", type: "font" },
      { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
      { key: "customCss", label: "CSS personnalisé", type: "textarea", wide: true, help: "Classes : .card (.big), .avatar, .title, .name, .text, .game, .live, .clip ; compte à rebours : .count, .what, .time" },
    ]},
    { legend: "Tes raids", fields: [
      { key: "raidOutEnabled", label: "Message dans le chat quand tu lances un raid depuis Hark!", type: "checkbox" },
      { key: "raidOutText", label: "Message", type: "text", vars: ["cible", "login"], showIf: (s) => s.raidOutEnabled,
        help: "Envoyé au lancement. Le plugin Fin de live peut aussi envoyer un message quand le raid part : garde-en un seul si tu veux éviter les doublons." },
      { key: "countdownEnabled", label: "Compte à rebours à l'écran", type: "checkbox" },
      { key: "countdownText", label: "Texte du compte à rebours", type: "text", vars: ["cible"], showIf: (s) => s.countdownEnabled },
    ]},
    { legend: "Mode protection", fields: [
      { key: "protectEnabled", label: "Protéger le chat après un raid suspect", type: "checkbox",
        help: "Suspect : la chaîne du raideur est toute neuve, ou la plupart des premiers à écrire après le raid ont un compte tout neuf. Le chat passe alors en mode followers." },
      { key: "protectMinViewers", label: "Seulement pour les raids d'au moins (viewers)", type: "number", showIf: (s) => s.protectEnabled },
      { key: "protectDays", label: "Compte « tout neuf » : créé il y a moins de (jours)", type: "number", showIf: (s) => s.protectEnabled },
      { key: "protectShare", label: "Part de comptes neufs parmi les premiers messages (%)", type: "range", min: 10, max: 100, showIf: (s) => s.protectEnabled },
      { key: "protectMinChatters", label: "Vérifier à partir de (personnes qui écrivent dans la 1re minute)", type: "number", showIf: (s) => s.protectEnabled },
      { key: "protectMinutes", label: "Durée du mode followers (minutes)", type: "number", showIf: (s) => s.protectEnabled },
      { key: "protectFollowMinutes", label: "Followers depuis au moins (minutes, 0 = tous)", type: "number", showIf: (s) => s.protectEnabled },
      { key: "protectText", label: "Message dans le chat", type: "text", showIf: (s) => s.protectEnabled },
      { type: "info", key: "protectHelp", help: "Demande une autorisation de plus (modes du chat) : reconnecte ton compte Twitch une fois. Si le chat était déjà en mode followers, Hark! n'y touche pas.", showIf: (s) => s.protectEnabled },
    ]},
  ],
});

// --- Aperçu : petit raid, grand raid, compte à rebours ------------------------------------------------
$("preview-tabs").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-src]");
  if (!b) return;
  $("preview-tabs").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  $("frame").src = b.dataset.src;
});

// --- État : raid en préparation, file des shoutouts -------------------------------------------------------
let st = null, tick = null;
function showState(s) {
  st = s;
  $("raid-scope").hidden = s.can.raid;
  const p = $("pending");
  clearInterval(tick);
  p.hidden = !s.pending;
  if (s.pending) {
    $("pending-name").textContent = "Raid vers " + s.pending.name;
    const t = () => { const r = Math.max(0, Math.round((s.pending.endsAt - Date.now()) / 1000)); $("pending-time").textContent = Math.floor(r / 60) + ":" + String(r % 60).padStart(2, "0"); };
    t(); tick = setInterval(t, 500);
  }
  const so = $("so");
  so.replaceChildren(...(s.soQueue.length ? s.soQueue.map((x, i) => el("div", { class: "rd-row" }, [
    el("span", { class: "n", text: i === 0 && s.soNext ? new Date(s.soNext).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "ensuite" }),
    el("b", { class: "grow", text: x.name }), el("span", { class: "help", text: x.why === "raid" ? "raid" : x.why === "!so" ? "!so d'un modo" : "panel" }),
  ])) : [el("p", { class: "help", text: "Aucun shoutout en attente." })]));
  if (!s.can.shoutout) so.append(el("p", { class: "rd-warn", text: "⚠️ Shoutout officiel non autorisé : le message de remplacement part à la place (reconnecte ton compte Twitch pour l'autoriser)." }));
  if (s.protection) so.prepend(protectRow(s.protection));
}
function protectRow(p) {
  const stop = el("button", { type: "button", class: "btn small", text: "Arrêter maintenant" });
  stop.addEventListener("click", () => Hark.api("protection/stop", {}).then(showState));
  return el("div", { class: "rd-row" }, [el("span", { text: "🛡️" }), el("span", { class: "grow", text: "Mode protection jusqu'à " + new Date(p.until).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) }), stop]);
}
Hark.on("state", showState);
Hark.api("state").then(showState).catch(() => {});

$("cancel").addEventListener("click", () => {
  if (!confirm("Annuler le raid ?")) return;
  Hark.api("raid/cancel", {}).then((s) => { showState(s); setStatus("✓ Raid annulé", "ok"); }).catch((e) => setStatus(e.message, "err"));
});
async function raid(ch) {
  if (!confirm(`Lancer un raid vers ${ch.name} ?\n\nTwitch le lance au bout de 90 secondes (annulable d'ici là).`)) return;
  try { showState(await Hark.api("raid", { id: ch.id })); setStatus("✓ Raid vers " + ch.name + " en préparation", "ok"); }
  catch (e) { setStatus(e.message, "err"); }
}

// --- Chaînes à raider ---------------------------------------------------------------------------------------
let kind = "habitues", searchTimer = null;
function channelCard(c) {
  const btn = el("button", { type: "button", class: "btn primary", "data-icon": "play", text: "Raider" });
  btn.addEventListener("click", () => raid(c));
  const thumb = el("div", { class: "thumb" }, [c.live ? el("span", { text: c.viewers != null ? "● " + nf.format(c.viewers) : "● LIVE" }) : ""]);
  if (/^https:\/\//.test(c.thumbnail || "")) thumb.style.backgroundImage = `url("${c.thumbnail.replace(/"/g, "")}")`;
  return el("div", { class: "rd-ch" }, [thumb, el("div", { class: "body" }, [
    el("b", { text: c.name + (c.raids ? ` · ${c.raids} raid${c.raids > 1 ? "s" : ""} ensemble` : "") }),
    el("span", { class: "muted", text: c.game || "" }), el("span", { class: "muted", text: c.title || "" }),
  ]), btn]);
}
async function loadChannels() {
  const q = $("q").value.trim();
  const k = q ? "recherche" : kind;
  $("channels-note").textContent = "Chargement…";
  try {
    const list = await Hark.api("suggest?kind=" + k + "&q=" + encodeURIComponent(q));
    $("channels").replaceChildren(...list.map(channelCard));
    $("channels-note").textContent = list.length ? "" : { recherche: "Aucune chaîne en live pour cette recherche.", jeu: "Personne d'autre en live sur ton jeu (dans ta langue) pour l'instant.",
      habitues: "Aucun habitué en live : ceux qui t'ont raidé ou que tu as raidés apparaîtront ici quand ils seront en live." }[k];
  } catch (e) { $("channels").replaceChildren(); $("channels-note").textContent = "Indisponible : " + e.message; }
}
document.querySelectorAll(".rd-tabs [data-kind]").forEach((b) => b.addEventListener("click", () => {
  kind = b.dataset.kind;
  document.querySelectorAll(".rd-tabs [data-kind]").forEach((x) => x.classList.toggle("on", x === b));
  $("q").value = "";
  loadChannels();
}));
$("q").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(loadChannels, 400); });
loadChannels();

// --- Raids reçus ----------------------------------------------------------------------------------------------
function received(h) {
  const when = new Date(h.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
  const back = el("button", { type: "button", class: "btn small", "data-icon": "rotate-ccw", text: "Raid retour", disabled: !h.id });
  back.addEventListener("click", () => raid({ id: h.id, name: h.raider }));
  const so = el("button", { type: "button", class: "btn small", text: "Shoutout", disabled: !h.id });
  so.addEventListener("click", () => Hark.api("shoutout", { id: h.id }).then((s) => { showState(s); setStatus("✓ " + h.raider + " ajouté à la file des shoutouts", "ok"); }).catch((e) => setStatus(e.message, "err")));
  return el("div", { class: "rd-row" }, [el("span", { class: "n", text: when }), el("b", { class: "grow", text: h.raider }), el("span", { text: nf.format(h.viewers) + " viewers" }),
    h.fois > 1 ? el("span", { class: "rd-badge", text: h.fois + " raids" }) : "", so, back]);
}
Hark.api("history").then((h) => {
  $("fideles").replaceChildren(...(h.fideles.length ? [el("p", { class: "help", text: "Fidèles : " + h.fideles.map((f) => `${f.raider} (${f.fois})`).join(" · ") })] : []));
  $("history").replaceChildren(...(h.received.length ? h.received.map(received) : [el("p", { class: "help", text: "Pas encore de raid." })]));
}).catch(() => {});
