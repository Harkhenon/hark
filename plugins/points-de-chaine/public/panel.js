// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Points de chaîne » : réglages généraux + une carte par récompense.
const { el } = HarkForms;
const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
document.querySelectorAll(".obs-url").forEach((c) => { c.textContent = location.origin + Hark.base + "/" + c.dataset.page; });

HarkForms.mount({
  form: document.getElementById("form"),
  status: statusEl,
  schema: [{ legend: "Général", fields: [
    { key: "enabled", label: "Réagir aux récompenses", type: "checkbox" },
    { key: "volume", label: "Volume des sons (%)", type: "range", min: 0, max: 100 },
    { key: "textColor", label: "Couleur des textes affichés", type: "color", gradient: true },
  ]}],
});

const OBS_OPTIONS = [
  ["", "Aucune"], ["scene", "Passer sur la scène…"],
  ["show", "Afficher la source…"], ["hide", "Cacher la source…"], ["toggle", "Afficher / cacher la source…"],
  ["mute", "Couper le son de…"], ["unmute", "Rétablir le son de…"], ["togglemute", "Couper / rétablir le son de…"],
];
let data = { list: [] };
// Récompenses de la chaîne Twitch (titre, coût) : null tant qu'elles ne sont pas chargées ou indisponibles.
let twitch = null;
const norm = (t) => String(t || "").trim().toLowerCase();
let saveTimer = null;
const setStatus = (t, cls = "") => { statusEl.textContent = t; statusEl.className = "hark-status " + cls; };

function datalist(id, values) {
  let l = document.getElementById(id);
  if (!l) { l = el("datalist", { id }); document.body.append(l); }
  l.replaceChildren(...values.map((v) => el("option", { value: v })));
}

function saveSoon() {
  setStatus("Modifications en cours…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const saved = await Hark.api("rewards", data);
      saved.list.forEach((r, i) => { if (data.list[i]) data.list[i].id = r.id; });
      setStatus("✓ Récompenses enregistrées", "ok");
    } catch (err) { setStatus("Erreur d'enregistrement : " + err.message, "err"); }
  }, 400);
}

function mediaInput(r, key, accept, placeholder) {
  const input = el("input", { type: "text", value: r[key], placeholder, spellcheck: "false" });
  input.addEventListener("input", () => { r[key] = input.value; saveSoon(); });
  const file = el("input", { type: "file", accept, hidden: true });
  const pick = el("button", { type: "button", class: "btn icon", title: "Choisir un fichier sur le PC", text: "📁" });
  pick.addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    if (!file.files[0]) return;
    setStatus("Envoi de " + file.files[0].name + "…");
    try { const { url } = await Hark.media.upload(file.files[0]); input.value = r[key] = url; saveSoon(); }
    catch (err) { setStatus("Envoi impossible : " + err.message, "err"); }
  });
  return el("div", { class: "rw-media" }, [input, pick, file]);
}

