// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Badges Twitch » du panel : style commun des cartes, réglages de chaque badge,
// compte à rebours, réseaux sociaux, et adresses des sources OBS.
const { el } = HarkForms;

const SOURCES = [
  ["follower.html", "Dernier follower", 520, 140],
  ["subscriber.html", "Dernier abonné", 520, 140],
  ["viewers.html", "Spectateurs", 420, 140],
  ["followers.html", "Followers", 420, 160],
  ["subscribers.html", "Abonnés", 420, 160],
  ["new-followers.html", "Nouveaux followers", 420, 140],
  ["uptime.html", "Temps de live", 420, 150],
  ["stream.html", "Infos du stream", 700, 170],
  ["clock.html", "Horloge", 420, 150],
  ["countdown.html", "Compte à rebours", 460, 150],
  ["text.html", "Texte libre", 600, 150],
  ["socials.html", "Réseaux sociaux", 600, 140],
];

const NETWORKS = [
  ["twitch", "Twitch"], ["youtube", "YouTube"], ["x", "X (Twitter)"], ["instagram", "Instagram"], ["tiktok", "TikTok"],
  ["discord", "Discord"], ["bluesky", "Bluesky"], ["kick", "Kick"], ["facebook", "Facebook"], ["threads", "Threads"], ["site", "Site web"],
];

const POSITIONS = [["top", "Au-dessus de la valeur"], ["bottom", "En dessous de la valeur"]];

// Titre + icône, communs à chaque badge.
const labelIcon = (key, labelHelp) => [
  { key: key + "Label", label: "Titre", type: "text", help: labelHelp || "Vide = pas de titre" },
  { key: key + "Icon", label: "Icône (emoji)", type: "text" },
];

async function copy(text, api) {
  try {
    await navigator.clipboard.writeText(text);
    api.setStatus("✓ Adresse copiée : colle-la dans une source « Navigateur » d'OBS", "ok");
  } catch {
    api.setStatus("Copie impossible : sélectionne l'adresse à la main", "err");
  }
}

function sourcesList(api) {
  return el("div", { class: "sources" }, SOURCES.map(([page, name, w, h]) => {
    const url = location.origin + Hark.base + "/" + page;
    const b = el("button", { type: "button", class: "btn", text: "Copier" });
    b.addEventListener("click", () => copy(url, api));
    return el("div", { class: "source" }, [
      el("b", {}, [name + " ", el("small", { text: `${w} × ${h}` })]),
      b,
      el("code", { text: url }),
    ]);
  }));
}

function testButtons(api) {
  const make = (label, type) => {
    const b = el("button", { type: "button", class: "btn", text: label });
    b.addEventListener("click", async () => {
      try {
        await Hark.api("test", { type });
        api.setStatus("✓ Pseudo de test affiché 15 s dans OBS, puis le vrai revient", "ok");
      } catch (err) {
        api.setStatus("Erreur : " + err.message, "err");
      }
    });
    return b;
  };
  const refresh = el("button", { type: "button", class: "btn", text: "Actualiser les chiffres" });
  refresh.addEventListener("click", async () => {
    try {
      await Hark.api("refresh", {});
      api.setStatus("✓ Chiffres demandés à Twitch, mis à jour dans quelques secondes", "ok");
    } catch (err) {
      api.setStatus("Erreur : " + err.message, "err");
    }
  });
  return el("div", { class: "buttons" }, [make("Simuler un follow", "follower"), make("Simuler un sub", "subscriber"), refresh]);
}

// --- Compte à rebours : boutons et état en direct ---------------------------------------------

