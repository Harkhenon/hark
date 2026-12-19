// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Points de chaîne » : demandes à valider, statistiques du live, une carte par récompense (réglages Twitch,
// disponibilité, validation, chaîne d'actions), puis les réglages généraux et la carte à l'écran.
const { el } = HarkForms;
const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const listEl = $("list");
let obsInfo = { connected: false, scenes: [] };
let counters = [];
let deps = [];

const obsLoad = Hark.api("obs").catch(() => ({ connected: false, scenes: [] }));
obsLoad.then(async (o) => {
  const { settings } = await Hark.settings();
  const scenes = [...new Set([...(o.scenes || []), settings.pauseScene].filter(Boolean))];
  HarkForms.mount({
  form: $("form"),
  status: statusEl,
  collapsible: true,
  previews: () => [$("frame")],
  schema: [
    { legend: "Général", open: true, fields: [
      { key: "enabled", label: "Réagir aux récompenses", type: "checkbox" },
      { key: "pauseScene", label: "Scène « Pause »", type: "select", options: [["", "Aucune"], ...scenes.map((n) => [n, n])],
        help: "Sur cette scène, toutes les récompenses créées par Hark! sont mises en pause sur Twitch (reprise en la quittant)." },
      { key: "volume", label: "Volume des sons (%)", type: "range", min: 0, max: 100 },
      { key: "textColor", label: "Couleur des textes affichés au centre", type: "color", gradient: true },
    ]},
    { legend: "Carte « X a utilisé Y » à l'écran", open: true, fields: [
      { key: "cardFor", label: "Afficher la carte pour", type: "select", options: [["configurees", "Les récompenses qui ont une carte ici"], ["toutes", "Toutes les récompenses"], ["aucune", "Aucune (pas de carte)"]] },
      { key: "cardText", label: "Texte", type: "text", vars: ["user", "reward", "input", "cost", "fois"], showIf: (s) => s.cardFor !== "aucune" },
      { key: "cardPos", label: "Position", type: "select", options: [["bas-gauche", "En bas à gauche"], ["bas", "En bas au centre"], ["bas-droite", "En bas à droite"], ["haut-gauche", "En haut à gauche"], ["haut", "En haut au centre"], ["haut-droite", "En haut à droite"]], showIf: (s) => s.cardFor !== "aucune" },
      { key: "cardAnim", label: "Animation", type: "select", options: [["glisse", "Glissement"], ["zoom", "Zoom"], ["rebond", "Rebond"], ["fondu", "Fondu"]], showIf: (s) => s.cardFor !== "aucune" },
      { key: "cardSeconds", label: "Durée à l'écran (s)", type: "range", min: 2, max: 30, showIf: (s) => s.cardFor !== "aucune" },
      { key: "cardShowAvatar", label: "Avatar du viewer", type: "checkbox", showIf: (s) => s.cardFor !== "aucune" },
      { key: "cardShowCost", label: "Coût en points", type: "checkbox", showIf: (s) => s.cardFor !== "aucune" },
      { key: "cardShowInput", label: "Texte saisi par le viewer", type: "checkbox", showIf: (s) => s.cardFor !== "aucune" },
      { key: "cardBg", label: "Fond", type: "color", showIf: (s) => s.cardFor !== "aucune" },
      { key: "cardAccent", label: "Couleur d'accent (si la récompense n'a pas la sienne)", type: "color", showIf: (s) => s.cardFor !== "aucune" },
    ]},
  ],
  });
});