function card(r, i) {
  const c = el("fieldset", { class: "rw-card" + (r.enabled ? "" : " off") });
  const set = (k, v) => { r[k] = v; saveSoon(); };
  const on = el("input", { type: "checkbox", title: "Activer" });
  on.checked = r.enabled;
  on.addEventListener("change", () => { c.classList.toggle("off", !on.checked); set("enabled", on.checked); });
  // Lien avec Twitch : la récompense choisie dans la liste de ta chaîne (ou un titre tapé à la main).
  const OTHER = "\u0000autre";
  const title = el("input", { type: "text", value: r.reward, placeholder: "Titre exact de la récompense sur Twitch", spellcheck: "false" });
  const pickReward = el("select", { class: "rw-pick", title: "Récompense de ta chaîne qui déclenche cette carte" });
  const state = el("span", { class: "rw-state" });
  const syncState = () => {
    const k = norm(r.reward);
    const tw = twitch && twitch.find((x) => norm(x.title) === k);
    const twin = k && data.list.find((x) => x !== r && norm(x.reward) === k);
    let text = "", cls = "";
    if (!k) { text = "Choisis la récompense"; cls = "warn"; }
    else if (twin && data.list.indexOf(twin) < data.list.indexOf(r)) { text = "⚠️ Déjà utilisée par une carte au-dessus : celle-ci est ignorée"; cls = "warn"; }
    else if (twitch && !tw) { text = "⚠️ Aucune récompense de ce nom sur ta chaîne"; cls = "warn"; }
    else if (tw) { text = "✓ Sur ta chaîne · " + tw.cost + " points" + (tw.enabled ? "" : " · désactivée sur Twitch"); cls = "ok"; }
    state.textContent = text;
    state.className = "rw-state " + cls;
  };
  const fillPick = () => {
    const opts = [el("option", { value: "", text: "— Choisis une récompense —" })];
    const titles = (twitch || []).map((x) => x.title);
    for (const t of titles) opts.push(el("option", { value: t, text: t }));
    if (r.reward && !titles.some((t) => norm(t) === norm(r.reward))) opts.push(el("option", { value: r.reward, text: r.reward + " (pas sur ta chaîne)" }));
    opts.push(el("option", { value: OTHER, text: "✏️ Autre : taper le titre…" }));
    pickReward.replaceChildren(...opts);
    const match = titles.find((t) => norm(t) === norm(r.reward));
    pickReward.value = match ?? r.reward;
    const typing = !twitch; // liste indisponible (pas affilié, Twitch non connecté) : saisie directe
    pickReward.hidden = typing;
    title.hidden = !typing;
  };
  pickReward.addEventListener("change", () => {
    if (pickReward.value === OTHER) { pickReward.hidden = true; title.hidden = false; title.value = r.reward; title.focus(); return; }
    title.value = pickReward.value;
    set("reward", pickReward.value);
    syncAll();
  });
  title.addEventListener("input", () => { set("reward", title.value); syncAll(); });
  c._sync = () => { syncState(); };
  c._fill = () => { fillPick(); syncState(); };
  fillPick();
  syncState();
  const tryBtn = el("button", { type: "button", class: "btn", text: "▶ Essayer" });
  tryBtn.addEventListener("click", async () => {
    clearTimeout(saveTimer);
    await Hark.api("rewards", data);
    try { await Hark.api("try", { id: r.id }); setStatus("✓ Essai lancé (sans message dans le chat)", "ok"); }
    catch (err) { setStatus("Essai impossible : " + err.message, "err"); }
  });
  const del = el("button", { type: "button", class: "btn icon danger", title: "Supprimer", text: "🗑" });
  del.addEventListener("click", () => { if (confirm("Supprimer « " + (r.reward || "cette récompense") + " » ?")) { data.list.splice(i, 1); render(); saveSoon(); } });

  const chat = el("textarea", { maxlength: 500, placeholder: "Message dans le chat (facultatif) : Merci {user} pour « {reward} » !" });
  chat.value = r.chat;
  chat.addEventListener("input", () => set("chat", chat.value));

  const action = el("select", {}, OBS_OPTIONS.map(([v, t]) => el("option", { value: v, text: t })));
  action.value = r.obs.action;
  const target = el("input", { type: "text", value: r.obs.target, placeholder: "Nom exact dans OBS", spellcheck: "false" });
  const scene = el("input", { type: "text", value: r.obs.scene, placeholder: "Scène en cours", list: "obs-scenes", spellcheck: "false" });
  const duration = el("input", { type: "number", min: 0, max: 3600, value: r.obs.duration });
  const saveObs = () => { r.obs = { action: action.value, target: target.value, scene: scene.value, duration: Number(duration.value) || 0 }; saveSoon(); };
  [target, scene, duration].forEach((x) => x.addEventListener("input", saveObs));
  const tLabel = el("label", {}, ["Cible", target]);
  const sLabel = el("label", {}, ["Dans la scène (facultatif)", scene]);
  const dLabel = el("label", {}, ["Revenir en arrière après (s, 0 = jamais)", duration]);
  const show = (n, v) => { n.style.display = v ? "" : "none"; };
  const refresh = () => {
    const a = action.value;
    show(tLabel, !!a); show(dLabel, !!a); show(sLabel, ["show", "hide", "toggle"].includes(a));
    target.setAttribute("list", a === "scene" ? "obs-scenes" : /mute/.test(a) ? "obs-inputs" : "obs-sources");
  };
  action.addEventListener("change", () => { saveObs(); refresh(); });
  refresh();

  const text = el("input", { type: "text", value: r.text, maxlength: 200, placeholder: "{user} a utilisé {reward} !" });
  text.addEventListener("input", () => set("text", text.value));
  const secs = el("input", { type: "number", min: 1, max: 60, value: r.showSeconds });
  secs.addEventListener("input", () => set("showSeconds", Number(secs.value) || 5));

  c.append(
    el("div", { class: "rw-head" }, [on, el("span", { class: "rw-when", text: "Quand un viewer utilise" }), pickReward, title, tryBtn, del]),
    state,
    el("div", { class: "rw-grid" }, [
      el("label", { class: "wide" }, ["Message dans le chat", chat]),
      el("label", {}, ["Action OBS", action]), tLabel, sLabel, dLabel,
      el("label", {}, ["Son", mediaInput(r, "sound", "audio/*,.mp3,.ogg,.wav,.m4a", "Aucun")]),
      el("label", {}, ["Image / GIF / vidéo", mediaInput(r, "image", "image/*,video/webm,video/mp4", "Aucune")]),
      el("label", {}, ["Texte à l'écran", text]),
      el("label", {}, ["Durée à l'écran (s)", secs]),
    ]),
  );
  return c;
}

