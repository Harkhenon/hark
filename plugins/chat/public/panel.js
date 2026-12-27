// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Chat » du panel.
const CHAT_THEMES = window.CHAT_THEMES || {};

document.querySelectorAll(".short-url").forEach((c) => { c.textContent = "http://localhost:" + location.port + "/chat"; });

const frame = document.getElementById("chat-frame");

HarkForms.mount({
  form: document.getElementById("form"),
  status: document.getElementById("status"),
  collapsible: true, // un menu déroulant par groupe de réglages
  previews: () => [frame],
  // Choix d'un thème : applique sa police et ses couleurs, puis redessine le formulaire.
  onChange(settings, key) {
    if (key !== "theme" || !CHAT_THEMES[settings.theme]) return false;
    const { label, ...preset } = CHAT_THEMES[settings.theme];
    Object.assign(settings, preset);
    return true;
  },
  schema: [
    { legend: "Général", open: true, fields: [
      { box: "Chaîne lue", fields: [
        { key: "channel", label: "Chaîne", type: "text", help: "Vide = la chaîne du compte Twitch connecté" },
        { key: "hide", label: "Pseudos masqués", type: "text", help: "Séparés par des virgules : nightbot, streamelements" },
        { key: "hideExcluded", label: "Masquer aussi les bots et pseudos exclus", type: "checkbox", help: "La liste commune à tous les outils : Paramètres › Connexions" },
      ]},
      { box: "Messages", fields: [
        { key: "affichage", type: "lines", lines: [
          { toggle: { key: "fade", off: 0, on: 30 }, text: "Les messages disparaissent au bout de {fade} secondes", inputs: { fade: { min: 1, max: 300 } } },
          { text: "Afficher {max} messages dans le chat", inputs: { max: { min: 1, max: 50 } } },
          { toggle: "fadeOldest", text: "Quand la liste est pleine, le message le plus ancien passe à {fadeOldestOpacity} % d'opacité avant de partir",
            inputs: { fadeOldestOpacity: { min: 0, max: 100 } } },
          { toggle: "hideCmd", text: "Masquer les commandes !xxx" },
        ] },
      ]},
    ]},
    { legend: "Thème et disposition", fields: [
      { box: "Thème", fields: [
        { key: "theme", label: "Thème", type: "select", options: Object.entries(CHAT_THEMES).map(([k, t]) => [k, t.label]),
          help: "Choisir un thème remplace la police, les couleurs et le fond ci-dessous (tu peux ensuite les retoucher)." },
      ]},
      { box: "Disposition", fields: [
        { key: "layout", label: "Disposition", type: "select", options: [
          ["bottom", "Colonne, le plus récent en bas"],
          ["top", "Colonne, le plus récent en haut"],
          ["horizontal", "Bandeau horizontal (une ligne)"],
        ]},
        { key: "bubbleWidth", label: "Largeur des bulles", type: "select", showIf: s => s.layout !== "horizontal",
          options: [["full", "Toute la largeur"], ["fit", "Ajustée au message"]] },
        { key: "align", label: "Alignement", type: "select", showIf: s => s.layout !== "horizontal",
          options: [["left", "Gauche"], ["center", "Centré"], ["right", "Droite"]] },
      ]},
      { box: "Pseudo", fields: [
        { key: "nameLayout", label: "Position du pseudo", type: "select",
          options: [
            ["inline", "Sur la même ligne que le message"],
            ["above", "Au-dessus du message (dans la bulle)"],
            ["tab", "Onglet sur le bord de la bulle"],
            ["outside", "Au-dessus de la bulle (dehors)"],
          ],
          help: "« Onglet » rend mieux avec un fond de pseudo (section Pseudos)." },
        { key: "nameOffsetX", label: "Décalage horizontal (px)", type: "range", min: -100, max: 300,
          showIf: s => s.nameLayout === "tab" || s.nameLayout === "outside",
          help: "Depuis le bord de l'alignement choisi, vers l'intérieur de la bulle" },
        { key: "nameOffsetY", label: "Décalage vertical (px)", type: "range", min: -40, max: 40,
          showIf: s => s.nameLayout === "tab" || s.nameLayout === "outside",
          help: "Négatif = plus haut, positif = plus bas" },
      ]},
      { box: "Animation", fields: [
        { key: "animation", label: "Animation d'arrivée", type: "checkbox" },
        { key: "entryAnimation", label: "Type d'animation", type: "select", showIf: s => s.animation, options: [
          ["slide-left", "Glisse depuis la gauche"], ["slide-right", "Glisse depuis la droite"],
          ["slide-up", "Monte depuis le bas"], ["fade", "Fondu"], ["pop", "Pop (zoom)"],
        ]},
      ]},
      { key: "urlHelp", type: "info", wide: true,
        help: "Par scène : ajoute à l'URL de la source OBS ?theme=neon&layout=horizontal… " +
          "Paramètres : theme (classique, minimal, verre, neon, clair, twitch, retro, bd), layout (bottom, top, horizontal), " +
          "align (left, center, right), width (full, fit), name (inline, above, tab, outside), anim (slide-left, slide-right, slide-up, fade, pop, none). " +
          "Ils remplacent les réglages ci-dessus pour cette source uniquement." },
    ]},
    { legend: "Texte des messages", fields: [
      { box: "Police", fields: [
        { key: "fontFamily", label: "Police", type: "font" },
        { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox", help: "À cocher pour une police non installée sur le PC (Poppins, Bebas Neue…)" },
        { key: "fontSize", label: "Taille du texte (px)", type: "range", min: 10, max: 96 },
      ]},
      { box: "Couleur", fields: [
        { key: "textColor", label: "Couleur du texte", type: "color", gradient: true },
        { key: "textShadow", label: "Ombre du texte", type: "checkbox" },
      ]},
    ]},
    { legend: "Pseudos", fields: [
      { box: "Texte du pseudo", fields: [
        { key: "nameSize", label: "Taille des pseudos (px)", type: "range", min: 10, max: 96 },
        { key: "nameBold", label: "Pseudos en gras", type: "checkbox" },
        { key: "twitchColors", label: "Couleurs Twitch des viewers", type: "checkbox", help: "Décoche pour utiliser une couleur unique" },
        { key: "nameColor", label: "Couleur unique", type: "color", gradient: true, showIf: s => !s.twitchColors },
      ]},
      { box: "Fond", fields: [
        { key: "nameBg", label: "Fond derrière le pseudo", type: "checkbox", help: "Englobe les badges et le pseudo" },
        { key: "nameBgMode", label: "Couleur du fond", type: "select", showIf: s => s.nameBg,
          options: [
            ["user", "Couleur du pseudo du viewer"],
            ["role", "Couleur du rang (streamer, modo, VIP, sub)"],
            ["custom", "Couleur choisie (la même pour tous)"],
          ],
          help: "Couleur du rang : celle des badges (section Badges) ; un viewer sans rang garde la couleur de son pseudo." },
        { key: "nameBgColor", label: "Couleur choisie", type: "color", gradient: true, showIf: s => s.nameBg && s.nameBgMode === "custom" },
        { key: "nameBgTextMode", label: "Texte du pseudo", type: "select", showIf: s => s.nameBg,
          options: [
            ["auto", "Noir ou blanc selon le fond (automatique)"],
            ["fixed", "Couleur fixe"],
            ["viewer", "Couleur du viewer (fond choisi uniquement)"],
          ] },
        { key: "nameBgTextColor", label: "Couleur fixe", type: "color", gradient: true, showIf: s => s.nameBg && s.nameBgTextMode === "fixed" },
        { key: "nameBgOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100, showIf: s => s.nameBg },
        { key: "nameBgRadius", label: "Arrondi du fond (px)", type: "range", min: 0, max: 60, showIf: s => s.nameBg,
          help: "Au maximum, le fond devient une pastille aux bords ronds" },
      ]},
    ]},
    { legend: "Bulles", fields: [
      { box: "Fond", fields: [
        { key: "bgColor", label: "Couleur de fond", type: "color", gradient: { mode: "bgMode", second: "bgColor2", angle: "bgAngle" } },
        { key: "bgOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100 },
      ]},
      { box: "Forme", fields: [
        { key: "radius", label: "Arrondi (px)", type: "range", corners: true, min: 0, max: 40 },
        { key: "gap", label: "Espace entre messages (px)", type: "range", min: 0, max: 40 },
      ]},
    ]},
    { legend: "Badges", fields: [
      { box: "Affichage", fields: [
        { key: "showBadges", label: "Afficher les badges", type: "checkbox" },
        { key: "badgeImages", label: "Vrais badges Twitch", type: "checkbox", showIf: s => s.showBadges,
          help: "Images officielles : abos personnalisés selon l'ancienneté, bits, Prime, fondateur… Les couleurs ci-dessous servent quand l'image n'est pas disponible." },
      ]},
      { box: "Couleurs", fields: [
        { key: "badgeBroadcaster", label: "Streamer", type: "color", gradient: true, showIf: s => s.showBadges },
        { key: "badgeModerator", label: "Modo", type: "color", gradient: true, showIf: s => s.showBadges },
        { key: "badgeVip", label: "VIP", type: "color", gradient: true, showIf: s => s.showBadges },
        { key: "badgeSubscriber", label: "Sub", type: "color", gradient: true, showIf: s => s.showBadges },
      ]},
    ]},
    { legend: "Effets Twitch", fields: [
      { box: "Messages", fields: [
        { key: "highlightEnabled", label: "Messages mis en avant", type: "checkbox", help: "Récompense de points de chaîne « Mettre mon message en avant »" },
        { key: "highlightColor", label: "Couleur mise en avant", type: "color", gradient: true, showIf: s => s.highlightEnabled },
        { key: "firstMsgEnabled", label: "Signaler un premier message", type: "checkbox" },
        { key: "firstMsgColor", label: "Couleur premier message", type: "color", gradient: true, showIf: s => s.firstMsgEnabled },
        { key: "showReplies", label: "Afficher les réponses", type: "checkbox", help: "Ligne « ↪ pseudo : message » au-dessus d'une réponse" },
        { key: "animatedMessages", label: "Messages animés", type: "checkbox",
          help: "Effets de message payés en bits, imités (Twitch ne fournit pas ses animations)" },
      ]},
      { box: "Emotes et images", fields: [
        { key: "giantEmotes", label: "Emotes géantes", type: "checkbox", help: "Power-up « emote géante »" },
        { key: "giantScale", label: "Taille (× normale)", type: "range", min: 2, max: 6, step: 0.5, showIf: s => s.giantEmotes },
        { key: "cheermotes", label: "Images des cheers", type: "checkbox", help: "Cheer100 remplacé par l'emote animée et le montant en couleur" },
        { key: "showGifs", label: "GIF du chat", type: "checkbox", help: "GIF envoyés par les viewers via Twitch" },
      ]},
    ]},
    { legend: "Emotes externes", fields: [
      { box: "Emotes des autres services", fields: [
        { key: "emotes7tv", label: "7TV", type: "checkbox" },
        { key: "emotesBttv", label: "BetterTTV", type: "checkbox" },
        { key: "emotesFfz", label: "FrankerFaceZ", type: "checkbox",
          help: "Emotes globales + celles de la chaîne. Rechargées à l'ouverture du chat (relance la source OBS après en avoir ajouté)." },
      ]},
    ]},
    { legend: "Événements dans le chat", fields: [
      { box: "Événements", fields: [
        { key: "showEvents", label: "Subs, resubs, gifts, raids", type: "checkbox" },
        { key: "eventColor", label: "Couleur des événements", type: "color", gradient: true, showIf: s => s.showEvents },
      ]},
      { box: "Annonces", fields: [
        { key: "showAnnouncements", label: "Annonces (/announce)", type: "checkbox", help: "Gardent la couleur choisie sur Twitch (bleu, vert, orange, violet)" },
      ]},
    ]},
    { legend: "CSS personnalisé", fields: [
      { box: "CSS", fields: [
        { key: "customCss", type: "textarea", wide: true, placeholder: ".name { text-transform: uppercase; }",
          help: "Ajouté après les styles du chat. Classes : .msg, .name, .text, .badge, .badge-img, .emote, .action, .highlight, .first, .reply, .notice, .notice-title, .cheermote, .emote.third, .chat-gif, .fx (.fx-simmer, .fx-rainbow-eclipse, .fx-cosmic-abyss, .fx-generic)" },
      ]},
    ]},
  ],
});

// L'aperçu reproduit la taille de la source OBS, réduite pour tenir dans la colonne.
const stage = document.getElementById("chat-stage");
const srcW = document.getElementById("src-w");
const srcH = document.getElementById("src-h");
function fitChat() {
  const w = Math.max(100, Number(srcW.value) || 800);
  const h = Math.max(100, Number(srcH.value) || 1000);
  // Aperçu entier dans la colonne : réduit en largeur et en hauteur, jamais agrandi. Sur une moitié d'écran, la colonne
  // prend la taille de son contenu : la hauteur permise est sa hauteur maximale (sinon l'aperçu rétrécirait sans fin).
  const column = stage.closest(".previews");
  const cs = getComputedStyle(column);
  const height = cs.maxHeight !== "none" ? parseFloat(cs.maxHeight) - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) : column.clientHeight;
  const room = Math.max(220, height - stage.previousElementSibling.offsetHeight - (stage.nextElementSibling?.offsetHeight || 0) - 12);
  const scale = Math.min(stage.clientWidth / w, room / h, 1);
  frame.style.width = w + "px";
  frame.style.height = h + "px";
  frame.style.transform = `translateX(${Math.max(0, (stage.clientWidth - w * scale) / 2)}px) scale(${scale})`;
  stage.style.height = Math.round(h * scale) + "px";
  try { localStorage.setItem("chat-src", JSON.stringify([w, h])); } catch {}
}
try {
  const [w, h] = JSON.parse(localStorage.getItem("chat-src") || "null") || [];
  if (w) srcW.value = w;
  if (h) srcH.value = h;
} catch {}
srcW.addEventListener("input", fitChat);
srcH.addEventListener("input", fitChat);
new ResizeObserver(fitChat).observe(stage);
window.addEventListener("resize", fitChat);