const STEP_TYPES = [
  ["chat", "💬 Message dans le chat"], ["obs", "🎬 Action OBS"], ["media", "🔊 Son / image / texte à l'écran"], ["wait", "⏱️ Attendre"],
  ["counter", "🔢 Compteur"], ["vote", "📊 Voter au sondage"], ["queue", "🎮 Rejoindre la file d'attente"], ["game", "🎲 Jouer à un jeu"],
];
const GAMES = [["roue", "🎡 Tourner la roue"], ["des", "🎲 Lancer les dés"], ["slot", "🎰 Machine à sous"], ["course", "🏁 Course d'animaux"], ["survie", "💀 Dernier survivant"], ["roulette", "🎯 Ouvrir la roulette"], ["tirage", "🎁 Participer au tirage au sort"], ["jetons", "🪙 Recevoir des jetons"]];
const STEP_DEP = { counter: "compteurs", vote: "sondages", queue: "file-attente", game: "jeux" };
const OBS_OPTIONS = [
  ["scene", "Passer sur la scène…"], ["show", "Afficher la source…"], ["hide", "Cacher la source…"], ["toggle", "Afficher / cacher la source…"],
  ["mute", "Couper le son de…"], ["unmute", "Rétablir le son de…"], ["togglemute", "Couper / rétablir le son de…"],
];
const newStep = (type) => ({ chat: { type, text: "" }, obs: { type, action: "scene", target: "", scene: "", duration: 10 }, media: { type, sound: "", image: "", text: "", seconds: 5 },
  wait: { type, seconds: 5 }, counter: { type, counter: counters[0]?.id || "", delta: 1 }, vote: { type, choice: "" }, queue: { type }, game: { type, game: "roue", tokens: 100 } }[type]);

let data = { list: [] };
let twitch = null;          // récompenses de la chaîne : null tant qu'elles ne sont pas chargées ou indisponibles
let canManage = false;
const norm = (t) => String(t || "").trim().toLowerCase();
let saveTimer = null;
const setStatus = (t, cls = "") => { statusEl.textContent = t; statusEl.className = "hark-status " + cls; };
const twOf = (r) => (twitch || []).find((x) => (r.twitchId ? x.id === r.twitchId : norm(x.title) === norm(r.reward)));

function datalist(id, values) {
  let l = document.getElementById(id);
  if (!l) { l = el("datalist", { id }); document.body.append(l); }
  l.replaceChildren(...values.map((v) => el("option", { value: v })));
}

async function saveNow() {
  clearTimeout(saveTimer);
  const saved = await Hark.api("rewards", data);
  saved.list.forEach((r, i) => { if (data.list[i]) { data.list[i].id = r.id; data.list[i].twitchId = r.twitchId; } });
}
function saveSoon() {
  setStatus("Modifications en cours…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await saveNow(); setStatus("✓ Récompenses enregistrées", "ok"); }
    catch (err) { setStatus("Erreur d'enregistrement : " + err.message, "err"); }
  }, 400);
}

function mediaInput(obj, key, accept, placeholder) {
  const input = el("input", { type: "text", value: obj[key], placeholder, spellcheck: "false" });
  input.addEventListener("input", () => { obj[key] = input.value; saveSoon(); });
  const file = el("input", { type: "file", accept, hidden: true });
  const pick = el("button", { type: "button", class: "btn icon", title: "Choisir un fichier sur le PC", "data-icon": "folder-open" });
  pick.addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    if (!file.files[0]) return;
    setStatus("Envoi de " + file.files[0].name + "…");
    try { const { url } = await Hark.media.upload(file.files[0]); input.value = obj[key] = url; saveSoon(); }
    catch (err) { setStatus("Envoi impossible : " + err.message, "err"); }
  });
  return el("div", { class: "rw-media" }, [input, pick, file]);
}
const num = (obj, key, attrs, after) => {
  const i = el("input", { type: "number", value: obj[key], ...attrs });
  i.addEventListener("input", () => { obj[key] = Number(i.value) || 0; saveSoon(); after?.(); });
  return i;
};
const text = (obj, key, attrs) => {
  const i = el(attrs?.textarea ? "textarea" : "input", { type: "text", spellcheck: "false", ...attrs, textarea: null });
  i.value = obj[key] ?? "";
  i.addEventListener("input", () => { obj[key] = i.value; saveSoon(); });
  return i;
};
const box = (label, obj, key, after) => {
  const c = el("input", { type: "checkbox" });
  c.checked = !!obj[key];
  c.addEventListener("change", () => { obj[key] = c.checked; saveSoon(); after?.(); });
  return el("label", { class: "rw-check" }, [c, label]);
};

