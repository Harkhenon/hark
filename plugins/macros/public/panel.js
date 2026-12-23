// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Macros » : une carte par macro (déclencheur, actions, limites), modèles, journal, puis les réglages généraux.
const { el } = HarkForms;
const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const listEl = $("list");

HarkForms.mount({
  form: $("form"), status: statusEl, collapsible: true,
  schema: [{ legend: "Général", open: true, fields: [
    { key: "enabled", label: "Activer les macros", type: "checkbox", help: "Décoché : plus aucune macro ne se lance, et celles en cours s'arrêtent." },
    { key: "volume", label: "Volume des sons (%)", type: "range", min: 0, max: 100 },
    { key: "textColor", label: "Couleur des textes à l'écran", type: "color", gradient: true },
  ] }],
});

// unit : le déclencheur a un nombre (minimum / maximum).
const TRIGGERS = [
  ["manual", "Bouton seulement"], ["raid", "Raid reçu", "viewers"], ["follow", "Nouveau follower"], ["sub", "Nouvel abonnement"], ["resub", "Réabonnement (partagé dans le chat)", "mois"],
  ["gift", "Abonnements offerts", "abonnements"], ["bits", "Bits", "bits"], ["live-on", "Début du live"], ["live-off", "Fin du live"], ["scene", "Scène affichée dans OBS"],
];
const STEP_TYPES = [["chat", "Message dans le chat"], ["obs", "Action OBS"], ["media", "Son / image / texte à l'écran"], ["wait", "Attendre"], ["counter", "Compteur"]];
const OBS_OPTIONS = [["scene", "Passer sur la scène…"], ["show", "Afficher la source…"], ["hide", "Cacher la source…"], ["mute", "Couper le son de…"], ["unmute", "Rétablir le son de…"]];
const newStep = (type) => ({ chat: { type, text: "" }, obs: { type, action: "scene", target: "", scene: "", duration: 0 }, media: { type, sound: "", image: "", text: "", seconds: 5 }, wait: { type, seconds: 5 }, counter: { type, counter: "", delta: 1 } }[type]);
const newMacro = (over = {}) => ({ id: "mc" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: "", enabled: false, onlyLive: true, cooldown: 0, home: false, steps: [], ...over, trigger: { type: "raid", min: 0, max: 0, scene: "", ...over.trigger } });
const MODELS = [
  ["Accueil d'un raid", () => newMacro({ name: "Accueil d'un raid", trigger: { type: "raid", min: 5 }, steps: [
    { ...newStep("media"), text: "{user} débarque avec {nombre} viewers !", seconds: 8 }, { ...newStep("wait"), seconds: 5 }, { ...newStep("chat"), text: "Bienvenue aux {nombre} viewers de {user} ! 💜" }] })],
  ["Pause (bouton de l'accueil)", () => newMacro({ name: "Pause", home: true, trigger: { type: "manual" }, steps: [
    newStep("obs"), { ...newStep("obs"), action: "mute" }, { ...newStep("chat"), text: "Petite pause, je reviens tout de suite !" }] })],
  ["Démarrage du live", () => newMacro({ name: "Démarrage du live", trigger: { type: "live-on" }, steps: [
    { ...newStep("chat"), text: "Le live commence, installe-toi !" }, { ...newStep("wait"), seconds: 300 }, newStep("obs")] })],
  ["Gros soutien en bits", () => newMacro({ name: "Gros soutien", trigger: { type: "bits", min: 500 }, steps: [
    { ...newStep("media"), text: "Merci {user} pour les {nombre} bits !", seconds: 8 }, { ...newStep("chat"), text: "Merci {user} pour les {nombre} bits ! 💜" }] })],
];

