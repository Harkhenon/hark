// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Réglages du plugin Fin de live : générique (animation, sections à ranger), musique, style, messages, OBS.

const el = HarkForms.el;
const $ = (id) => document.getElementById(id);
const frame = $("frame");

// Sections du générique (même liste que credits.html) et ce qu'elles montrent.
const SECTIONS = [
  ["follows", "Nouveaux followers", "💜", "pseudos"], ["subs", "Abonnés", "⭐", "pseudos et mois"], ["gifts", "Subs offerts", "🎁", "qui en a offert, combien"],
  ["bits", "Bits", "💎", "du plus généreux au moins"], ["raids", "Raids", "🚀", "chaîne et viewers"], ["first", "Premiers arrivés", "🥇", "les 3 premiers à écrire"],
  ["top", "Top chatteurs", "💬", "les 3 qui ont le plus écrit"], ["chatters", "Dans le chat", "", "tous ceux qui ont écrit"],
  ["rewards", "Récompenses", "🏆", "les plus utilisées"], ["counters", "Compteurs", "🔢", "outil Compteurs : ce qui a été compté"],
  ["polls", "Sondages", "🗳️", "outil Sondages : questions et gagnants"],
  ["stats", "En chiffres", "📊", "durée, messages, pic de spectateurs…"],
].map(([id, label, emoji, what]) => ({ id, label, emoji, what }));
function sectionsOf(s) {
  const out = [];
  for (const x of Array.isArray(s.sections) ? s.sections : []) {
    const d = SECTIONS.find((y) => y.id === x?.id);
    if (d && !out.some((o) => o.id === d.id)) out.push({ id: d.id, label: x.label ?? d.label, emoji: x.emoji ?? d.emoji, show: x.show !== false });
  }
  for (const d of SECTIONS) if (!out.some((o) => o.id === d.id)) out.push({ id: d.id, label: d.label, emoji: d.emoji, show: true });
  return out;
}