// --- Une étape de la chaîne d'actions --------------------------------------------------------------
function stepRow(r, step, i, redraw) {
  const row = el("div", { class: "rw-step" });
  const kind = STEP_TYPES.find(([t]) => t === step.type)?.[1] || step.type;
  const move = (d) => { const j = i + d; if (j < 0 || j >= r.steps.length) return; [r.steps[i], r.steps[j]] = [r.steps[j], r.steps[i]]; saveSoon(); redraw(); };
  const up = el("button", { type: "button", class: "btn icon", title: "Monter", "data-icon": "chevron-up", disabled: i === 0 });
  up.addEventListener("click", () => move(-1));
  const down = el("button", { type: "button", class: "btn icon", title: "Descendre", "data-icon": "chevron-down", disabled: i === r.steps.length - 1 });
  down.addEventListener("click", () => move(1));
  const del = el("button", { type: "button", class: "btn icon danger", title: "Retirer cette action", "data-icon": "x" });
  del.addEventListener("click", () => { r.steps.splice(i, 1); saveSoon(); redraw(); });
  const fields = el("div", { class: "rw-step-fields" });
  const lab = (t, x, wide) => el("label", { class: wide ? "wide" : "" }, [t, x]);
  const dep = STEP_DEP[step.type];
  const missing = dep && !deps.some((d) => d.id === dep && d.ok);
  if (step.type === "chat") fields.append(lab("Message (variables : {user} {reward} {input} {cost} {fois}, et {si input}…{sinon}…{fin})", text(step, "text", { textarea: true, rows: 2, maxlength: 500, placeholder: "Merci {user} pour « {reward} » !" }), true));
  else if (step.type === "obs") {
    const action = el("select", {}, OBS_OPTIONS.map(([v, t]) => el("option", { value: v, text: t })));
    action.value = step.action;
    const target = text(step, "target", { placeholder: "Nom exact dans OBS" });
    const scene = text(step, "scene", { placeholder: "Scène en cours", list: "obs-scenes" });
    const sLabel = lab("Dans la scène (facultatif)", scene);
    const sync = () => { sLabel.hidden = !["show", "hide", "toggle"].includes(action.value); target.setAttribute("list", action.value === "scene" ? "obs-scenes" : /mute/.test(action.value) ? "obs-inputs" : "obs-sources"); };
    action.addEventListener("change", () => { step.action = action.value; saveSoon(); sync(); });
    sync();
    fields.append(lab("Action", action), lab("Cible", target), sLabel, lab("Revenir en arrière après (s, 0 = jamais)", num(step, "duration", { min: 0, max: 3600 })));
  } else if (step.type === "media") {
    fields.append(lab("Son", mediaInput(step, "sound", "audio/*,.mp3,.ogg,.wav,.m4a", "Aucun")), lab("Image / GIF / vidéo", mediaInput(step, "image", "image/*,video/webm,video/mp4", "Aucune")),
      lab("Texte au centre de l'écran", text(step, "text", { maxlength: 200, placeholder: "{user} a utilisé {reward} !" })), lab("Durée (s)", num(step, "seconds", { min: 1, max: 60 })));
  } else if (step.type === "wait") fields.append(lab("Secondes avant l'action suivante", num(step, "seconds", { min: 1, max: 600 })));
  else if (step.type === "counter") {
    const sel = el("select", {}, [el("option", { value: "", text: counters.length ? "— Choisis —" : "Aucun compteur" }), ...counters.map((c) => el("option", { value: c.id, text: (c.icon ? c.icon + " " : "") + c.name }))]);
    sel.value = step.counter;
    sel.addEventListener("change", () => { step.counter = sel.value; saveSoon(); });
    fields.append(lab("Compteur", sel), lab("Ajouter (négatif pour retirer)", num(step, "delta", { min: -1000, max: 1000 })));
  } else if (step.type === "vote") fields.append(lab("Choix (numéro ou texte ; vide = le texte saisi par le viewer)", text(step, "choice", { maxlength: 60, placeholder: "Texte du viewer" }), true));
  else if (step.type === "queue") fields.append(el("p", { class: "help wide", text: "Le viewer rejoint la file (le texte saisi devient son pseudo de jeu si la file le demande). Les règles de la file s'appliquent." }));
  else if (step.type === "game") {
    const sel = el("select", {}, GAMES.map(([value, t]) => el("option", { value, text: t })));
    sel.value = step.game;
    const amount = lab("Jetons", num(step, "tokens", { min: 1, max: 1000000 }));
    const sync = () => { amount.hidden = step.game !== "jetons"; };
    sel.addEventListener("change", () => { step.game = sel.value; saveSoon(); sync(); });
    sync();
    fields.append(lab("Jeu", sel), amount, el("p", { class: "help wide", text: "Partie offerte, sans mise. Roue et dés : le texte saisi choisit la roue (son nom) ou les dés (« 2d20 »)." }));
  }
  if (missing) fields.append(el("p", { class: "rw-warn wide", text: `⚠️ Le plugin ${dep} n'est pas installé ou est en pause : cette action échouera.` }));
  row.append(el("div", { class: "rw-step-head" }, [el("span", { class: "rw-step-n", text: String(i + 1) }), el("b", { text: kind }), el("span", { class: "grow" }), up, down, del]), fields);
  return row;
}

