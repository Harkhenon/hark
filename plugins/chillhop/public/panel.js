// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Chillhop » du panel : lecture (station, pause, volume, pré-écoute), sources OBS,
// style de l'overlay « Titre en cours », fichier texte et commande du chat.
const { el } = HarkForms;

const SOURCES = [
  ["player.html", "Lecteur (le son)", 400, 80, "coche « Contrôler l'audio via OBS »"],
  ["now-playing.html", "Titre en cours", 640, 160, ""],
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
  return el("div", { class: "sources" }, SOURCES.map(([page, name, w, h, note]) => {
    const url = location.origin + Hark.base + "/" + page;
    const b = el("button", { type: "button", class: "btn", text: "Copier" });
    b.addEventListener("click", () => copy(url, api));
    return el("div", { class: "source" }, [
      el("b", {}, [name + " ", el("small", { text: `${w} × ${h}` + (note ? " · " + note : "") })]),
      b,
      el("code", { text: url }),
    ]);
  }));
}

// --- Lecture : morceau en cours, pause, pré-écoute --------------------------------------------

function deck(api) {
  let state = null;
  let skew = 0;
  let monitorOn = false;
  const art = el("img", { alt: "" });
  const title = el("div", { class: "t", text: "Chargement…" });
  const artist = el("div", { class: "a", text: "" });
  const next = el("div", { class: "n", text: "" });
  const bar = el("progress", { max: "1", value: "0" });
  const toggle = el("button", { type: "button", class: "btn primary", text: "⏸ Pause" });
  const listen = el("button", { type: "button", class: "btn", text: "🎧 Écouter ici" });
  const monitor = el("iframe", { class: "monitor", title: "Pré-écoute", src: "player.html?monitor=1" });

  toggle.addEventListener("click", async () => {
    try {
      receive(await Hark.api("control", { action: state && state.playing ? "pause" : "play" }));
      api.settings.playing = state.playing;
      api.setStatus(state.playing ? "✓ Musique relancée dans OBS" : "✓ Musique en pause dans OBS (fondu)", "ok");
    } catch (err) { api.setStatus("Erreur : " + err.message, "err"); }
  });

  const sendMonitor = () => monitor.contentWindow && monitor.contentWindow.postMessage({ type: "monitor", on: monitorOn, volume: (Number(api.settings.volume) || 0) / 100 }, location.origin);
  listen.addEventListener("click", () => {
    monitorOn = !monitorOn;
    listen.textContent = monitorOn ? "🔇 Couper la pré-écoute" : "🎧 Écouter ici";
    monitor.classList.toggle("on", monitorOn);
    sendMonitor();
  });
  monitor.addEventListener("load", sendMonitor);
  deck.sendMonitor = sendMonitor;

  function draw() {
    const t = state && state.track;
    toggle.textContent = state && state.playing ? "⏸ Pause" : "▶ Lecture";
    if (!state) return;
    if (t) {
      title.textContent = t.title;
      artist.textContent = t.artists + " · " + state.station.name;
      if (t.image) art.src = t.image; else art.removeAttribute("src");
    } else {
      title.textContent = state.error || "Chargement du programme…";
      artist.textContent = state.station ? state.station.name : "";
      art.removeAttribute("src");
    }
    next.textContent = state.next ? "Ensuite : " + state.next.title + " — " + state.next.artists : "";
  }
  function tick() {
    const t = state && state.track;
    if (!t) { bar.value = 0; return; }
    bar.value = Math.min(1, Math.max(0, (Date.now() + skew - t.startTime) / (t.endTime - t.startTime)));
  }
  function receive(s) {
    if (!s) return;
    if (Number.isFinite(s.serverNow)) skew = s.serverNow - Date.now();
    state = s;
    draw();
    tick();
  }
  Hark.on("now", receive);
  Hark.api("now").then(receive).catch(() => {});
  setInterval(tick, 1000);

  return el("div", {}, [
    el("div", { class: "deck" }, [art, title, artist, next]),
    bar,
    el("div", { class: "buttons" }, [toggle, listen]),
    monitor,
  ]);
}

// --- Formulaire ------------------------------------------------------------------------------