function countdownControls(api) {
  const time = el("strong", { text: "—" });
  const label = el("span", { text: "" });
  let cd = { status: "idle" };
  const btn = (text, action, extra = {}, cls = "btn") => {
    const b = el("button", { type: "button", class: cls, text });
    b.addEventListener("click", async () => {
      try {
        if (action === "start") await api.save(); // la durée ou l'heure choisie juste avant
        cd = await Hark.api("countdown", { action, ...extra });
        update();
        api.setStatus("✓ Compte à rebours : " + label.textContent.toLowerCase(), "ok");
      } catch (err) {
        api.setStatus("Erreur : " + err.message, "err");
      }
    });
    return b;
  };
  const start = btn("▶ Lancer", "start", {}, "btn primary");
  const pause = btn("⏸ Pause", "pause");
  const resume = btn("▶ Reprendre", "resume");
  const stop = btn("⏹ Arrêter", "stop", {}, "btn danger");
  const plus = btn("+1 min", "add", { minutes: 1 });
  const minus = btn("−1 min", "add", { minutes: -1 });

  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (ms) => {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600);
    return (h ? h + ":" : "") + pad(Math.floor((t % 3600) / 60)) + ":" + pad(t % 60);
  };
  function update() {
    const s = cd.status;
    label.textContent = { idle: "Arrêté", running: "En cours", paused: "En pause", done: "Terminé" }[s] || s;
    time.textContent = s === "running" ? fmt(Date.parse(cd.endsAt) - Date.now()) : s === "paused" ? fmt(cd.remaining) : s === "done" ? "00:00" : "—";
    start.textContent = s === "idle" ? "▶ Lancer" : "↺ Relancer";
    pause.hidden = s !== "running";
    resume.hidden = s !== "paused";
    plus.disabled = minus.disabled = !(s === "running" || s === "paused");
    stop.disabled = s === "idle";
  }
  Hark.on("state", (d) => { if (d && d.countdown) { cd = d.countdown; update(); } });
  Hark.api("state").then((d) => { cd = d.countdown; update(); }).catch(() => {});
  setInterval(update, 500);
  update();
  return el("div", {}, [
    el("div", { class: "cd-state" }, [time, label]),
    el("div", { class: "buttons" }, [start, pause, resume, stop, minus, plus]),
  ]);
}

// --- Réseaux sociaux : liste modifiable ---------------------------------------------------------

function socialsEditor(api) {
  const box = el("div", { class: "socials-editor" });
  const list = () => (Array.isArray(api.settings.socials) ? api.settings.socials : (api.settings.socials = []));
  const commit = () => {
    api.pushPreviews();
    api.setStatus("Modifications en cours…");
    clearTimeout(commit.timer);
    commit.timer = setTimeout(api.save, 350);
  };
  function draw() {
    const items = list();
    box.replaceChildren(...items.map((item, i) => {
      const select = el("select", {}, NETWORKS.map(([v, t]) => el("option", { value: v, text: t })));
      select.value = item.network;
      select.addEventListener("change", () => { item.network = select.value; commit(); });
      const input = el("input", { type: "text", value: item.handle || "", placeholder: item.network === "twitch" ? "Vide = ta chaîne" : "@pseudo ou adresse" });
      input.addEventListener("input", () => { item.handle = input.value; commit(); });
      const move = (dir, text) => {
        const b = el("button", { type: "button", class: "btn icon", text, title: dir < 0 ? "Monter" : "Descendre" });
        b.disabled = i + dir < 0 || i + dir >= items.length;
        b.addEventListener("click", () => { items.splice(i + dir, 0, items.splice(i, 1)[0]); draw(); commit(); });
        return b;
      };
      const del = el("button", { type: "button", class: "btn icon danger", text: "✕", title: "Retirer" });
      del.addEventListener("click", () => { items.splice(i, 1); draw(); commit(); });
      return el("div", { class: "social-row" }, [select, input, move(-1, "↑"), move(1, "↓"), del]);
    }));
    const add = el("button", { type: "button", class: "btn", text: "+ Ajouter un réseau" });
    add.disabled = items.length >= 12;
    add.addEventListener("click", () => { items.push({ network: "instagram", handle: "" }); draw(); commit(); });
    box.append(el("div", { class: "buttons" }, [add]));
  }
  draw();
  return box;
}

// --- Formulaire ------------------------------------------------------------------------------