// --- Une carte de récompense --------------------------------------------------------------------
function card(r, i) {
  const c = el("fieldset", { class: "rw-card" + (r.enabled ? "" : " off") });
  const on = el("input", { type: "checkbox", title: "Activer" });
  on.checked = r.enabled;
  on.addEventListener("change", () => { r.enabled = on.checked; c.classList.toggle("off", !on.checked); saveSoon(); });
  const OTHER = "\u0000autre";
  const title = el("input", { type: "text", value: r.reward, placeholder: "Titre de la récompense", spellcheck: "false", maxlength: 45 });
  const pickReward = el("select", { class: "rw-pick", title: "Récompense de ta chaîne qui déclenche cette carte" });
  const state = el("div", { class: "rw-state" });
  const twTools = el("span", { class: "rw-twtools" });

  const twAction = async (route, body, ok) => {
    try {
      await saveNow();
      const res = await Hark.api(route, { id: r.id, ...body });
      data = res.rewards ? { list: data.list.map((x) => ({ ...x, twitchId: res.rewards.list.find((y) => y.id === x.id)?.twitchId ?? x.twitchId })) } : data;
      await loadTwitch();
      setStatus("✓ " + ok, "ok");
    } catch (err) { setStatus(err.message, "err"); }
  };
  const syncState = () => {
    const k = norm(r.reward);
    const tw = twOf(r);
    const twin = k && data.list.find((x) => x !== r && norm(x.reward) === k);
    let msg = "", cls = "";
    twTools.replaceChildren();
    if (!k) { msg = "Donne un titre, ou choisis une récompense de ta chaîne"; cls = "warn"; }
    else if (twin && data.list.indexOf(twin) < data.list.indexOf(r)) { msg = "⚠️ Déjà utilisée par une carte au-dessus : celle-ci est ignorée"; cls = "warn"; }
    else if (tw) {
      msg = `${tw.manageable ? "✓ Créée par Hark!" : "Créée sur Twitch"} · ${tw.cost} points${tw.enabled ? "" : " · désactivée"}${tw.paused ? " · en pause" : ""}`;
      cls = tw.enabled && !tw.paused ? "ok" : "warn";
      if (tw.manageable) {
        const en = el("button", { type: "button", class: "btn small", "data-icon": tw.enabled ? "ban" : "circle-check", text: tw.enabled ? "Désactiver" : "Activer" });
        en.addEventListener("click", () => twAction("twitch/state", { enabled: !tw.enabled }, tw.enabled ? "Désactivée sur Twitch" : "Activée sur Twitch"));
        const pa = el("button", { type: "button", class: "btn small", "data-icon": tw.paused ? "play" : "pause", text: tw.paused ? "Reprendre" : "Pause" });
        pa.addEventListener("click", () => twAction("twitch/state", { paused: !tw.paused }, tw.paused ? "Reprise sur Twitch" : "En pause sur Twitch"));
        twTools.append(en, pa);
      } else msg += " — modifiable seulement sur Twitch (Twitch ne laisse Hark! régler que les récompenses qu'il a créées)";
    } else if (twitch && r.twitchId) { msg = "⚠️ Supprimée sur Twitch : « Créer sur Twitch » pour la recréer"; cls = "warn"; }
    else if (twitch) { msg = "Pas encore sur ta chaîne : règle-la ci-dessous puis « Créer sur Twitch »"; cls = "warn"; }
    state.replaceChildren(el("span", { class: "rw-state-text " + cls, text: msg }), twTools);
  };
  const fillPick = () => {
    const opts = [el("option", { value: "", text: "— Choisis une récompense —" })];
    const titles = (twitch || []).map((x) => x.title);
    for (const t of titles) opts.push(el("option", { value: t, text: t }));
    if (r.reward && !titles.some((t) => norm(t) === norm(r.reward))) opts.push(el("option", { value: r.reward, text: r.reward + " (à créer)" }));
    opts.push(el("option", { value: OTHER, text: "Nouvelle récompense : taper le titre…" }));
    pickReward.replaceChildren(...opts);
    pickReward.value = titles.find((t) => norm(t) === norm(r.reward)) ?? r.reward;
    pickReward.hidden = !twitch;
    title.hidden = !!twitch;
  };
  pickReward.addEventListener("change", () => {
    if (pickReward.value === OTHER) { pickReward.hidden = true; title.hidden = false; title.value = ""; title.focus(); return; }
    title.value = r.reward = pickReward.value;
    const tw = twOf(r);
    if (tw?.manageable) r.twitchId = tw.id;
    saveSoon(); syncAll(); fillTw();
  });
  title.addEventListener("input", () => { r.reward = title.value; saveSoon(); syncAll(); });
  c._sync = syncState;
  c._fill = () => { fillPick(); syncState(); fillTw(); };

  const tryBtn = el("button", { type: "button", class: "btn", "data-icon": "play", text: "Essayer" });
  tryBtn.addEventListener("click", async () => {
    try {
      await saveNow();
      const res = await Hark.api("try", { id: r.id });
      setStatus(res.pending ? "✓ Demande de test ajoutée à « À valider »" : res.ok ? "✓ Essai lancé (sans message dans le chat)" : "⚠️ Une action a échoué : voir le journal", res.ok ? "ok" : "err");
    } catch (err) { setStatus("Essai impossible : " + err.message, "err"); }
  });
  const del = el("button", { type: "button", class: "btn icon danger", title: "Supprimer cette carte (la récompense reste sur Twitch)", "data-icon": "trash" });
  del.addEventListener("click", () => { if (confirm("Supprimer la carte « " + (r.reward || "sans titre") + " » ? La récompense reste sur Twitch.")) { data.list.splice(i, 1); render(); saveSoon(); } });

  // Réglages sur Twitch
  const twBox = el("div", { class: "rw-grid" });
  const twBtns = el("div", { class: "rw-row" });
  function fillTw() {
    const tw = twOf(r);
    const locked = tw && !tw.manageable;
    twBox.replaceChildren(
      el("label", {}, ["Coût (points)", num(r.tw, "cost", { min: 1, max: 10000000 })]),
      el("label", {}, ["Couleur", (() => { const x = el("input", { type: "color", value: r.tw.color }); x.addEventListener("input", () => { r.tw.color = x.value; saveSoon(); }); return x; })()]),
      el("label", {}, ["Délai entre deux utilisations (s, 0 = aucun)", num(r.tw, "cooldown", { min: 0, max: 604800 })]),
      el("label", {}, ["Maximum par live (0 = illimité)", num(r.tw, "maxPerStream", { min: 0, max: 100000 })]),
      el("label", {}, ["Maximum par viewer et par live (0 = illimité)", num(r.tw, "maxPerUser", { min: 0, max: 100000 })]),
      el("label", { class: "wide" }, ["Description / consigne", text(r.tw, "prompt", { maxlength: 200, placeholder: "Ce que fait la récompense" })]),
      el("div", { class: "wide" }, [box("Le viewer doit écrire un texte", r.tw, "inputRequired")]),
    );
    twBox.querySelectorAll("input,textarea").forEach((x) => { x.disabled = !!locked; });
    twBtns.replaceChildren();
    if (locked) { twBtns.append(el("p", { class: "help", text: "Récompense créée sur Twitch : ces réglages se changent sur Twitch. Pour les régler ici, crée une nouvelle récompense depuis Hark!." })); return; }
    if (!canManage) { twBtns.append(el("p", { class: "rw-warn", text: "⚠️ Pour créer et régler les récompenses depuis Hark!, reconnecte ton compte Twitch (accueil de Hark!) : une autorisation a été ajoutée." })); return; }
    const save = el("button", { type: "button", class: "btn primary", "data-icon": tw ? "check" : "plus", text: tw ? "Enregistrer sur Twitch" : "Créer sur Twitch" });
    save.addEventListener("click", () => { if (!r.reward.trim()) return setStatus("Donne d'abord un titre à la récompense", "err"); twAction("twitch/save", {}, tw ? "Réglages envoyés à Twitch" : "Récompense créée sur ta chaîne"); });
    twBtns.append(save);
    if (tw) {
      const rm = el("button", { type: "button", class: "btn danger", "data-icon": "trash", text: "Supprimer de Twitch" });
      rm.addEventListener("click", () => { if (confirm("Supprimer « " + r.reward + " » de ta chaîne Twitch ? Les viewers ne pourront plus l'utiliser.")) twAction("twitch/state", { remove: true }, "Supprimée de Twitch"); });
      twBtns.append(rm);
    }
  }

  // Disponibilité
  const avail = el("div", { class: "rw-grid" });
  const sceneBox = el("div", { class: "rw-scenes wide" });
  const fillScenes = () => {
    const all = [...new Set([...(obsInfo.scenes || []), ...r.scenes])];
    sceneBox.replaceChildren(...(all.length ? all.map((s) => {
      const x = el("input", { type: "checkbox" });
      x.checked = r.scenes.includes(s);
      x.addEventListener("change", () => { r.scenes = x.checked ? [...r.scenes, s] : r.scenes.filter((y) => y !== s); saveSoon(); });
      return el("label", { class: "rw-check" }, [x, s]);
    }) : [el("span", { class: "help", text: "OBS n'est pas connecté : les scènes apparaîtront ici." })]));
  };
  c._scenes = fillScenes;
  fillScenes();
  avail.append(el("p", { class: "help wide", text: "Activée seulement sur ces scènes (aucune cochée = toutes) :" }), sceneBox,
    el("label", {}, ["Seulement pendant les N premières minutes du live (0 = tout le live)", num(r, "liveMinutes", { min: 0, max: 1440 })]),
    el("p", { class: "help wide", text: "Hark! active et désactive la récompense sur Twitch tout seul (seulement pour les récompenses qu'il a créées)." }));

  // Validation
  const mode = el("select", {}, [el("option", { value: "auto", text: "Tout de suite" }), el("option", { value: "manual", text: "À la main (panel ou accueil)" })]);
  mode.value = r.mode;
  mode.addEventListener("change", () => { r.mode = mode.value; saveSoon(); });
  const valid = el("div", { class: "rw-grid" }, [
    el("label", {}, ["Faire les actions", mode]),
    el("div", {}, [box("Rembourser si une action échoue (OBS pas connecté, file fermée…)", r, "refund")]),
    el("p", { class: "help wide", text: "Refuser une demande la rembourse. Validation et remboursement ne marchent que pour les récompenses créées par Hark!." }),
  ]);

  // Chaîne d'actions
  const stepsEl = el("div", { class: "rw-steps" });
  const redraw = () => {
    stepsEl.replaceChildren(...r.steps.map((s, j) => stepRow(r, s, j, redraw)));
    if (!r.steps.length) stepsEl.append(el("p", { class: "help", text: "Aucune action : la carte à l'écran s'affiche quand même (si elle est activée)." }));
  };
  c._steps = redraw;
  redraw();
  const add = el("select", { class: "rw-add" }, [el("option", { value: "", text: "+ Ajouter une action…" }), ...STEP_TYPES.map(([v, t]) => el("option", { value: v, text: t }))]);
  add.addEventListener("change", () => { if (!add.value) return; r.steps.push(newStep(add.value)); add.value = ""; saveSoon(); redraw(); });

  const section = (label, body, open) => { const d = el("details", { class: "rw-sec" }, [el("summary", { text: label }), body]); d.open = !!open; return d; };
  c.append(
    el("div", { class: "rw-head" }, [on, el("span", { class: "rw-when", text: "Quand un viewer utilise" }), pickReward, title, tryBtn, del]),
    state,
    section("Actions, dans l'ordre", el("div", {}, [stepsEl, add]), true),
    section("Réglages sur Twitch", el("div", {}, [twBox, twBtns]), !twOf(r)),
    section("Quand est-elle disponible ?", avail, r.scenes.length || r.liveMinutes),
    section("Validation et remboursement", valid, r.mode === "manual" || r.refund),
  );
  fillPick();
  syncState();
  fillTw();
  return c;
}