let data = { list: [] }, counters = [], deps = [], obs = { connected: false, scenes: [] };
const open = new Set(); // macros dépliées
let saveTimer = null;
const setStatus = (t, cls = "") => { statusEl.textContent = t; statusEl.className = "hark-status " + cls; };
async function saveNow() { clearTimeout(saveTimer); await Hark.api("macros", data); }
function saveSoon() {
  setStatus("Modifications en cours…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow().then(() => setStatus("✓ Macros enregistrées", "ok"), (err) => setStatus("Erreur d'enregistrement : " + err.message, "err")), 400);
}
function datalist(id, values) {
  let l = $(id);
  if (!l) { l = el("datalist", { id }); document.body.append(l); }
  l.replaceChildren(...values.map((v) => el("option", { value: v })));
}

// --- Champs ------------------------------------------------------------------------------------------
const button = (icon, text, title, fn, cls = "") => {
  const b = el("button", { type: "button", class: "btn " + (text ? "" : "icon ") + cls, "data-icon": icon, title: title || "", ...(text ? { text } : { "aria-label": title }) });
  b.addEventListener("click", fn);
  return b;
};
const lab = (t, x, wide) => el("label", { class: wide ? "wide" : "" }, [t, x]);
const number = (obj, key, attrs, changed) => {
  const i = el("input", { type: "number", value: obj[key], ...attrs });
  i.addEventListener("input", () => { obj[key] = Number(i.value) || 0; changed(); });
  return i;
};
const text = (obj, key, attrs, changed) => {
  const { area, ...rest } = attrs;
  const i = el(area ? "textarea" : "input", { ...(area ? { rows: 2 } : { type: "text" }), spellcheck: "false", ...rest });
  i.value = obj[key] ?? "";
  i.addEventListener("input", () => { obj[key] = i.value; changed(); });
  return i;
};
const select = (obj, key, options, changed) => {
  const s = el("select", {}, options.map(([v, t]) => el("option", { value: v, text: t })));
  s.value = obj[key];
  s.addEventListener("change", () => { obj[key] = s.value; changed(); });
  return s;
};
const box = (label, obj, key, changed) => {
  const c = el("input", { type: "checkbox" });
  c.checked = !!obj[key];
  c.addEventListener("change", () => { obj[key] = c.checked; changed(); });
  return el("label", { class: "mc-check wide" }, [c, label]);
};
function mediaInput(obj, key, accept, changed) {
  const input = text(obj, key, { placeholder: key === "sound" ? "Aucun" : "Aucune" }, changed);
  const file = el("input", { type: "file", accept, hidden: true });
  file.addEventListener("change", async () => {
    if (!file.files[0]) return;
    setStatus("Envoi de " + file.files[0].name + "…");
    try { const { url } = await Hark.media.upload(file.files[0]); input.value = obj[key] = url; changed(); }
    catch (err) { setStatus("Envoi impossible : " + err.message, "err"); }
  });
  return el("div", { class: "mc-media" }, [input, button("folder-open", "", "Choisir un fichier sur le PC", () => file.click()), file]);
}

// --- Résumé d'une macro en une phrase, et ce qui lui manque ---------------------------------------------
function triggerText(t) {
  const [, label, unit] = TRIGGERS.find(([k]) => k === t.type);
  if (t.type === "scene") return `Scène « ${t.scene || "?"} » affichée`;
  if (!unit || (!t.min && !t.max)) return label;
  return `${label} (${t.min && t.max ? `de ${t.min} à ${t.max} ${unit}` : t.min ? `${t.min} ${unit} ou plus` : `${t.max} ${unit} au plus`})`;
}
const short = (s, n = 40) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
function stepText(s) {
  if (s.type === "chat") return s.text ? `message « ${short(s.text)} »` : "message vide";
  if (s.type === "obs") return `${{ scene: "scène", show: "afficher", hide: "cacher", mute: "couper", unmute: "rétablir" }[s.action]} « ${s.target || "?"} »${s.duration ? ` pendant ${s.duration} s` : ""}`;
  if (s.type === "media") return [s.sound && "son", s.image && "image", s.text && `texte « ${short(s.text)} »`].filter(Boolean).join(" + ") || "rien à l'écran";
  if (s.type === "wait") return `attendre ${s.seconds} s`;
  return `compteur ${s.delta > 0 ? "+" : ""}${s.delta}`;
}
function missing(m) {
  const out = [];
  if (m.trigger.type === "scene" && !m.trigger.scene) out.push("choisis la scène qui la déclenche");
  if (m.trigger.max && m.trigger.max < m.trigger.min) out.push("le maximum est plus petit que le minimum");
  if (!m.steps.length) out.push("ajoute une action");
  m.steps.forEach((s, i) => {
    if (s.type === "obs" && !s.target) out.push(`action ${i + 1} : choisis la cible dans OBS`);
    if (s.type === "chat" && !s.text) out.push(`action ${i + 1} : écris le message`);
    if (s.type === "media" && !s.sound && !s.image && !s.text) out.push(`action ${i + 1} : choisis un son, une image ou un texte`);
    if (s.type === "counter" && !deps.some((d) => d.id === "compteurs" && d.ok)) out.push(`action ${i + 1} : l'outil Compteurs est absent ou en pause`);
    else if (s.type === "counter" && !s.counter) out.push(`action ${i + 1} : choisis le compteur`);
  });
  return out;
}

// --- Une action ------------------------------------------------------------------------------------------
function stepRow(m, step, i, redraw, changed) {
  const move = (d) => { [m.steps[i], m.steps[i + d]] = [m.steps[i + d], m.steps[i]]; changed(); redraw(); };
  const up = button("chevron-up", "", "Monter", () => move(-1)), down = button("chevron-down", "", "Descendre", () => move(1));
  up.disabled = i === 0; down.disabled = i === m.steps.length - 1;
  const fields = el("div", { class: "mc-grid" });
  if (step.type === "chat") fields.append(lab("Message", text(step, "text", { area: true, maxlength: 500, placeholder: "Bienvenue {user} !" }, changed), true));
  else if (step.type === "obs") {
    const target = text(step, "target", { placeholder: "Nom exact dans OBS" }, changed);
    const where = lab("Dans la scène (vide = scène en cours)", text(step, "scene", { placeholder: "Scène en cours", list: "obs-scenes" }, changed));
    const sync = () => { where.hidden = !["show", "hide"].includes(step.action); target.setAttribute("list", step.action === "scene" ? "obs-scenes" : /mute/.test(step.action) ? "obs-inputs" : "obs-sources"); };
    fields.append(lab("Action", select(step, "action", OBS_OPTIONS, () => { changed(); sync(); })), lab("Cible", target), where, lab("Revenir comme avant après (s, 0 = jamais)", number(step, "duration", { min: 0, max: 3600 }, changed)));
    sync();
  } else if (step.type === "media") {
    fields.append(lab("Son", mediaInput(step, "sound", "audio/*,.mp3,.ogg,.wav,.m4a", changed)), lab("Image / GIF / vidéo", mediaInput(step, "image", "image/*,video/webm,video/mp4", changed)),
      lab("Texte", text(step, "text", { maxlength: 200, placeholder: "Merci {user} !" }, changed)), lab("Durée (s)", number(step, "seconds", { min: 1, max: 60 }, changed)));
  } else if (step.type === "wait") fields.append(lab("Secondes avant l'action suivante", number(step, "seconds", { min: 1, max: 600 }, changed)));
  else fields.append(lab("Compteur", select(step, "counter", [["", counters.length ? "— Choisis —" : "Aucun compteur"], ...counters.map((c) => [c.id, (c.icon ? c.icon + " " : "") + c.name])], changed)), lab("Ajouter (négatif pour retirer)", number(step, "delta", { min: -1000, max: 1000 }, changed)));
  return el("div", { class: "mc-step" }, [
    el("div", { class: "mc-step-head" }, [el("span", { class: "mc-n", text: String(i + 1) }), el("b", { class: "mc-grow", text: STEP_TYPES.find(([t]) => t === step.type)[1] }), up, down,
      button("x", "", "Retirer cette action", () => { m.steps.splice(i, 1); changed(); redraw(); }, "danger")]), fields]);
}

// --- Une macro -------------------------------------------------------------------------------------------
function card(m) {
  const c = el("div", { class: "mc-card" });
  const sum = el("p", { class: "mc-sum" }), warn = el("p", { class: "mc-sum mc-warn" });
  const refresh = () => {
    sum.textContent = triggerText(m.trigger) + " → " + (m.steps.map(stepText).join(", ") || "aucune action");
    const miss = missing(m);
    warn.hidden = !miss.length;
    warn.textContent = miss.length ? "À compléter : " + miss.join(" ; ") + "." : "";
  };
  c._refresh = refresh;
  const changed = () => { refresh(); saveSoon(); };
  const on = el("input", { type: "checkbox", title: "Activer cette macro", "aria-label": "Activer cette macro" });
  on.checked = m.enabled;
  on.addEventListener("change", () => { m.enabled = on.checked; changed(); });
  const launch = async (real) => {
    if (real && !confirm(`Lancer « ${m.name || "sans nom"} » pour de vrai ? Ses messages partiront dans ton chat.`)) return;
    try { await saveNow(); await Hark.api("run", { id: m.id, real }); setStatus(real ? "✓ Macro lancée" : "✓ Essai lancé, sans message dans le chat", "ok"); }
    catch (err) { setStatus(err.message, "err"); }
  };
  const body = el("div", { class: "mc-body" });
  const fold = button("chevron-down", "Régler", "", () => { if (open.has(m.id)) open.delete(m.id); else open.add(m.id); show(); });
  function show() {
    const is = open.has(m.id);
    body.hidden = !is;
    fold.dataset.icon = is ? "chevron-up" : "chevron-down";
    fold.textContent = is ? "Fermer" : "Régler";
    fold.setAttribute("aria-expanded", String(is));
    body.replaceChildren(...(is ? build() : []));
  }
  function build() {
    const cond = el("div", { class: "mc-grid" });
    const drawCond = () => {
      const t = m.trigger, unit = TRIGGERS.find(([k]) => k === t.type)[2];
      const items = [lab("Déclencheur", select(t, "type", TRIGGERS, () => { t.min = t.max = 0; changed(); drawCond(); }))];
      if (unit) items.push(lab(`Minimum (${unit})`, number(t, "min", { min: 0 }, changed)), lab(`Maximum (${unit}, 0 = aucun)`, number(t, "max", { min: 0 }, changed)));
      if (t.type === "scene") items.push(lab("Scène", text(t, "scene", { placeholder: "Nom exact dans OBS", list: "obs-scenes" }, changed)));
      if (t.type === "scene") items.push(el("p", { class: "help wide", text: "Une scène changée par une macro n'en déclenche pas une autre." }));
      if (!["manual", "live-on", "live-off"].includes(t.type)) items.push(box("Seulement pendant le live", m, "onlyLive", changed));
      if (t.type !== "manual") items.push(lab("Délai avant de pouvoir se relancer (s)", number(m, "cooldown", { min: 0, max: 86400 }, changed)));
      items.push(box("Bouton sur l'accueil (4 au plus)", m, "home", changed));
      cond.replaceChildren(...items);
    };
    drawCond();
    const steps = el("div", { class: "mc-steps" });
    const redraw = () => steps.replaceChildren(...m.steps.map((s, i) => stepRow(m, s, i, redraw, changed)));
    redraw();
    const add = el("select", { "aria-label": "Ajouter une action" }, [el("option", { value: "", text: "+ Ajouter une action…" }), ...STEP_TYPES.map(([v, t]) => el("option", { value: v, text: t }))]);
    add.addEventListener("change", () => { if (!add.value) return; if (m.steps.length >= 20) setStatus("20 actions au plus par macro", "err"); else { m.steps.push(newStep(add.value)); changed(); redraw(); } add.value = ""; });
    return [el("h3", { text: "Quand" }), cond, el("h3", { text: "Actions, dans l'ordre" }), steps, add,
      el("div", { class: "mc-tools", style: "margin-top:12px" }, [
        button("play", "Lancer pour de vrai", "Messages compris", () => launch(true)),
        button("trash", "Supprimer", "", () => { if (confirm(`Supprimer la macro « ${m.name || "sans nom"} » ?`)) { data.list.splice(data.list.indexOf(m), 1); render(); saveSoon(); } }, "danger"),
      ])];
  }
  c.append(el("div", { class: "mc-head" }, [on, text(m, "name", { maxlength: 40, placeholder: "Nom de la macro", "aria-label": "Nom de la macro" }, changed), button("flask-conical", "Essayer", "Sans message dans le chat", () => launch(false)), fold]), sum, warn, body);
  refresh();
  show();
  return c;
}
function render() {
  listEl.replaceChildren(...data.list.map(card));
  if (!data.list.length) listEl.append(el("p", { class: "help", text: "Aucune macro pour l'instant : choisis un modèle, tu n'auras plus qu'à le compléter." }));
}
function add(m) {
  if (data.list.length >= 100) return setStatus("100 macros au plus", "err");
  open.add(m.id);
  data.list.unshift(m);
  render();
  saveSoon();
  listEl.querySelector(".mc-head input[type=text]")?.focus();
}
$("add").addEventListener("click", () => add(newMacro()));
$("models").append(el("option", { value: "", text: "Partir d'un modèle…" }), ...MODELS.map(([n], i) => el("option", { value: String(i), text: n })));
$("models").addEventListener("change", () => { const x = MODELS[$("models").value]; $("models").value = ""; if (x) add(x[1]()); });
// L'arrêt s'affiche par l'événement « state » : la réponse, partie avant la fin, montrerait encore « en cours ».
$("stop").addEventListener("click", () => Hark.api("stop", {}).catch((err) => setStatus(err.message, "err")));

// --- Journal -----------------------------------------------------------------------------------------------
const STATUS = { run: "en cours", ok: "terminée", warn: "une action a échoué", stop: "arrêtée", dry: "test, rien n'a été fait" };
function showState(st) {
  $("stop").hidden = !st.running.length && !st.waiting;
  $("journal").replaceChildren(...(st.journal.length ? st.journal.map((j) => el("div", { class: "mc-run" }, [
    el("div", { class: "mc-run-head" }, [el("b", { text: j.name }), el("span", { class: "mc-grow", text: j.why }), el("span", { class: j.status === "warn" ? "mc-warn" : "help", text: STATUS[j.status] || "" }),
      el("span", { class: "help", text: new Date(j.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) })]),
    el("ul", {}, j.lines.map((l) => el("li", { class: l.ok ? "" : "ko", text: l.text }))),
  ])) : [el("p", { class: "help", text: "Aucun lancement depuis le démarrage de Hark!." })]));
}
Hark.on("state", showState);
Hark.on("dependencies", (d) => { deps = d; listEl.querySelectorAll(".mc-card").forEach((c) => c._refresh?.()); });

Promise.all([
  Hark.api("macros").then((d) => { data = d; }),
  Hark.api("state").then(showState),
  Hark.api("counters").then((c) => { counters = c; }).catch(() => {}),
  Hark.dependencies().then((d) => { deps = d; }).catch(() => {}),
]).then(() => { render(); setStatus("Les modifications sont enregistrées automatiquement"); }).catch((err) => setStatus("Indisponible : " + err.message, "err"));

Hark.api("obs").then((o) => {
  obs = o;
  if (o.connected) { datalist("obs-scenes", o.scenes); datalist("obs-sources", o.sources); datalist("obs-inputs", o.inputs); }
  $("obs-note").textContent = !obs.connected ? "OBS n'est pas connecté : tape les noms exacts. Les actions marcheront quand il le sera."
    : o.control ? "OBS connecté : tes scènes, sources et sons sont proposés dans les champs."
    : "⚠️ Le pilotage d'OBS n'est pas autorisé : accueil de Hark! → Connexion OBS → « Autoriser les plugins à piloter OBS ».";
}).catch(() => { $("obs-note").textContent = "OBS ne répond pas."; });