(async () => {
  let stations = [];
  try { stations = await Hark.api("stations"); } catch { /* liste par défaut ci-dessous */ }
  const options = (stations.length ? stations : [{ id: 12355, name: "Chillhop Radio" }])
    .map((s) => [String(s.id), s.name + (s.description ? " — " + s.description : "")]);

  await HarkForms.mount({
    form: document.getElementById("form"),
    status: document.getElementById("status"),
    collapsible: true,
    previews: () => document.querySelectorAll(".np-stage iframe"),
    onChange: (s, key) => { if (key === "volume" && deck.sendMonitor) deck.sendMonitor(); },
    schema: [
      { legend: "🎧 Lecture", open: true, fields: [
        { key: "station", label: "Radio", type: "select", options },
        { key: "volume", label: "Volume (%)", type: "range", min: 0, max: 100 },
        { key: "fadeSeconds", label: "Fondu à la pause / reprise (s)", type: "range", min: 0, max: 10, step: 0.5 },
        { key: "playHelp", type: "info", help: "Les radios Chillhop sont synchronisées : tout le monde entend le même morceau au même moment. Après une pause, la musique reprend là où en est la radio." },
      ], footer: deck },
      { legend: "Sources OBS", fields: [
        { key: "sourcesHelp", type: "info", help: "Une source « Navigateur » par adresse. Pour le lecteur, coche « Contrôler l'audio via OBS » : la musique arrive dans le mixeur d'OBS, où tu peux régler son volume, la mettre en sourdine ou l'écouter au casque (Propriétés audio avancées → Monitoring)." },
      ], footer: sourcesList },

      { legend: "🎵 Titre en cours · style", fields: [
        { key: "style", label: "Style", type: "select", options: [["carte", "Carte (barre de couleur)"], ["neon", "Néon"], ["pilule", "Pilule"], ["vinyle", "Vinyle (pochette qui tourne)"], ["minimal", "Minimal (sans fond)"]] },
        { key: "accentColor", label: "Couleur d'accent", type: "color", gradient: true,
          help: "En dégradé : barre de côté, progression et égaliseur ; contours et halos gardent la 1re couleur" },
        { key: "cardColor", label: "Couleur du fond", type: "color", gradient: true, showIf: (s) => s.style !== "minimal" },
        { key: "cardOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100, showIf: (s) => s.style !== "minimal" },
        { key: "radius", label: "Arrondi des coins (px)", type: "range", corners: true, min: 0, max: 40, showIf: (s) => s.style !== "pilule" && s.style !== "minimal" },
        { key: "glow", label: "Halo lumineux", type: "checkbox" },
        { key: "animation", label: "Animation à chaque nouveau morceau", type: "checkbox" },
        { key: "cardWidth", label: "Largeur", type: "select", options: [["auto", "Selon le contenu"], ["full", "Toute la largeur de la source"]] },
        { key: "align", label: "Alignement", type: "select", options: [["left", "Gauche"], ["center", "Centré"], ["right", "Droite"]] },
      ]},
      { legend: "Contenu et affichage", fields: [
        { key: "showCover", label: "Pochette", type: "checkbox" },
        { key: "showLabel", label: "Titre au-dessus", type: "checkbox" },
        { key: "label", label: "Texte du titre", type: "text", showIf: (s) => s.showLabel },
        { key: "showStation", label: "Nom de la radio dans le titre", type: "checkbox" },
        { key: "showEq", label: "Égaliseur animé", type: "checkbox" },
        { key: "showProgress", label: "Barre de progression", type: "checkbox" },
        { key: "showTime", label: "Temps écoulé / durée", type: "checkbox", showIf: (s) => s.showProgress },
        { key: "showCredit", label: "Crédit Chillhop en dessous", type: "checkbox", help: "Le crédit demandé par Chillhop pour utiliser sa musique en live (voir « ⚖️ Droits »). Le garder à l'écran est le plus sûr." },
        { key: "creditText", label: "Texte du crédit", type: "text", wide: true, showIf: (s) => s.showCredit, help: "Par défaut : « Music provided by Chillhop Music - https://chillhop.com/creatorcred »." },
        { key: "marquee", label: "Faire défiler les titres trop longs (sinon « … »)", type: "checkbox" },
        { key: "display", label: "Afficher", type: "select", options: [["toujours", "Tout le temps"], ["changement", "Quelques secondes à chaque morceau"]] },
        { key: "popSeconds", label: "Durée d'affichage (s)", type: "range", min: 3, max: 60, showIf: (s) => s.display === "changement" },
        { key: "hideWhenPaused", label: "Masquer quand la musique est en pause", type: "checkbox" },
      ]},
      { legend: "Textes et police", fields: [
        { key: "labelColor", label: "Couleur du titre au-dessus", type: "color", gradient: true },
        { key: "labelSize", label: "Taille du titre au-dessus (px)", type: "range", min: 8, max: 40 },
        { key: "titleColor", label: "Couleur du morceau", type: "color", gradient: true },
        { key: "titleSize", label: "Taille du morceau (px)", type: "range", min: 12, max: 80 },
        { key: "artistColor", label: "Couleur de l'artiste", type: "color", gradient: true },
        { key: "artistSize", label: "Taille de l'artiste (px)", type: "range", min: 8, max: 60 },
        { key: "fontFamily", label: "Police", type: "font" },
        { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
      ]},
      { legend: "📄 Fichier texte et 💬 chat", fields: [
        { key: "textFormat", label: "output/chillhop.txt", type: "text", wide: true, help: "Pour une source « Texte (GDI+) ». Variables : {titre} {artiste} {station} {spotify}. Vide pendant les pauses." },
        { key: "chatEnabled", label: "Commande du chat", type: "checkbox" },
        { key: "chatCommand", label: "Commande", type: "text", showIf: (s) => s.chatEnabled },
        { key: "chatReply", label: "Réponse", type: "text", wide: true, showIf: (s) => s.chatEnabled, help: "Mêmes variables. Envoyée avec ton compte Twitch, en réponse au message." },
        { key: "chatPausedReply", label: "Réponse en pause", type: "text", wide: true, showIf: (s) => s.chatEnabled, help: "Vide = pas de réponse." },
        { key: "chatCooldown", label: "Délai entre deux réponses (s)", type: "range", min: 0, max: 120, showIf: (s) => s.chatEnabled },
      ]},
      { legend: "⚖️ Droits : crédit Chillhop", fields: [
        { key: "rightsHelp", type: "info", help: "La musique Chillhop n'est pas libre de droits : elle est utilisable en live si tu la crédites. Inscris-toi au Creators Program (chillhop.com/creators, gratuit), relie ta chaîne Twitch à ton compte Chillhop, et ajoute dans la description de ta chaîne : « Music provided by Chillhop Music - https://chillhop.com/creatorcred ». Le titre en cours à l'écran et !musique complètent ce crédit." },
      ]},
      { legend: "CSS personnalisé", fields: [
        { key: "customCss", type: "textarea", wide: true, placeholder: ".np-title { letter-spacing: 1px; }",
          help: "Classes : .np, .np-cover, .np-label, .np-eq, .np-title, .np-artist, .np-progress, .np-credit — et .style-vinyle… pour un style, .paused en pause." },
      ]},
    ],
  });
})().catch((err) => { document.getElementById("status").textContent = "Erreur : " + err.message; });