function syncAll() { listEl.querySelectorAll(".rw-card").forEach((c) => c._sync?.()); }

function render() {
  listEl.replaceChildren(...data.list.map(card));
  if (!data.list.length) listEl.append(el("p", { class: "help", text: "Aucune récompense pour l'instant : clique « + Ajouter une récompense »." }));
}

$("add").addEventListener("click", () => {
  const free = (twitch || []).find((x) => !data.list.some((r) => norm(r.reward) === norm(x.title)));
  data.list.unshift({ id: "", reward: free ? free.title : "", enabled: true, twitchId: free?.manageable ? free.id : "",
    tw: { cost: free?.cost || 500, color: free?.color || "#9147ff", prompt: "", inputRequired: false, cooldown: 0, maxPerStream: 0, maxPerUser: 0 },
    scenes: [], liveMinutes: 0, mode: "auto", refund: false, steps: [newStep("chat")] });
  render();
  const first = listEl.querySelector(".rw-card");
  (first?.querySelector(".rw-pick:not([hidden])") || first?.querySelector(".rw-head input[type=text]"))?.focus();
  saveSoon();
});

// --- À valider et statistiques ----------------------------------------------------------------------
const nf = new Intl.NumberFormat("fr-FR");
function showState(st) {
  canManage = st.canManage;
  const pend = $("pending");
  pend.replaceChildren(...st.pending.map((p) => {
    const ok = el("button", { type: "button", class: "btn primary small", "data-icon": "check", text: "Valider" });
    const no = el("button", { type: "button", class: "btn small", "data-icon": "undo-2", text: "Refuser", title: "Rembourse les points" });
    const act = (action) => Hark.api("pending", { rid: p.rid, action }).then((s) => { showState(s); setStatus(action === "ok" ? "✓ Demande validée" : s.settled ? "✓ Points remboursés" : "✓ Demande refusée", "ok"); }).catch((e) => setStatus(e.message, "err"));
    ok.addEventListener("click", () => act("ok"));
    no.addEventListener("click", () => act("no"));
    return el("div", { class: "rw-pend" }, [
      el("div", { class: "grow" }, [el("b", { text: p.user_name }), " — " + p.title + (p.test ? " (test)" : ""), p.input ? el("div", { class: "help", text: "« " + p.input + " »" }) : ""]),
      el("span", { class: "help", text: new Date(p.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) }), ok, no,
    ]);
  }));
  $("pending-empty").hidden = st.pending.length > 0;
  $("pending-clear").hidden = st.pending.length === 0;
  const L = st.stats.live;
  const rows = Object.entries(L.byReward).sort((a, b) => b[1].count - a[1].count);
  $("stats").replaceChildren(
    el("p", { class: "help", text: L.count ? `${L.count} utilisation${L.count > 1 ? "s" : ""} · ${nf.format(L.points)} points dépensés${L.startedAt ? " · depuis " + new Date(L.startedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : ""}` : "Aucune récompense utilisée pendant ce live." }),
    ...rows.slice(0, 10).map(([t, x]) => el("div", { class: "rw-bar" }, [el("span", { class: "grow", text: t }), el("b", { text: String(x.count) }), el("span", { class: "help", text: nf.format(x.points) + " pts" }),
      el("i", { style: `width:${Math.round((100 * x.count) / rows[0][1].count)}%` })])),
    st.stats.last ? el("p", { class: "help", text: `Live précédent : ${st.stats.last.count} utilisations, ${nf.format(st.stats.last.points)} points.` }) : "",
  );
}
$("pending-clear").addEventListener("click", () => { if (confirm("Vider la liste sans valider ni rembourser ? (les demandes restent « à traiter » sur Twitch)")) Hark.api("pending", { action: "clear" }).then(showState); });
$("stats-reset").addEventListener("click", () => { if (confirm("Remettre les statistiques du live à zéro ?")) Hark.api("stats/reset", {}).then(showState); });
Hark.on("state", showState);