HarkForms.mount({
  form: document.getElementById("form"),
  status: document.getElementById("status"),
  collapsible: true,
  previews: () => document.querySelectorAll(".stage iframe"),
  schema: [
    { legend: "Style des cartes", open: true, fields: [
      { key: "style", label: "Style", type: "select", options: [["carte", "Carte (barre de couleur)"], ["neon", "Néon"], ["hud", "HUD (coins coupés)"], ["pilule", "Pilule"], ["minimal", "Minimal (sans fond)"]] },
      { key: "accentColor", label: "Couleur d'accent", type: "color" },
      { key: "cardMode", label: "Type de fond", type: "select", options: [["solid", "Couleur unie"], ["gradient", "Dégradé"]], showIf: (s) => s.style !== "minimal" },
      { key: "cardColor", label: "Couleur du fond", type: "color", showIf: (s) => s.style !== "minimal" },
      { key: "cardColor2", label: "Deuxième couleur du dégradé", type: "color", showIf: (s) => s.style !== "minimal" && s.cardMode === "gradient" },
      { key: "cardAngle", label: "Direction du dégradé (°)", type: "range", min: 0, max: 360, step: 15, showIf: (s) => s.style !== "minimal" && s.cardMode === "gradient",
        help: "0 : de bas en haut · 90 : de gauche à droite · 180 : de haut en bas" },
      { key: "cardOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100, showIf: (s) => s.style !== "minimal" },
      { key: "radius", label: "Arrondi des coins (px)", type: "range", min: 0, max: 40, showIf: (s) => s.style === "carte" || s.style === "neon" },
      { key: "glow", label: "Halo lumineux", type: "checkbox" },
      { key: "showIcon", label: "Afficher les icônes", type: "checkbox" },
      { key: "animation", label: "Animations (arrivée, chiffres qui défilent)", type: "checkbox" },
      { key: "cardWidth", label: "Largeur", type: "select", options: [["auto", "Selon le contenu"], ["full", "Toute la largeur de la source"]] },
      { key: "align", label: "Alignement", type: "select", options: [["left", "Gauche"], ["center", "Centré"], ["right", "Droite"]] },
    ]},
    { legend: "Textes et police", fields: [
      { key: "labelPosition", label: "Position des titres", type: "select", options: POSITIONS },
      { key: "labelColor", label: "Couleur des titres", type: "color", gradient: true },
      { key: "labelSize", label: "Taille des titres (px)", type: "range", min: 8, max: 60 },
      { key: "labelUppercase", label: "Titres en majuscules", type: "checkbox" },
      { key: "nameColor", label: "Couleur des valeurs", type: "color", gradient: true },
      { key: "nameSize", label: "Taille des valeurs (px)", type: "range", min: 12, max: 100 },
      { key: "monoNumbers", label: "Chiffres à largeur fixe (ne bougent pas)", type: "checkbox" },
      { key: "showSub", label: "Afficher les lignes du dessous", type: "checkbox" },
      { key: "subColor", label: "Couleur des lignes du dessous", type: "color", gradient: true, showIf: (s) => s.showSub },
      { key: "subSize", label: "Taille des lignes du dessous (px)", type: "range", min: 8, max: 48, showIf: (s) => s.showSub },
      { key: "fontFamily", label: "Police", type: "font" },
      { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
    ]},
    { legend: "Sources OBS", fields: [
      { key: "sourcesHelp", type: "info", help: "Une source « Navigateur » par badge, avec la taille indiquée. Les réglages ci-dessous s'appliquent à toutes en direct." },
    ], footer: sourcesList },

    { legend: "💜 Dernier follower · ⭐ Dernier abonné", fields: [
      { key: "followerLabel", label: "Titre follow", type: "text", help: "Vide = pas de titre" },
      { key: "followerIcon", label: "Icône follow", type: "text" },
      { key: "subscriberLabel", label: "Titre sub", type: "text" },
      { key: "subscriberIcon", label: "Icône sub", type: "text" },
      { key: "testHelp", type: "info", help: "Le pseudo de test reste 15 s dans les badges et les fichiers texte (output/follower.txt, output/subscriber.txt), puis le vrai revient." },
    ], footer: testButtons },
    { legend: "👀 Spectateurs", fields: [
      ...labelIcon("viewers"),
      { key: "viewersHideOffline", label: "Masquer la carte hors live", type: "checkbox" },
    ]},
    { legend: "💜 Followers", fields: [
      ...labelIcon("followers"),
      { key: "followersGoal", label: "Objectif (0 = sans barre)", type: "number", min: 0 },
    ]},
    { legend: "⭐ Abonnés", fields: [
      ...labelIcon("subscribers"),
      { key: "subscribersCount", label: "Compter", type: "select", options: [["total", "Les abonnés"], ["points", "Les points d'abonnement (Tier 2 = 2, Tier 3 = 6)"]] },
      { key: "subscribersGoal", label: "Objectif (0 = sans barre)", type: "number", min: 0 },
      { key: "subsHelp", type: "info", help: "Twitch ne donne ce nombre qu'aux chaînes affiliées ou partenaires." },
    ]},
    { legend: "✨ Nouveaux followers", fields: [
      ...labelIcon("newFollowers"),
      { key: "newFollowersSub", label: "Ligne du dessous", type: "text" },
      { key: "newHelp", type: "info", help: "Compte les follows depuis la fin de ton dernier live (retrouvée grâce à tes rediffusions, puis retenue par Hark!). Repart de zéro à la fin de chaque live." },
    ]},
    { legend: "⏱️ Temps de live", fields: [
      ...labelIcon("uptime"),
      { key: "uptimeOnText", label: "Texte en live", type: "text" },
      { key: "uptimeOffText", label: "Texte hors live", type: "text" },
    ]},
    { legend: "🎮 Infos du stream", fields: [
      ...labelIcon("stream", "Vide = pas de titre (le titre du live est déjà la valeur)"),
      { key: "streamBoxArt", label: "Jaquette du jeu à la place de l'icône", type: "checkbox" },
    ]},
    { legend: "🕐 Horloge", fields: [
      ...labelIcon("clock"),
      { key: "clockSeconds", label: "Afficher les secondes", type: "checkbox" },
      { key: "clock12h", label: "Format 12 h (AM / PM)", type: "checkbox" },
      { key: "clockDate", label: "Date en dessous", type: "select", options: [["long", "Lundi 8 décembre 2026"], ["court", "08/12/2026"], ["aucune", "Pas de date"]] },
    ]},
    { legend: "⏳ Compte à rebours", fields: [
      ...labelIcon("countdown"),
      { key: "countdownMode", label: "Lancer pour", type: "select", options: [["duree", "Une durée"], ["heure", "Une heure précise"]] },
      { key: "countdownMinutes", label: "Durée (minutes)", type: "number", min: 0.5, max: 1440, step: 0.5, showIf: (s) => s.countdownMode !== "heure" },
      { key: "countdownTarget", label: "Heure de fin (ex. 21:00)", type: "text", showIf: (s) => s.countdownMode === "heure" },
      { key: "countdownSub", label: "Ligne du dessous", type: "text" },
      { key: "countdownEndText", label: "Texte à la fin", type: "text" },
    ], footer: countdownControls },
    { legend: "📝 Texte libre", fields: [
      ...labelIcon("text"),
      { key: "textValue", label: "Texte", type: "text", wide: true },
      { key: "textSub", label: "Ligne du dessous", type: "text", wide: true },
    ]},
    { legend: "🌐 Réseaux sociaux", fields: [
      { key: "socialsLabel", label: "Titre", type: "text", help: "Vide = pas de titre" },
      { key: "socialsMode", label: "Affichage", type: "select", options: [["rotation", "Un par un, en boucle"], ["liste", "Tous ensemble"]] },
      { key: "socialsInterval", label: "Durée de chaque réseau (s)", type: "range", min: 2, max: 30, showIf: (s) => s.socialsMode !== "liste" },
    ], footer: socialsEditor },

    { legend: "CSS personnalisé", fields: [
      { key: "customCss", type: "textarea", wide: true, placeholder: ".type-clock .b-value { letter-spacing: 2px; }",
        help: "Classes : .badge, .b-icon, .b-label, .b-value, .b-sub, .b-progress — et .type-viewers, .type-clock… pour cibler un seul badge, .style-neon… pour un style." },
    ]},
  ],
}).then(() => {
  // Ouvrir le groupe d'un badge fait défiler l'aperçu jusqu'à ce badge.
  const FOCUS = { "Dernier follower": "follower", "Spectateurs": "viewers", "Followers": "followers", "Abonnés": "subscribers",
    "Nouveaux followers": "newFollowers", "Temps de live": "uptime", "Infos du stream": "stream", "Horloge": "clock",
    "Compte à rebours": "countdown", "Texte libre": "text", "Réseaux sociaux": "socials" };
  document.getElementById("form").addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.open || !d.matches("details.hark-group")) return;
    const text = d.querySelector("summary").textContent;
    const key = Object.keys(FOCUS).find((k) => text.includes(k));
    const frame = document.querySelector(".gallery-stage iframe");
    if (key && frame) frame.contentWindow.postMessage({ type: "focus", badge: FOCUS[key] }, location.origin);
  }, true);
}).catch((err) => { document.getElementById("status").textContent = "Erreur : " + err.message; });