// Éditeur des sections : case, emoji, nom, glisser pour ranger.
function sectionsEditor(api) {
  const list = el("ul", { class: "sec-list" });
  let dragIdx = null;
  const commit = (secs) => {
    api.settings.sections = secs;
    api.pushPreviews();
    api.setStatus("Modifications en cours…");
    clearTimeout(commit.t);
    commit.t = setTimeout(api.save, 350);
  };
  function render() {
    const secs = sectionsOf(api.settings);
    list.replaceChildren(...secs.map((s, i) => {
      const show = el("input", { type: "checkbox", title: "Afficher cette section", "aria-label": "Afficher : " + s.label, "data-names": "Afficher" });
      show.checked = s.show;
      const emoji = el("input", { type: "text", class: "emoji", maxlength: 8, title: "Emoji (vide : aucun)", "aria-label": "Emoji : " + s.label, "data-names": "Emoji" });
      emoji.value = s.emoji;
      const label = el("input", { type: "text", class: "label", maxlength: 40, title: "Nom de la section", "aria-label": "Nom de la section" });
      label.value = s.label;
      // Au clavier ou sans glisser : le bouton garde la main après le déplacement.
      const move = (dir) => {
        const b = el("button", { type: "button", class: "btn icon", text: dir < 0 ? "↑" : "↓", title: dir < 0 ? "Monter" : "Descendre", "aria-label": (dir < 0 ? "Monter : " : "Descendre : ") + s.label, "data-names": dir < 0 ? "Monter" : "Descendre" });
        b.disabled = !secs[i + dir];
        b.addEventListener("click", () => {
          [secs[i], secs[i + dir]] = [secs[i + dir], secs[i]];
          commit(secs);
          render();
          const [up, down] = list.children[i + dir].querySelectorAll("button");
          const same = dir < 0 ? up : down;
          (same.disabled ? (dir < 0 ? down : up) : same).focus();
        });
        return b;
      };
      const what = SECTIONS.find((d) => d.id === s.id).what;
      const li = el("li", { class: "sec-row" + (s.show ? "" : " off"), draggable: "true" }, [el("span", { class: "sec-grip", text: "⋮⋮" }), show, emoji, label, el("span", { class: "sec-what", text: what }), move(-1), move(1)]);
      const edit = (patch) => { secs[i] = { ...secs[i], ...patch }; commit(secs); };
      show.addEventListener("change", () => { li.classList.toggle("off", !show.checked); edit({ show: show.checked }); });
      emoji.addEventListener("input", () => edit({ emoji: emoji.value.trim() }));
      label.addEventListener("input", () => {
        edit({ label: label.value });
        for (const n of li.querySelectorAll("[data-names]")) n.setAttribute("aria-label", n.dataset.names + " : " + label.value);
      });
      // Pas de glisser depuis un champ de texte (sélection du texte).
      for (const input of [emoji, label]) { input.addEventListener("mousedown", () => { li.draggable = false; }); input.addEventListener("blur", () => { li.draggable = true; }); }
      li.addEventListener("dragstart", (e) => { dragIdx = i; li.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
      li.addEventListener("dragend", () => { dragIdx = null; li.classList.remove("dragging"); clear(); });
      li.addEventListener("dragover", (e) => {
        if (dragIdx === null || dragIdx === i) return;
        e.preventDefault();
        clear();
        li.classList.add(e.offsetY > li.offsetHeight / 2 ? "drop-after" : "drop-before");
      });
      li.addEventListener("drop", (e) => {
        e.preventDefault();
        if (dragIdx === null) return;
        let to = i + (e.offsetY > li.offsetHeight / 2 ? 1 : 0);
        if (dragIdx < to) to--;
        const [moved] = secs.splice(dragIdx, 1);
        secs.splice(to, 0, moved);
        commit(secs);
        render();
      });
      return li;
    }));
  }
  const clear = () => list.querySelectorAll(".drop-before,.drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
  const reset = el("button", { type: "button", class: "btn", text: "Ordre et noms d'origine" });
  reset.addEventListener("click", () => { commit(SECTIONS.map(({ id, label, emoji }) => ({ id, label, emoji, show: true }))); render(); });
  render();
  return el("div", {}, [el("div", { class: "help", text: "Glisse une ligne, ou utilise ↑ et ↓, pour changer l'ordre. Une section vide n'apparaît pas." }), list,
    el("div", { class: "buttons", style: "margin-top:8px" }, [reset])]);
}

const VARS = ["follows", "subs", "bits", "raids", "chatters", "messages", "duree", "pic", "top"];
const PAGED = (s) => ["pages", "mur", "cartes"].includes(s.anim);
const sceneOptions = (scenes, ...saved) => [["", "— aucune —"], ...[...new Set([...scenes, ...saved.filter(Boolean)])].map((n) => [n, n])];

(async () => {
  const [{ settings }, scenes] = await Promise.all([Hark.settings(), Hark.api("scenes").catch(() => [])]);
  const opts = sceneOptions(scenes, settings.autoScene, settings.endScene);
  HarkForms.mount({
    form: $("form"),
    status: $("status"),
    collapsible: true,
    previews: () => [frame],
    schema: [
      { legend: "Générique", open: true, fields: [
        { key: "title", label: "Titre", type: "text" },
        { key: "subtitle", label: "Sous-titre", type: "text" },
        { key: "anim", label: "Animation", type: "select", options: [
          ["defilement", "Défilement vertical"], ["pages", "Pages : une section à la fois"], ["mur", "Mur de noms"],
          ["cartes", "Cartes avec avatars"], ["bandeau", "Bandeau horizontal"]] },
        { key: "transition", label: "Passage d'une page à l'autre", type: "select", options: [["fondu", "Fondu"], ["glisse", "Glissé"]], showIf: PAGED },
        { key: "pageSeconds", label: "Durée d'une page (secondes)", type: "range", min: 2, max: 20, showIf: PAGED,
          help: "Au moins : une page reste plus longtemps s'il lui faut plus de temps pour afficher tous ses noms." },
        { key: "speed", label: "Vitesse (pixels par seconde)", type: "range", min: 15, max: 300, showIf: (s) => !PAGED(s) },
        { key: "tickerPos", label: "Position du bandeau", type: "select", options: [["bas", "En bas"], ["haut", "En haut"]], showIf: (s) => s.anim === "bandeau" },
        { key: "typewriter", label: "Machine à écrire pour les titres", type: "checkbox", showIf: (s) => s.anim !== "bandeau" },
        { key: "endAction", label: "À la fin", type: "select", options: [["boucle", "Recommencer en boucle"], ["arret", "S'arrêter sur la fin"], ["masquer", "Disparaître en fondu"]] },
      ]},
      { legend: "Sections", fields: [], footer: sectionsEditor },
      { legend: "Musique", fields: [
        { key: "music", label: "Musique de fond", type: "media", accept: "audio/*", help: "Jouée pendant le générique, en boucle. Vide : aucune." },
        { key: "musicVolume", label: "Volume (%)", type: "range", min: 0, max: 100, showIf: (s) => !!s.music },
        { key: "musicFade", label: "Fondu de fin (secondes)", type: "range", min: 0, max: 20, showIf: (s) => !!s.music,
          help: "La musique baisse et s'arrête avec la fin du générique (sauf en boucle)." },
      ]},
      { legend: "OBS", fields: [
        { key: "autoScene", label: "Relancer le générique quand OBS passe sur la scène", type: "select", options: opts },
        { key: "endScene", label: "Puis, à la fin du générique, passer sur la scène", type: "select", options: opts, showIf: (s) => s.endAction !== "boucle",
          help: "Chaque version peut avoir la sienne. Il faut aussi cocher « Autoriser les outils à piloter OBS » (accueil → Connexions → OBS)." },
        ...(scenes.length ? [] : [{ type: "info", key: "noObs", help: "OBS n'est pas connecté : la liste des scènes est vide pour l'instant." }]),
      ]},
      { legend: "Style", fields: [
        { key: "fontFamily", label: "Police", type: "font" },
        { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
        { key: "titleSize", label: "Taille du titre (px)", type: "range", min: 24, max: 160 },
        { key: "textSize", label: "Taille du texte (px)", type: "range", min: 14, max: 80 },
        { key: "headingColor", label: "Couleur des titres", type: "color", gradient: true },
        { key: "textColor", label: "Couleur du texte", type: "color", gradient: true },
        { key: "bgColor", label: "Couleur du fond", type: "color", gradient: true, help: "En bandeau : le fond du bandeau." },
        { key: "bgOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100 },
        { key: "customCss", label: "CSS personnalisé", type: "textarea", wide: true,
          help: "Classes : .roll, .page, .wall, .cards, .card, .ticker, h1, .sub, h2, .names, .stats, .typing" },
      ]},
      { legend: "Messages dans le chat", fields: [
        { key: "thanksEnabled", label: "Remercier quand le live s'arrête", type: "checkbox" },
        { key: "thanksText", label: "Message", type: "textarea", wide: true, showIf: (s) => s.thanksEnabled, vars: VARS,
          help: "Variables : {follows}, {subs}, {bits}, {raids}, {chatters} (viewers qui ont écrit), {messages}, {duree}, {pic} (spectateurs au plus haut), {top} (celui qui a le plus écrit). Conditions : {si follows}…{sinon}…{fin}" },
        { key: "raidOutEnabled", label: "Écrire un message quand tu lances un raid", type: "checkbox" },
        { key: "raidOutText", label: "Message de raid", type: "textarea", wide: true, showIf: (s) => s.raidOutEnabled, vars: [...VARS, "cible", "viewers"],
          help: "Mêmes variables, plus {cible} (la chaîne raidée) et {viewers} (le nombre de personnes). L'outil Raids écrit déjà un message quand tu lances un raid depuis Hark! : garde un seul des deux." },
      ]},
    ],
  });
})();

// Aperçu : exemple (noms fictifs) ou live en cours. Par défaut, l'exemple tant que le live est vide.
let pv = null;
function setPreview(mode) {
  pv = mode;
  frame.src = "credits.html?preview=" + mode;
  document.querySelectorAll("[data-pv]").forEach((b) => b.classList.toggle("on", b.dataset.pv === mode));
}
document.querySelectorAll("[data-pv]").forEach((b) => b.addEventListener("click", () => setPreview(b.dataset.pv)));

const recapBox = $("recap");
function showRecap(d) {
  const bits = d.bits.reduce((n, b) => n + b.amount, 0);
  const since = d.startedAt ? new Date(d.startedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—";
  recapBox.textContent = `Depuis le ${since}${d.duration ? ` (${d.duration})` : ""}${d.endedAt ? ", terminé" : ""} : ${d.follows.length} follows, ${d.subs.length} abonnements, `
    + `${d.gifts.reduce((n, g) => n + (g.count || 1), 0)} subs offerts, ${bits} bits, ${d.raids.length} raids, ${d.messages} messages de ${d.chatterCount} viewers.`;
  if (!pv) setPreview(d.follows.length || d.subs.length || d.chatterCount || d.bits.length || d.raids.length ? "live" : "1");
}
Hark.on("recap", showRecap);
Hark.api("recap").then(showRecap).catch((e) => { recapBox.textContent = e.message; setPreview("1"); });
$("restart").addEventListener("click", () => Hark.api("restart", {}));
$("reset").addEventListener("click", async () => {
  if (confirm("Effacer le récap du live en cours ?")) showRecap(await Hark.api("reset", {}));
});