// État de chaque carte (doublons, récompense trouvée sur Twitch), après un changement de titre.
function syncAll() { listEl.querySelectorAll(".rw-card").forEach((c) => c._sync?.()); }

function render() {
  listEl.replaceChildren(...data.list.map(card));
  if (!data.list.length) listEl.append(el("p", { class: "help", text: "Aucune récompense pour l'instant : clique « + Ajouter une récompense »." }));
}

document.getElementById("add").addEventListener("click", () => {
  // Nouvelle carte : la première récompense de la chaîne qui n'a pas encore la sienne.
  const free = (twitch || []).find((x) => !data.list.some((r) => norm(r.reward) === norm(x.title)));
  data.list.unshift({ id: "", reward: free ? free.title : "", enabled: true, chat: "", obs: { action: "", target: "", scene: "", duration: 0 }, sound: "", image: "", text: "", showSeconds: 5 });
  render();
  const first = listEl.querySelector(".rw-card");
  (first?.querySelector(".rw-pick:not([hidden])") || first?.querySelector(".rw-head input[type=text]"))?.focus();
  if (free) saveSoon();
});

Hark.api("rewards").then((d) => { data = d; render(); setStatus("Les modifications sont enregistrées automatiquement"); })
  .catch((err) => setStatus("Indisponible : " + err.message, "err"));
Hark.api("twitch-rewards").then((r) => {
  twitch = r.error ? null : r.rewards;
  document.getElementById("twitch-note").textContent = r.error
    ? r.error + " : tape le titre exact de chaque récompense."
    : r.rewards.length ? r.rewards.length + " récompenses sur ta chaîne." : "Aucune récompense sur ta chaîne : crée-les d'abord sur Twitch.";
  listEl.querySelectorAll(".rw-card").forEach((c) => c._fill?.());
}).catch(() => {});
Hark.api("obs").then((o) => {
  const note = document.getElementById("obs-note");
  if (!o.connected) { note.textContent = "OBS n'est pas connecté : tape les noms exacts. Les actions marcheront quand OBS sera connecté."; return; }
  datalist("obs-scenes", o.scenes); datalist("obs-sources", o.sources); datalist("obs-inputs", o.inputs);
  note.textContent = o.control
    ? "OBS connecté : les noms de tes scènes, sources et sons sont proposés dans les champs."
    : "⚠️ Le pilotage d'OBS n'est pas autorisé : accueil de Hark! → Connexion OBS → « Autoriser les plugins à piloter OBS ».";
}).catch(() => {});