async function loadTwitch() {
  const r = await Hark.api("twitch-rewards").catch(() => ({ rewards: [], error: "indisponible" }));
  twitch = r.error ? null : r.rewards;
  if (typeof r.canManage === "boolean") canManage = r.canManage;
  $("twitch-note").textContent = r.error ? r.error + " : tape le titre de chaque récompense."
    : `${r.rewards.length} récompense${r.rewards.length > 1 ? "s" : ""} sur ta chaîne, dont ${r.rewards.filter((x) => x.manageable).length} créée(s) par Hark!.`;
  listEl.querySelectorAll(".rw-card").forEach((c) => c._fill?.());
}

Promise.all([
  Hark.api("rewards").then((d) => { data = d; }),
  Hark.api("state").then(showState),
  Hark.api("counters").then((c) => { counters = c; }).catch(() => {}),
  Hark.dependencies().then((d) => { deps = d; }).catch(() => {}),
]).then(() => { render(); setStatus("Les modifications sont enregistrées automatiquement"); loadTwitch(); })
  .catch((err) => setStatus("Indisponible : " + err.message, "err"));
Hark.on("dependencies", (d) => { deps = d; listEl.querySelectorAll(".rw-card").forEach((c) => c._steps?.()); });

obsLoad.then((o) => {
  obsInfo = o;
  const note = $("obs-note");
  if (!o.connected) { note.textContent = "OBS n'est pas connecté : tape les noms exacts. Les actions marcheront quand OBS sera connecté."; return; }
  datalist("obs-scenes", o.scenes); datalist("obs-sources", o.sources); datalist("obs-inputs", o.inputs);
  listEl.querySelectorAll(".rw-card").forEach((c) => c._scenes?.());
  note.textContent = o.control
    ? "OBS connecté : les noms de tes scènes, sources et sons sont proposés dans les champs."
    : "⚠️ Le pilotage d'OBS n'est pas autorisé : accueil de Hark! → Connexion OBS → « Autoriser les plugins à piloter OBS ».";
}).catch(() => {});
